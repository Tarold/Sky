import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  AIRCRAFT_GLTF_NODE_NAMES,
  type AircraftNodeBindings,
  type GltfAircraftVisual,
} from '@sky/shared';

const DEG2RAD = Math.PI / 180;

export interface BoundGltfNodes {
  propellers: THREE.Object3D[];
  leftAilerons: THREE.Object3D[];
  rightAilerons: THREE.Object3D[];
  leftFlaps: THREE.Object3D[];
  rightFlaps: THREE.Object3D[];
  elevators: THREE.Object3D[];
  rudders: THREE.Object3D[];
  afterburners: THREE.Mesh[];
  accentMaterials: THREE.MeshStandardMaterial[];
  foundNodeNames: string[];
}

export interface LoadedGltfAircraft {
  group: THREE.Group;
  bindings: BoundGltfNodes;
}

const modelCache = new Map<string, Promise<THREE.Group>>();
const loader = new GLTFLoader();

function toNameList(
  override: string | string[] | undefined,
  defaultName: string
): string[] {
  if (!override) return [defaultName.toLowerCase()];
  if (typeof override === 'string') return [override.toLowerCase()];
  return override.map((s) => s.toLowerCase()).filter(Boolean);
}

function matchesName(nodeName: string, candidates: string[], allowPrefix = false): boolean {
  const lower = nodeName.toLowerCase();
  if (!lower) return false;
  for (const c of candidates) {
    if (lower === c) return true;
    // Match Blender duplicate suffixes such as "Propeller.001"
    if (lower.startsWith(`${c}.`)) return true;
    if (allowPrefix && (lower.startsWith(`${c}_`) || lower.startsWith(`${c}-`))) return true;
  }
  return false;
}

function storeBaseRotation(obj: THREE.Object3D): void {
  if (!obj.userData.baseRotation) {
    obj.userData.baseRotation = {
      x: obj.rotation.x,
      y: obj.rotation.y,
      z: obj.rotation.z,
    };
  }
}

/**
 * Traverses a cloned GLTF aircraft hierarchy, enables shadows, clones materials for
 * per-instance tinting/disposal, and binds optional animated nodes by name.
 * Plain static meshes with no matching node names remain safe and fly immediately.
 */
export function bindGltfAircraftNodes(
  root: THREE.Object3D,
  overrides?: AircraftNodeBindings
): BoundGltfNodes {
  const bindings: BoundGltfNodes = {
    propellers: [],
    leftAilerons: [],
    rightAilerons: [],
    leftFlaps: [],
    rightFlaps: [],
    elevators: [],
    rudders: [],
    afterburners: [],
    accentMaterials: [],
    foundNodeNames: [],
  };

  const propNames = toNameList(overrides?.propeller, AIRCRAFT_GLTF_NODE_NAMES.propeller);
  const ailLNames = toNameList(overrides?.aileronLeft, AIRCRAFT_GLTF_NODE_NAMES.aileronLeft);
  const ailRNames = toNameList(overrides?.aileronRight, AIRCRAFT_GLTF_NODE_NAMES.aileronRight);
  const flapLNames = toNameList(overrides?.flapLeft, AIRCRAFT_GLTF_NODE_NAMES.flapLeft);
  const flapRNames = toNameList(overrides?.flapRight, AIRCRAFT_GLTF_NODE_NAMES.flapRight);
  const elevNames = toNameList(overrides?.elevator, AIRCRAFT_GLTF_NODE_NAMES.elevator);
  const rudNames = toNameList(overrides?.rudder, AIRCRAFT_GLTF_NODE_NAMES.rudder);
  const abNames = toNameList(overrides?.afterburner, AIRCRAFT_GLTF_NODE_NAMES.afterburner);
  const accentMatNames = toNameList(
    overrides?.liveryAccentMaterial,
    AIRCRAFT_GLTF_NODE_NAMES.liveryAccentMaterial
  );

  const seenAccent = new Set<THREE.MeshStandardMaterial>();
  const clonedMaterials = new Map<THREE.Material, THREE.Material>();

  const cloneMat = (mat: THREE.Material): THREE.Material => {
    const cached = clonedMaterials.get(mat);
    if (cached) return cached;
    const copy = mat.clone();
    clonedMaterials.set(mat, copy);
    if (
      copy instanceof THREE.MeshStandardMaterial &&
      matchesName(copy.name, accentMatNames, false) &&
      !seenAccent.has(copy)
    ) {
      seenAccent.add(copy);
      bindings.accentMaterials.push(copy);
    }
    return copy;
  };

  root.traverse((obj) => {
    if (obj.name) {
      bindings.foundNodeNames.push(obj.name);
    }

    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(cloneMat);
      } else if (obj.material) {
        obj.material = cloneMat(obj.material);
      }
    }

    const name = obj.name || '';
    if (!name) return;

    if (matchesName(name, propNames, true)) {
      storeBaseRotation(obj);
      bindings.propellers.push(obj);
    } else if (matchesName(name, ailLNames, false)) {
      storeBaseRotation(obj);
      bindings.leftAilerons.push(obj);
    } else if (matchesName(name, ailRNames, false)) {
      storeBaseRotation(obj);
      bindings.rightAilerons.push(obj);
    } else if (matchesName(name, flapLNames, false)) {
      storeBaseRotation(obj);
      bindings.leftFlaps.push(obj);
    } else if (matchesName(name, flapRNames, false)) {
      storeBaseRotation(obj);
      bindings.rightFlaps.push(obj);
    } else if (matchesName(name, elevNames, true)) {
      storeBaseRotation(obj);
      bindings.elevators.push(obj);
    } else if (matchesName(name, rudNames, true)) {
      storeBaseRotation(obj);
      bindings.rudders.push(obj);
    } else if (obj instanceof THREE.Mesh && matchesName(name, abNames, true)) {
      storeBaseRotation(obj);
      bindings.afterburners.push(obj);
    }
  });

  return bindings;
}

function fetchGltfTemplate(url: string): Promise<THREE.Group> {
  let promise = modelCache.get(url);
  if (!promise) {
    promise = loader.loadAsync(url).then((gltf) => gltf.scene);
    promise.catch(() => {
      modelCache.delete(url);
    });
    modelCache.set(url, promise);
  }
  return promise;
}

export async function loadGltfAircraft(
  visual: GltfAircraftVisual
): Promise<LoadedGltfAircraft> {
  if (!visual.modelUrl) {
    throw new Error('GLTF aircraft visual requires a non-empty modelUrl.');
  }
  const template = await fetchGltfTemplate(visual.modelUrl);
  const modelClone = template.clone(true);

  if (typeof visual.scale === 'number') {
    modelClone.scale.setScalar(visual.scale);
  } else if (visual.scale) {
    modelClone.scale.set(visual.scale.x, visual.scale.y, visual.scale.z);
  }

  if (visual.offset) {
    modelClone.position.set(visual.offset.x, visual.offset.y, visual.offset.z);
  }

  if (visual.rotationDeg) {
    modelClone.rotation.set(
      visual.rotationDeg.x * DEG2RAD,
      visual.rotationDeg.y * DEG2RAD,
      visual.rotationDeg.z * DEG2RAD
    );
  }

  const wrapper = new THREE.Group();
  wrapper.name = 'GltfAircraftWrapper';
  wrapper.add(modelClone);

  const bindings = bindGltfAircraftNodes(wrapper, visual.nodes);
  return { group: wrapper, bindings };
}

export function clearGltfAircraftCache(): void {
  modelCache.clear();
}
