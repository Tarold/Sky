import * as THREE from 'three';
import {
  DEFAULT_VISUAL_THEME,
  type IslandColliderData,
  type IslandDefinition,
  type RunwayDefinition,
  type VisualTheme,
  type VisualThemeTerrain,
} from '@sky/shared';
import { loadGltfIslandModel } from './GltfWorldLoader';

function hash2D(ix: number, iz: number, seed: number): number {
  let n = ix * 374761393 + iz * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, z * freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return sum / norm;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes distance from a local island point (lx, lz) into the runway's oriented frame.
 */
function toRunwayLocal(
  rw: RunwayDefinition,
  islandPos: { x: number; z: number },
  lx: number,
  lz: number
): { along: number; across: number } {
  const dx = islandPos.x + lx - rw.center.x;
  const dz = islandPos.z + lz - rw.center.z;
  const s = Math.sin(rw.headingRad);
  const c = Math.cos(rw.headingRad);
  // Forward axis is (sin(h), -cos(h)); Right axis is (cos(h), sin(h))
  const along = dx * s - dz * c;
  const across = dx * c + dz * s;
  return { along, across };
}

/**
 * Deterministic height function shared by visual meshes, Rapier colliders, and props.
 */
export function sampleIslandHeight(def: IslandDefinition, lx: number, lz: number): number {
  const dist = Math.hypot(lx, lz);
  const n = fbm(lx * 0.0045, lz * 0.0045, def.seed, 4);
  const warp = (n - 0.5) * 0.24;
  const normR = dist / def.radius + warp;

  // Base island falloff into ocean floor (-10m)
  let h = -10;

  if (def.biome === 'hub') {
    const mask = 1 - smoothstep(0.62, 1.02, normR);
    const hills = (fbm(lx * 0.007, lz * 0.007, def.seed + 5, 3) - 0.25) * def.peakHeight;
    h = -10 + mask * (23 + Math.max(0, hills));
  } else if (def.biome === 'volcano') {
    const mask = 1 - smoothstep(0.18, 1.0, normR);
    const cone = Math.pow(mask, 1.35) * def.peakHeight;
    const ridge = (fbm(lx * 0.011, lz * 0.011, def.seed + 9, 3) - 0.5) * 42 * mask;
    // Carve volcanic crater near the summit
    const crater = smoothstep(0.24, 0.06, dist / def.radius);
    h = -10 + cone + ridge - crater * 85;
  } else if (def.biome === 'lighthouse') {
    const mask = 1 - smoothstep(0.45, 0.98, normR);
    const cliff = Math.pow(mask, 0.85) * def.peakHeight;
    const detail = (fbm(lx * 0.013, lz * 0.013, def.seed + 13, 3) - 0.5) * 20 * mask;
    h = -10 + cliff + detail;
  } else if (def.biome === 'atoll') {
    // Low tropical sandy ring & turquoise lagoon depression away from airstrip
    const mask = 1 - smoothstep(0.68, 1.02, normR);
    const dunes = fbm(lx * 0.009, lz * 0.009, def.seed + 17, 3) * def.peakHeight;
    h = -8 + mask * (12.5 + dunes * 0.55);
  }

  // Flatten terrain smoothly beneath and around any runway
  if (def.runway) {
    const { along, across } = toRunwayLocal(def.runway, def.position, lx, lz);
    const halfL = def.runway.length * 0.5;
    const halfW = def.runway.width * 0.5;
    const padL = Math.max(0, Math.abs(along) - (halfL + 36));
    const padW = Math.max(0, Math.abs(across) - (halfW + 32));
    const runwayDist = Math.hypot(padL, padW);
    const flatBlend = 1 - smoothstep(0, 75, runwayDist);
    const targetY = def.runway.elevation - 0.12;
    h = h * (1 - flatBlend) + targetY * flatBlend;
  }

  return h;
}

function vertexColorForHeight(
  def: IslandDefinition,
  y: number,
  distRatio: number,
  terrain: VisualThemeTerrain,
  out: THREE.Color
): THREE.Color {
  if (y < -2.0) return out.set(terrain.deepWaterColor);
  if (y < 1.2) return out.set(terrain.shallowWaterColor);
  if (y < 4.5) return out.set(terrain.sandColor);

  if (def.biome === 'volcano') {
    if (distRatio < 0.14 && y > def.peakHeight * 0.55) return out.set(terrain.biomes.volcano.craterColor);
    if (y > 140) return out.set(terrain.biomes.volcano.highColor);
    if (y > 60) return out.set(terrain.biomes.volcano.midColor);
    return out.set(terrain.biomes.volcano.lowColor);
  }
  if (def.biome === 'lighthouse') {
    if (y > 46) return out.set(terrain.biomes.lighthouse.highColor);
    if (y > 18) return out.set(terrain.biomes.lighthouse.midColor);
    return out.set(terrain.biomes.lighthouse.lowColor);
  }
  if (def.biome === 'atoll') {
    if (y < 7.5) return out.set(terrain.biomes.atoll.duneColor);
    return out.set(terrain.biomes.atoll.foliageColor);
  }
  // Hub island
  if (y > 32) return out.set(terrain.biomes.hub.highColor);
  if (y > 13.5) return out.set(terrain.biomes.hub.midColor);
  return out.set(terrain.biomes.hub.lowColor);
}

function getTerrainPaletteSignature(terrain: VisualThemeTerrain): string {
  return JSON.stringify([
    terrain.deepWaterColor,
    terrain.shallowWaterColor,
    terrain.sandColor,
    terrain.biomes,
  ]);
}

function recolorTerrainGeometry(
  geom: THREE.BufferGeometry,
  def: IslandDefinition,
  terrain: VisualThemeTerrain
): void {
  const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
  const colorAttr = geom.getAttribute('color') as THREE.BufferAttribute;
  const tmpColor = new THREE.Color();
  const invRadius = 1 / Math.max(1e-4, def.radius);

  for (let i = 0; i < posAttr.count; i++) {
    const lx = posAttr.getX(i);
    const y = posAttr.getY(i);
    const lz = posAttr.getZ(i);
    vertexColorForHeight(def, y, Math.hypot(lx, lz) * invRadius, terrain, tmpColor);
    colorAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
  }
  colorAttr.needsUpdate = true;
}

function buildTerrainGeometry(
  def: IslandDefinition,
  segments: number,
  computeColliderData: boolean,
  terrain: VisualThemeTerrain
): { geometry: THREE.BufferGeometry; collider?: IslandColliderData } {
  const size = def.radius * 2.4;
  const step = size / segments;
  const half = size * 0.5;
  const vCount = (segments + 1) * (segments + 1);

  const positions = new Float32Array(vCount * 3);
  const colors = new Float32Array(vCount * 3);
  const tmpColor = new THREE.Color();

  for (let iz = 0; iz <= segments; iz++) {
    const lz = -half + iz * step;
    for (let ix = 0; ix <= segments; ix++) {
      const lx = -half + ix * step;
      const y = sampleIslandHeight(def, lx, lz);
      const idx = iz * (segments + 1) + ix;
      positions[idx * 3] = lx;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = lz;

      vertexColorForHeight(def, y, Math.hypot(lx, lz) / def.radius, terrain, tmpColor);
      colors[idx * 3] = tmpColor.r;
      colors[idx * 3 + 1] = tmpColor.g;
      colors[idx * 3 + 2] = tmpColor.b;
    }
  }

  const indices = new Uint32Array(segments * segments * 6);
  let ptr = 0;
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iz * (segments + 1) + ix;
      const b = a + 1;
      const c = (iz + 1) * (segments + 1) + ix;
      const d = c + 1;
      // CCW upward-facing winding (+Y)
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();

  if (computeColliderData) {
    return {
      geometry: geom,
      collider: {
        id: def.id,
        position: { ...def.position },
        vertices: positions.slice(),
        indices: indices.slice(),
        runway: def.runway,
      },
    };
  }
  return { geometry: geom };
}

function createRunwayMesh(rw: RunwayDefinition, islandPos: { x: number; z: number }): THREE.Group {
  const g = new THREE.Group();
  g.name = 'RunwayGroup';
  g.userData.isRunway = true;
  g.position.set(rw.center.x - islandPos.x, rw.elevation, rw.center.z - islandPos.z);
  g.rotation.y = -rw.headingRad;

  const isPaved = rw.surface === 'paved';
  const baseMat = new THREE.MeshStandardMaterial({
    color: isPaved ? '#374151' : '#b3956e',
    roughness: 0.92,
    metalness: 0.05,
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(rw.width, 0.25, rw.length), baseMat);
  base.position.y = -0.1;
  base.receiveShadow = true;
  g.add(base);

  // Centerline & threshold markings
  const markMat = new THREE.MeshBasicMaterial({ color: isPaved ? '#f8fafc' : '#efe7d2' });
  const dashCount = Math.floor(rw.length / 26);
  for (let i = 0; i < dashCount; i++) {
    const z = -rw.length * 0.42 + i * (rw.length * 0.84) / Math.max(1, dashCount - 1);
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 11), markMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(0, 0.04, z);
    g.add(dash);
  }

  // Threshold stripes at both ends
  for (const dir of [-1, 1]) {
    for (let s = -2; s <= 2; s++) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 12), markMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(s * 3.8, 0.045, dir * (rw.length * 0.46));
      g.add(stripe);
    }
  }

  // Edge beacon lights
  const lightGeom = new THREE.SphereGeometry(0.55, 6, 6);
  const edgeMat = new THREE.MeshBasicMaterial({ color: '#fde047' });
  const endMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });
  const numLights = 10;
  for (let i = 0; i <= numLights; i++) {
    const z = -rw.length * 0.48 + (i / numLights) * rw.length * 0.96;
    const isEnd = i === 0 || i === numLights;
    for (const side of [-1, 1]) {
      const bulb = new THREE.Mesh(lightGeom, isEnd ? endMat : edgeMat);
      bulb.position.set(side * (rw.width * 0.5 + 1.8), 0.7, z);
      g.add(bulb);
    }
  }

  return g;
}

function addTrees(def: IslandDefinition, target: THREE.Group): void {
  const density = def.treeDensity ?? 1.0;
  if (density <= 0.001) return;

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#785032', flatShading: true });
  const pineMat = new THREE.MeshStandardMaterial({ color: '#2d7a47', flatShading: true });
  const palmMat = new THREE.MeshStandardMaterial({ color: '#46a34f', flatShading: true });

  const trunkGeom = new THREE.CylinderGeometry(0.5, 0.85, 7, 5);
  const pineTopGeom = new THREE.ConeGeometry(4.2, 12, 6);
  const palmTopGeom = new THREE.DodecahedronGeometry(4.2, 0);

  let seed = def.seed * 97;
  const rng = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const baseCount = def.biome === 'volcano' ? 35 : def.biome === 'lighthouse' ? 22 : 55;
  const count = Math.round(baseCount * density);

  for (let i = 0; i < count; i++) {
    // Draw all random values up front so editing clear zones never shifts unrelated trees
    const rAngle = rng();
    const rDist = rng();
    const rScale = rng();
    const rRot = rng();

    const angle = rAngle * Math.PI * 2;
    const r = (0.25 + rDist * 0.62) * def.radius;
    const lx = Math.cos(angle) * r;
    const lz = Math.sin(angle) * r;
    const y = sampleIslandHeight(def, lx, lz);

    if (y < 5.5 || (def.biome === 'volcano' && y > 110)) continue;

    // Keep trees well clear of runway corridor
    if (def.runway) {
      const { along, across } = toRunwayLocal(def.runway, def.position, lx, lz);
      if (Math.abs(along) < def.runway.length * 0.5 + 55 && Math.abs(across) < def.runway.width * 0.5 + 38) {
        continue;
      }
    }

    // Exclude trees inside user-defined clear zones
    if (def.treeClearZones && def.treeClearZones.length > 0) {
      const wx = def.position.x + lx;
      const wz = def.position.z + lz;
      let excluded = false;
      for (const zone of def.treeClearZones) {
        const dx = wx - zone.center.x;
        const dz = wz - zone.center.z;
        if (dx * dx + dz * dz <= zone.radius * zone.radius) {
          excluded = true;
          break;
        }
      }
      if (excluded) continue;
    }

    const scale = 0.75 + rScale * 0.65;
    const tree = new THREE.Group();
    tree.name = 'ProceduralTree';
    tree.userData.isProceduralTree = true;
    const trunk = new THREE.Mesh(trunkGeom, trunkMat);
    trunk.position.y = 3.5;
    tree.add(trunk);

    const isPalm = def.biome === 'atoll' || (def.biome === 'hub' && y < 13);
    const canopy = new THREE.Mesh(
      isPalm ? palmTopGeom : pineTopGeom,
      isPalm ? palmMat : pineMat
    );
    canopy.position.y = isPalm ? 8.2 : 10.5;
    if (isPalm) canopy.scale.set(1.3, 0.55, 1.3);
    tree.add(canopy);

    tree.position.set(lx, y - 0.4, lz);
    tree.scale.setScalar(scale);
    tree.rotation.y = rRot * Math.PI * 2;
    target.add(tree);
  }
}

function addHubBuildings(def: IslandDefinition, target: THREE.Group): void {
  const rw = def.runway!;
  const wallMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', flatShading: true });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#0284c7', flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0c4a6e',
    emissiveIntensity: 0.35,
    flatShading: true,
  });

  // Control tower east of runway
  const tower = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(11, 26, 11), wallMat);
  base.position.y = 13;
  base.castShadow = true;
  tower.add(base);

  const cab = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 6.2, 6, 8), glassMat);
  cab.position.y = 28.5;
  tower.add(cab);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(9.6, 8.8, 1.6, 8), roofMat);
  cap.position.y = 32.2;
  tower.add(cap);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(1.1, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#f97316' })
  );
  beacon.position.y = 37;
  tower.add(beacon);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 5, 5), wallMat);
  mast.position.y = 34.5;
  tower.add(mast);

  tower.position.set(44, rw.elevation - 0.5, -25);
  target.add(tower);

  // Two stylized hangars
  for (let i = 0; i < 2; i++) {
    const hangar = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(28, 11, 22), wallMat);
    body.position.y = 5.5;
    body.castShadow = true;
    body.receiveShadow = true;
    hangar.add(body);

    const roof = new THREE.Mesh(
      new THREE.CylinderGeometry(11.5, 11.5, 28.4, 8, 1, false, 0, Math.PI),
      roofMat
    );
    roof.rotation.z = Math.PI / 2;
    roof.rotation.y = Math.PI / 2;
    roof.position.y = 11;
    hangar.add(roof);

    hangar.position.set(50, rw.elevation - 0.4, 24 + i * 38);
    target.add(hangar);
  }
}

function addVolcanoDetails(def: IslandDefinition, target: THREE.Group): void {
  // Glowing lava pool inside the crater
  const lavaGeom = new THREE.CircleGeometry(36, 16);
  lavaGeom.rotateX(-Math.PI / 2);
  const lavaMat = new THREE.MeshBasicMaterial({ color: '#ff5511' });
  const lava = new THREE.Mesh(lavaGeom, lavaMat);
  lava.position.set(0, def.peakHeight * 0.62, 0);
  target.add(lava);
}

function addLighthouseDetails(def: IslandDefinition, target: THREE.Group): { beam?: THREE.Object3D } {
  const lhY = sampleIslandHeight(def, 0, 0);
  const lh = new THREE.Group();
  lh.position.set(0, lhY - 1, 0);

  const whiteMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', flatShading: true });
  const redMat = new THREE.MeshStandardMaterial({ color: '#dc2626', flatShading: true });

  // Striped tower
  for (let i = 0; i < 4; i++) {
    const rBot = 6.2 - i * 0.85;
    const rTop = rBot - 0.85;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, 9, 10),
      i % 2 === 0 ? whiteMat : redMat
    );
    seg.position.y = 4.5 + i * 9;
    seg.castShadow = true;
    lh.add(seg);
  }

  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(2.8, 2.8, 4.5, 10),
    new THREE.MeshBasicMaterial({ color: '#fef08a' })
  );
  lamp.position.y = 38.2;
  lh.add(lamp);

  const dome = new THREE.Mesh(new THREE.ConeGeometry(3.8, 4.2, 10), redMat);
  dome.position.y = 42.5;
  lh.add(dome);

  // Rotating translucent light beam
  const beamGroup = new THREE.Group();
  beamGroup.position.y = 38.2;
  const beamGeom = new THREE.ConeGeometry(16, 140, 12, 1, true);
  beamGeom.rotateZ(Math.PI / 2);
  beamGeom.translate(70, 0, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  beamGroup.add(new THREE.Mesh(beamGeom, beamMat));
  const beam2 = new THREE.Mesh(beamGeom, beamMat);
  beam2.rotation.y = Math.PI;
  beamGroup.add(beam2);
  lh.add(beamGroup);

  target.add(lh);
  return { beam: beamGroup };
}

export interface BuildIslandOptions {
  onAsyncCollider?: (collider: IslandColliderData) => void;
  isDisposed?: () => boolean;
}

export interface BuiltIsland {
  def: IslandDefinition;
  lod: THREE.LOD;
  collider: IslandColliderData;
  applyTheme: (theme: VisualTheme) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

function disposeObjectTree(root: THREE.Object3D): void {
  const geoms = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      geoms.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) mats.add(m);
      } else if (obj.material) {
        mats.add(obj.material);
      }
    }
  });
  for (const g of geoms) g.dispose();
  for (const m of mats) m.dispose();
}

export function buildIsland(
  def: IslandDefinition,
  initialTheme: VisualTheme = DEFAULT_VISUAL_THEME,
  options?: BuildIslandOptions
): BuiltIsland {
  const lod = new THREE.LOD();
  lod.position.set(def.position.x, def.position.y, def.position.z);

  if (def.visual?.type === 'gltf') {
    const highGroup = new THREE.Group();
    if (def.runway) {
      highGroup.add(createRunwayMesh(def.runway, def.position));
    }
    lod.addLevel(highGroup, 0);

    let localDisposed = false;
    const visual = def.visual;
    loadGltfIslandModel(visual)
      .then((extracted) => {
        if (localDisposed || options?.isDisposed?.()) {
          disposeObjectTree(extracted.visualGroup);
          return;
        }
        highGroup.add(extracted.visualGroup);
        if (extracted.collider) {
          options?.onAsyncCollider?.({
            id: `${def.id}:gltf`,
            position: { ...def.position },
            vertices: extracted.collider.vertices,
            indices: extracted.collider.indices,
          });
        }
      })
      .catch((err) => {
        console.warn(`[IslandBuilder] Failed to load GLTF island "${def.id}" (${visual.modelUrl}):`, err);
      });

    return {
      def,
      lod,
      collider: {
        id: def.id,
        position: { ...def.position },
        vertices: new Float32Array(0),
        indices: new Uint32Array(0),
        runway: def.runway,
      },
      applyTheme: () => {
        // GLTF island uses its authored PBR materials and responds to scene lights/fog
      },
      update: () => {},
      dispose: () => {
        localDisposed = true;
        disposeObjectTree(lod);
      },
    };
  }

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: initialTheme.terrain.flatShading,
    roughness: initialTheme.terrain.roughness,
    metalness: initialTheme.terrain.metalness,
  });

  // LOD 0: Detailed mesh + props + runway
  const highDetail = buildTerrainGeometry(def, 48, true, initialTheme.terrain);
  const highGroup = new THREE.Group();
  const highMesh = new THREE.Mesh(highDetail.geometry, terrainMat);
  highMesh.castShadow = true;
  highMesh.receiveShadow = true;
  highGroup.add(highMesh);

  // Stylized shoreline foam ring
  const foamRingGeom = new THREE.RingGeometry(def.radius * 0.88, def.radius * 1.04, 36);
  foamRingGeom.rotateX(-Math.PI / 2);
  const foamMat = new THREE.MeshBasicMaterial({
    color: initialTheme.terrain.foamRingColor,
    transparent: true,
    opacity: initialTheme.terrain.foamRingOpacity,
    depthWrite: false,
  });
  const foamRing = new THREE.Mesh(foamRingGeom, foamMat);
  foamRing.position.y = 0.7;
  highGroup.add(foamRing);

  if (def.runway) {
    highGroup.add(createRunwayMesh(def.runway, def.position));
  }

  if (def.proceduralDetails !== false) {
    addTrees(def, highGroup);
    if (def.biome === 'volcano') {
      addVolcanoDetails(def, highGroup);
    }
  }

  // LOD 1: Simplified low-poly distant silhouette
  const lowDetail = buildTerrainGeometry(def, 14, false, initialTheme.terrain);
  const lowMesh = new THREE.Mesh(lowDetail.geometry, terrainMat);

  lod.addLevel(highGroup, 0);
  lod.addLevel(lowMesh, 3200);

  let lastPaletteSig = getTerrainPaletteSignature(initialTheme.terrain);

  return {
    def,
    lod,
    collider: highDetail.collider!,
    applyTheme: (theme: VisualTheme) => {
      const t = theme.terrain;
      terrainMat.roughness = t.roughness;
      terrainMat.metalness = t.metalness;
      if (terrainMat.flatShading !== t.flatShading) {
        terrainMat.flatShading = t.flatShading;
        terrainMat.needsUpdate = true;
      }
      foamMat.color.set(t.foamRingColor);
      foamMat.opacity = t.foamRingOpacity;

      const sig = getTerrainPaletteSignature(t);
      if (sig !== lastPaletteSig) {
        lastPaletteSig = sig;
        recolorTerrainGeometry(highDetail.geometry, def, t);
        recolorTerrainGeometry(lowDetail.geometry, def, t);
      }
    },
    update: () => {},
    dispose: () => {
      disposeObjectTree(lod);
    },
  };
}
