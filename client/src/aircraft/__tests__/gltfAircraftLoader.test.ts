import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  DEFAULT_AIRCRAFT_DESIGN,
  computeCockpitEyeOffset,
  computeWingtipPositions,
  getAircraftById,
  sanitizeAircraftDesign,
  sanitizeAircraftId,
} from '@sky/shared';
import { bindGltfAircraftNodes } from '../GltfAircraftLoader';

describe('Flexible aircraft schema & GLTF binding', () => {
  it('resolves catalog IDs and falls back safely for unknown IDs', () => {
    expect(getAircraftById('sky-viper').id).toBe('sky-viper');
    expect(getAircraftById('non-existent-plane').id).toBe(DEFAULT_AIRCRAFT_DESIGN.id);
    expect(getAircraftById(undefined).id).toBe(DEFAULT_AIRCRAFT_DESIGN.id);
    expect(sanitizeAircraftId('bad/id?with space!')).toBe('badidwithspace');
  });

  it('sanitizes gltf visual config and attachments', () => {
    const clean = sanitizeAircraftDesign({
      id: 'custom-glb',
      name: 'Custom GLB',
      visual: {
        type: 'gltf',
        modelUrl: '/aircraft/models/test.glb',
        scale: 500,
        offset: { x: 0, y: -0.5, z: 0 },
        rotationDeg: { x: 0, y: 180, z: 0 },
        nodes: {
          propeller: 'MainProp',
          liveryAccentMaterial: 'Paint_Accent',
        },
      },
      attachments: {
        cockpitEyeOffset: { x: 0, y: 1.2, z: -0.4 },
        wingtipLeft: { x: -6, y: 0.4, z: 0.8 },
        wingtipRight: { x: 6, y: 0.4, z: 0.8 },
      },
    });

    expect(clean.visual?.type).toBe('gltf');
    if (clean.visual?.type === 'gltf') {
      expect(clean.visual.modelUrl).toBe('/aircraft/models/test.glb');
      expect(clean.visual.scale).toBe(100);
      expect(clean.visual.rotationDeg?.y).toBe(180);
      expect(clean.visual.nodes?.propeller).toBe('MainProp');
      expect(clean.visual.nodes?.liveryAccentMaterial).toBe('Paint_Accent');
    }

    const tips = computeWingtipPositions(clean);
    expect(tips.left.x).toBe(-6);
    expect(tips.right.x).toBe(6);
    expect(computeCockpitEyeOffset(clean).y).toBe(1.2);
  });

  it('binds standard node names and isolates cloned accent materials', () => {
    const root = new THREE.Group();
    const sharedMat = new THREE.MeshStandardMaterial({ name: 'Livery_Accent', color: '#ffffff' });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 2), sharedMat);
    body.name = 'Fuselage';

    const prop = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 0.1), sharedMat);
    prop.name = 'Propeller';
    prop.rotation.z = 0.25;

    const ailL = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 0.3), sharedMat);
    ailL.name = 'Aileron_L';
    const ailR = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 0.3), sharedMat);
    ailR.name = 'Aileron_R';
    const flapL = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 0.3), sharedMat);
    flapL.name = 'Flap_L';
    const flapR = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 0.3), sharedMat);
    flapR.name = 'Flap_R';
    const elev = new THREE.Mesh(new THREE.BoxGeometry(2, 0.1, 0.4), sharedMat);
    elev.name = 'Elevator';
    const rud = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.4), sharedMat);
    rud.name = 'Rudder';
    const ab = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1, 8), sharedMat);
    ab.name = 'Afterburner';

    root.add(body, prop, ailL, ailR, flapL, flapR, elev, rud, ab);
    const bindings = bindGltfAircraftNodes(root);

    expect(bindings.propellers).toHaveLength(1);
    expect(bindings.propellers[0].userData.baseRotation.z).toBeCloseTo(0.25, 5);
    expect(bindings.leftAilerons).toHaveLength(1);
    expect(bindings.rightAilerons).toHaveLength(1);
    expect(bindings.leftFlaps).toHaveLength(1);
    expect(bindings.rightFlaps).toHaveLength(1);
    expect(bindings.elevators).toHaveLength(1);
    expect(bindings.rudders).toHaveLength(1);
    expect(bindings.afterburners).toHaveLength(1);
    expect(bindings.accentMaterials).toHaveLength(1);

    // Ensure cloned material does not mutate the original template material
    bindings.accentMaterials[0].color.set('#ef4444');
    expect(sharedMat.color.getHexString()).toBe('ffffff');
  });

  it('gracefully handles a plain static mesh without control nodes', () => {
    const root = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(2, 1, 5),
      new THREE.MeshStandardMaterial({ color: '#cccccc' })
    );
    hull.name = 'StaticAirframe';
    root.add(hull);

    const bindings = bindGltfAircraftNodes(root);
    expect(bindings.propellers).toHaveLength(0);
    expect(bindings.leftAilerons).toHaveLength(0);
    expect(bindings.elevators).toHaveLength(0);
    expect(bindings.accentMaterials).toHaveLength(0);
    expect(hull.castShadow).toBe(true);
    expect(hull.receiveShadow).toBe(true);
  });

  it('registers the built-in Bird GLTF aircraft with custom attachments', () => {
    const bird = getAircraftById('bird');
    expect(bird.id).toBe('bird');
    expect(bird.name).toBe('Bird');
    expect(bird.visual?.type).toBe('gltf');
    if (bird.visual?.type === 'gltf') {
      expect(bird.visual.modelUrl).toBe('/aircraft/models/bird.glb');
    }

    expect(computeCockpitEyeOffset(bird)).toEqual({ x: 0, y: 0.5616, z: -2.734 });
    const tips = computeWingtipPositions(bird);
    expect(tips.left.x).toBe(-5.8);
    expect(tips.right.x).toBe(5.8);
  });
});
