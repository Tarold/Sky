import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  DEFAULT_WORLD_MAP,
  HUB_ISLAND,
  MAX_WORLD_MAP_JSON_LENGTH,
  WORLD_ISLANDS,
  WORLD_PROP_CATALOG,
  findHubIsland,
  parseWorldMapJson,
  sanitizeWorldMap,
  serializeWorldMap,
  type WorldPropPlacement,
} from '@sky/shared';
import {
  buildInstancedPropGroupFromTemplates,
  extractWorldGltfScene,
  isColliderNodeName,
  parseGltfWorldArrayBuffer,
} from '../GltfWorldLoader';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODELS_DIR = path.resolve(__dirname, '../../../public/world/models');

describe('WorldMap schema & GltfWorldLoader', () => {
  it('derives WORLD_ISLANDS and HUB_ISLAND directly from DEFAULT_WORLD_MAP', () => {
    expect(WORLD_ISLANDS).toBe(DEFAULT_WORLD_MAP.islands);
    expect(HUB_ISLAND).toBe(DEFAULT_WORLD_MAP.islands[0]);
    expect(findHubIsland(DEFAULT_WORLD_MAP).id).toBe('horizon-hub');
    expect(WORLD_PROP_CATALOG.length).toBeGreaterThanOrEqual(3);
  });

  it('sanitizes, round-trips, and validates WorldMap JSON payloads', () => {
    const json = serializeWorldMap(DEFAULT_WORLD_MAP, true);
    const parsed = parseWorldMapJson(json);
    expect(parsed).not.toBeNull();
    expect(parsed?.islands).toHaveLength(DEFAULT_WORLD_MAP.islands.length);
    expect(parsed?.props).toHaveLength(DEFAULT_WORLD_MAP.props.length);
    expect(parsed?.id).toBe(DEFAULT_WORLD_MAP.id);

    const dirty = sanitizeWorldMap({
      id: 'custom map!!',
      name: '  Archipelago\u0007 Test ',
      defaultThemeId: 'golden-hour',
      islands: [
        {
          id: 'dup',
          name: 'GLB Isle',
          biome: 'hub',
          position: { x: 999999, y: 0, z: -999999 },
          radius: 5,
          peakHeight: 9999,
          seed: 12,
          color: '#ABCDEF',
          visual: {
            type: 'gltf',
            modelUrl: '/world/models/custom.glb',
            scale: 2,
            colliderMode: 'visual_mesh',
          },
        },
        {
          id: 'dup',
          name: 'Second Isle',
          biome: 'unknown',
          position: { x: 500, y: 0, z: 500 },
          radius: 200,
          peakHeight: 40,
          seed: 44,
          color: 'bad-color',
        },
      ],
      props: [
        {
          id: 'p1',
          assetId: 'beacon-pylon',
          position: { x: 10, y: 12, z: -30 },
          rotationDeg: { x: 0, y: 720, z: 0 },
          scale: { x: 0, y: 999, z: 1 },
          collidable: true,
        },
      ],
    });

    expect(dirty.id).toBe('custommap');
    expect(dirty.name).toBe('Archipelago Test');
    expect(dirty.islands[0].position.x).toBe(50000);
    expect(dirty.islands[0].radius).toBe(30);
    expect(dirty.islands[0].peakHeight).toBe(2000);
    expect(dirty.islands[0].color).toBe('#abcdef');
    expect(dirty.islands[0].visual?.type).toBe('gltf');
    expect(dirty.islands[1].id).toBe('dup-2');
    expect(dirty.islands[1].biome).toBe('hub');
    expect(dirty.props[0].rotationDeg.y).toBe(360);
    expect(dirty.props[0].scale.x).toBe(0.02);
    expect(dirty.props[0].scale.y).toBe(200);

    // Falls back to default islands when islands array is empty
    const emptyIslands = sanitizeWorldMap({ id: 'empty', islands: [] });
    expect(emptyIslands.islands.length).toBe(DEFAULT_WORLD_MAP.islands.length);

    expect(parseWorldMapJson('')).toBeNull();
    expect(parseWorldMapJson('not-json')).toBeNull();
    expect(parseWorldMapJson('{"id":"no-islands"}')).toBeNull();
    expect(parseWorldMapJson('x'.repeat(MAX_WORLD_MAP_JSON_LENGTH + 1))).toBeNull();
  });

  it('matches Blender _collider naming including .001 suffixes', () => {
    expect(isColliderNodeName('Tower_collider')).toBe(true);
    expect(isColliderNodeName('Wall_Collider.001')).toBe(true);
    expect(isColliderNodeName('COLLIDER.012')).toBe(true);
    expect(isColliderNodeName('Hangar_Visual')).toBe(false);
    expect(isColliderNodeName('collider_helper_mesh')).toBe(false);
  });

  it('hides _collider meshes, extracts transformed trimesh, and honors colliderMode', () => {
    const template = new THREE.Group();
    const visualMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 4, 2),
      new THREE.MeshStandardMaterial({ color: '#cccccc' })
    );
    visualMesh.name = 'Tower_Visual';
    visualMesh.position.set(0, 2, 0);

    const colGroup = new THREE.Group();
    colGroup.name = 'Tower_collider.001';
    const colChild = new THREE.Mesh(
      new THREE.BoxGeometry(2, 4, 2),
      new THREE.MeshBasicMaterial()
    );
    colChild.name = 'ProxyBox';
    colChild.position.set(0, 2, 0);
    colGroup.add(colChild);

    template.add(visualMesh, colGroup);

    const extracted = extractWorldGltfScene(template, {
      colliderMode: 'named_collider',
      offset: { x: 10, y: 0, z: -5 },
      scale: 2,
    });

    expect(extracted.visualMeshCount).toBe(1);
    expect(extracted.colliderMeshNames).toEqual(['ProxyBox']);
    expect(extracted.collider).not.toBeNull();
    expect(extracted.collider!.indices.length).toBeGreaterThanOrEqual(36);

    // Check hidden collider and visible shadow-casting visual mesh
    let foundVisual = false;
    let foundCol = false;
    extracted.visualGroup.traverse((o) => {
      if (o instanceof THREE.Mesh && o.name === 'Tower_Visual') {
        foundVisual = true;
        expect(o.visible).toBe(true);
        expect(o.castShadow).toBe(true);
      }
      if (o instanceof THREE.Mesh && o.name === 'ProxyBox') {
        foundCol = true;
        expect(o.visible).toBe(false);
      }
    });
    expect(foundVisual).toBe(true);
    expect(foundCol).toBe(true);

    // Offset applied to vertices (x centered around 10)
    let minX = Infinity;
    let maxX = -Infinity;
    const verts = extracted.collider!.vertices;
    for (let i = 0; i < verts.length; i += 3) {
      if (verts[i] < minX) minX = verts[i];
      if (verts[i] > maxX) maxX = verts[i];
    }
    expect(minX).toBeCloseTo(8, 3);
    expect(maxX).toBeCloseTo(12, 3);

    // Mirror negative scale flips triangle winding deterministically
    const normalExtract = extractWorldGltfScene(template, {
      colliderMode: 'named_collider',
      scale: { x: 1, y: 1, z: 1 },
    });
    const mirrorExtract = extractWorldGltfScene(template, {
      colliderMode: 'named_collider',
      scale: { x: -1, y: 1, z: 1 },
    });
    expect(mirrorExtract.collider!.indices[1]).toBe(normalExtract.collider!.indices[2]);
    expect(mirrorExtract.collider!.indices[2]).toBe(normalExtract.collider!.indices[1]);

    // visual_mesh fallback when no _collider node exists
    const visualOnlyTemplate = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial()
    );
    box.name = 'Arch';
    visualOnlyTemplate.add(box);

    expect(
      extractWorldGltfScene(visualOnlyTemplate, { colliderMode: 'named_collider' }).collider
    ).toBeNull();
    expect(
      extractWorldGltfScene(visualOnlyTemplate, { colliderMode: 'visual_mesh' }).collider
    ).not.toBeNull();
    expect(
      extractWorldGltfScene(visualOnlyTemplate, { colliderMode: 'none' }).collider
    ).toBeNull();
  });

  it('batches repeated props into a single InstancedMesh per submesh and filters colliders', () => {
    const template = new THREE.Group();
    const vis = new THREE.Mesh(
      new THREE.BoxGeometry(1, 5, 1),
      new THREE.MeshStandardMaterial({ color: '#ff8800' })
    );
    vis.name = 'Post';
    const col = new THREE.Mesh(new THREE.BoxGeometry(1, 5, 1), new THREE.MeshBasicMaterial());
    col.name = 'Post_collider';
    template.add(vis, col);

    const templates = new Map<string, THREE.Object3D>([['/world/models/beacon-pylon.glb', template]]);
    const placements: WorldPropPlacement[] = [
      {
        id: 'pylon-a',
        assetId: 'beacon-pylon',
        position: { x: 0, y: 10, z: 0 },
        rotationDeg: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        collidable: true,
      },
      {
        id: 'pylon-b',
        assetId: 'beacon-pylon',
        position: { x: 20, y: 10, z: 0 },
        rotationDeg: { x: 0, y: 45, z: 0 },
        scale: { x: 1.5, y: 1.5, z: 1.5 },
        collidable: false,
      },
      {
        id: 'pylon-c',
        assetId: 'beacon-pylon',
        position: { x: -20, y: 10, z: 10 },
        rotationDeg: { x: 0, y: 90, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        collidable: true,
      },
    ];

    const built = buildInstancedPropGroupFromTemplates(placements, templates);
    expect(built.group.children).toHaveLength(1);
    const inst = built.group.children[0] as THREE.InstancedMesh;
    expect(inst).toBeInstanceOf(THREE.InstancedMesh);
    expect(inst.count).toBe(3);
    expect(inst.userData.propPlacementIds).toEqual(['pylon-a', 'pylon-b', 'pylon-c']);
    expect(built.colliders.map((c) => c.id)).toEqual(['prop:pylon-a', 'prop:pylon-c']);
    built.dispose();
  });

  it('parses the generated beacon-pylon.glb binary asset and extracts Pylon_collider', async () => {
    const glbPath = path.join(MODELS_DIR, 'beacon-pylon.glb');
    const fileBuf = fs.readFileSync(glbPath);
    const arrayBuf = fileBuf.buffer.slice(fileBuf.byteOffset, fileBuf.byteOffset + fileBuf.byteLength);

    const scene = await parseGltfWorldArrayBuffer(arrayBuf);
    const extracted = extractWorldGltfScene(scene, { colliderMode: 'named_collider' });

    expect(extracted.visualMeshCount).toBe(4);
    expect(extracted.colliderMeshNames).toEqual(['Pylon_collider']);
    expect(extracted.collider).not.toBeNull();
    expect(extracted.collider!.vertices.length).toBeGreaterThanOrEqual(72);
    expect(extracted.collider!.indices.length).toBe(36);
  });
});
