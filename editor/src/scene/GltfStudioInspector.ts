import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  AIRCRAFT_GLTF_NODE_NAMES,
  type AircraftNodeBindings,
  type ControlSurfaceState,
} from '@sky/shared';

export interface GltfNodeMatchStatus {
  slot: keyof typeof AIRCRAFT_GLTF_NODE_NAMES;
  expected: string;
  matched: string[];
}

export interface GltfInspectionReport {
  fileName: string;
  dimensions: { spanX: number; heightY: number; lengthZ: number };
  meshCount: number;
  triangleCount: number;
  nodeNames: string[];
  materialNames: string[];
  matches: GltfNodeMatchStatus[];
}

export interface StudioGltfAsset {
  scene: THREE.Group;
  report: GltfInspectionReport;
  applyControls: (surfaces: ControlSurfaceState, throttle: number, propAngle: number) => void;
  setAccentColor: (hex: string) => void;
  dispose: () => void;
}

const loader = new GLTFLoader();

function toCandidates(override: string | string[] | undefined, fallback: string): string[] {
  if (!override) return [fallback.toLowerCase()];
  if (typeof override === 'string') return [override.toLowerCase()];
  return override.map((s) => s.toLowerCase()).filter(Boolean);
}

function matches(name: string, candidates: string[], allowPrefix = false): boolean {
  const lower = name.toLowerCase();
  if (!lower) return false;
  for (const c of candidates) {
    if (lower === c || lower.startsWith(`${c}.`)) return true;
    if (allowPrefix && (lower.startsWith(`${c}_`) || lower.startsWith(`${c}-`))) return true;
  }
  return false;
}

function storeBase(obj: THREE.Object3D): void {
  if (!obj.userData.baseRotation) {
    obj.userData.baseRotation = { x: obj.rotation.x, y: obj.rotation.y, z: obj.rotation.z };
  }
}

export async function loadStudioGltfFile(
  file: File,
  overrides?: AircraftNodeBindings
): Promise<StudioGltfAsset> {
  const buffer = await file.arrayBuffer();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (result) => resolve(result),
      (err) => reject(err)
    );
  });

  const root = gltf.scene;
  const propellers: THREE.Object3D[] = [];
  const leftAilerons: THREE.Object3D[] = [];
  const rightAilerons: THREE.Object3D[] = [];
  const leftFlaps: THREE.Object3D[] = [];
  const rightFlaps: THREE.Object3D[] = [];
  const elevators: THREE.Object3D[] = [];
  const rudders: THREE.Object3D[] = [];
  const afterburners: THREE.Mesh[] = [];
  const accentMaterials: THREE.MeshStandardMaterial[] = [];

  const nodeNames: string[] = [];
  const materialNamesSet = new Set<string>();
  const matchedAccentNames: string[] = [];
  let meshCount = 0;
  let triangleCount = 0;

  const propC = toCandidates(overrides?.propeller, AIRCRAFT_GLTF_NODE_NAMES.propeller);
  const ailLC = toCandidates(overrides?.aileronLeft, AIRCRAFT_GLTF_NODE_NAMES.aileronLeft);
  const ailRC = toCandidates(overrides?.aileronRight, AIRCRAFT_GLTF_NODE_NAMES.aileronRight);
  const flapLC = toCandidates(overrides?.flapLeft, AIRCRAFT_GLTF_NODE_NAMES.flapLeft);
  const flapRC = toCandidates(overrides?.flapRight, AIRCRAFT_GLTF_NODE_NAMES.flapRight);
  const elevC = toCandidates(overrides?.elevator, AIRCRAFT_GLTF_NODE_NAMES.elevator);
  const rudC = toCandidates(overrides?.rudder, AIRCRAFT_GLTF_NODE_NAMES.rudder);
  const abC = toCandidates(overrides?.afterburner, AIRCRAFT_GLTF_NODE_NAMES.afterburner);
  const accentC = toCandidates(
    overrides?.liveryAccentMaterial,
    AIRCRAFT_GLTF_NODE_NAMES.liveryAccentMaterial
  );

  const clonedMats = new Map<THREE.Material, THREE.Material>();
  const cloneMat = (mat: THREE.Material): THREE.Material => {
    const existing = clonedMats.get(mat);
    if (existing) return existing;
    const copy = mat.clone();
    clonedMats.set(mat, copy);
    if (copy.name) {
      materialNamesSet.add(copy.name);
      if (copy instanceof THREE.MeshStandardMaterial && matches(copy.name, accentC, false)) {
        accentMaterials.push(copy);
        matchedAccentNames.push(copy.name);
      }
    }
    return copy;
  };

  root.traverse((obj) => {
    if (obj.name) nodeNames.push(obj.name);
    if (obj instanceof THREE.Mesh) {
      meshCount++;
      obj.castShadow = true;
      obj.receiveShadow = true;
      const geo = obj.geometry;
      if (geo.index) triangleCount += Math.floor(geo.index.count / 3);
      else if (geo.attributes.position) triangleCount += Math.floor(geo.attributes.position.count / 3);
      if (Array.isArray(obj.material)) obj.material = obj.material.map(cloneMat);
      else if (obj.material) obj.material = cloneMat(obj.material);
    }

    if (!obj.name) return;
    if (matches(obj.name, propC, true)) {
      storeBase(obj);
      propellers.push(obj);
    } else if (matches(obj.name, ailLC, false)) {
      storeBase(obj);
      leftAilerons.push(obj);
    } else if (matches(obj.name, ailRC, false)) {
      storeBase(obj);
      rightAilerons.push(obj);
    } else if (matches(obj.name, flapLC, false)) {
      storeBase(obj);
      leftFlaps.push(obj);
    } else if (matches(obj.name, flapRC, false)) {
      storeBase(obj);
      rightFlaps.push(obj);
    } else if (matches(obj.name, elevC, true)) {
      storeBase(obj);
      elevators.push(obj);
    } else if (matches(obj.name, rudC, true)) {
      storeBase(obj);
      rudders.push(obj);
    } else if (obj instanceof THREE.Mesh && matches(obj.name, abC, true)) {
      storeBase(obj);
      afterburners.push(obj);
    }
  });

  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  if (!box.isEmpty()) box.getSize(size);

  const report: GltfInspectionReport = {
    fileName: file.name,
    dimensions: {
      spanX: Number(size.x.toFixed(2)),
      heightY: Number(size.y.toFixed(2)),
      lengthZ: Number(size.z.toFixed(2)),
    },
    meshCount,
    triangleCount,
    nodeNames: Array.from(new Set(nodeNames)).sort(),
    materialNames: Array.from(materialNamesSet).sort(),
    matches: [
      { slot: 'propeller', expected: AIRCRAFT_GLTF_NODE_NAMES.propeller, matched: propellers.map((o) => o.name) },
      { slot: 'aileronLeft', expected: AIRCRAFT_GLTF_NODE_NAMES.aileronLeft, matched: leftAilerons.map((o) => o.name) },
      { slot: 'aileronRight', expected: AIRCRAFT_GLTF_NODE_NAMES.aileronRight, matched: rightAilerons.map((o) => o.name) },
      { slot: 'flapLeft', expected: AIRCRAFT_GLTF_NODE_NAMES.flapLeft, matched: leftFlaps.map((o) => o.name) },
      { slot: 'flapRight', expected: AIRCRAFT_GLTF_NODE_NAMES.flapRight, matched: rightFlaps.map((o) => o.name) },
      { slot: 'elevator', expected: AIRCRAFT_GLTF_NODE_NAMES.elevator, matched: elevators.map((o) => o.name) },
      { slot: 'rudder', expected: AIRCRAFT_GLTF_NODE_NAMES.rudder, matched: rudders.map((o) => o.name) },
      { slot: 'afterburner', expected: AIRCRAFT_GLTF_NODE_NAMES.afterburner, matched: afterburners.map((o) => o.name) },
      { slot: 'liveryAccentMaterial', expected: AIRCRAFT_GLTF_NODE_NAMES.liveryAccentMaterial, matched: matchedAccentNames },
    ],
  };

  return {
    scene: root,
    report,
    applyControls: (surfaces, throttle, propAngle) => {
      const ail = surfaces.aileron * 0.42;
      for (const a of leftAilerons) a.rotation.x = (a.userData.baseRotation?.x ?? 0) + ail;
      for (const a of rightAilerons) a.rotation.x = (a.userData.baseRotation?.x ?? 0) - ail;
      const flp = -surfaces.flaps * 0.58;
      for (const f of leftFlaps) f.rotation.x = (f.userData.baseRotation?.x ?? 0) + flp;
      for (const f of rightFlaps) f.rotation.x = (f.userData.baseRotation?.x ?? 0) + flp;
      for (const e of elevators) e.rotation.x = (e.userData.baseRotation?.x ?? 0) - surfaces.elevator * 0.42;
      for (const r of rudders) r.rotation.y = (r.userData.baseRotation?.y ?? 0) + surfaces.rudder * 0.45;
      for (const p of propellers) p.rotation.z = (p.userData.baseRotation?.z ?? 0) + propAngle;
      for (const ab of afterburners) {
        ab.visible = throttle > 0.12;
        ab.scale.setScalar(0.5 + throttle * 0.9);
      }
    },
    setAccentColor: (hex: string) => {
      for (const mat of accentMaterials) {
        mat.color.set(hex);
      }
    },
    dispose: () => {
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          geos.add(obj.geometry);
          if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
          else if (obj.material) mats.add(obj.material);
        }
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
