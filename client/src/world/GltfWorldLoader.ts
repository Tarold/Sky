import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  getWorldPropAssetById,
  type GltfIslandVisual,
  type IslandColliderData,
  type Vec3,
  type WorldColliderMode,
  type WorldPropPlacement,
} from '@sky/shared';

const DEG2RAD = Math.PI / 180;

export interface ExtractedTrimesh {
  vertices: Float32Array;
  indices: Uint32Array;
}

export interface ExtractedWorldScene {
  visualGroup: THREE.Group;
  collider: ExtractedTrimesh | null;
  colliderMeshNames: string[];
  visualMeshCount: number;
}

export interface BuiltWorldProps {
  group: THREE.Group;
  colliders: IslandColliderData[];
  update: (dt: number) => void;
  dispose: () => void;
}

/**
 * Builds the translucent rotating double-cone beacon beam for lighthouse props.
 */
export function createLighthouseBeamGroup(): THREE.Group {
  const beamGroup = new THREE.Group();
  beamGroup.name = 'LighthouseBeamGroup';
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

  const beam1 = new THREE.Mesh(beamGeom, beamMat);
  const beam2 = new THREE.Mesh(beamGeom, beamMat);
  beam2.rotation.y = Math.PI;
  beamGroup.add(beam1, beam2);
  return beamGroup;
}

const modelCache = new Map<string, Promise<THREE.Group>>();
const loader = new GLTFLoader();

/**
 * Matches Blender collider naming convention (case-insensitive), ignoring
 * trailing duplicate suffixes such as ".001" or ".042".
 */
export function isColliderNodeName(name: string): boolean {
  if (!name) return false;
  const cleaned = name.trim().replace(/\.\d+$/, '').toLowerCase();
  return cleaned === 'collider' || cleaned.endsWith('_collider');
}

function hasColliderAncestor(obj: THREE.Object3D, stopAt: THREE.Object3D): boolean {
  let curr: THREE.Object3D | null = obj;
  while (curr && curr !== stopAt) {
    if (isColliderNodeName(curr.name)) return true;
    curr = curr.parent;
  }
  return false;
}

function applyTransform(
  obj: THREE.Object3D,
  options?: { scale?: number | Vec3; offset?: Vec3; rotationDeg?: Vec3 }
): void {
  if (!options) return;
  if (typeof options.scale === 'number') {
    obj.scale.setScalar(options.scale);
  } else if (options.scale) {
    obj.scale.set(options.scale.x, options.scale.y, options.scale.z);
  }
  if (options.offset) {
    obj.position.set(options.offset.x, options.offset.y, options.offset.z);
  }
  if (options.rotationDeg) {
    obj.rotation.set(
      options.rotationDeg.x * DEG2RAD,
      options.rotationDeg.y * DEG2RAD,
      options.rotationDeg.z * DEG2RAD
    );
  }
}

function bakeMeshesToTrimesh(
  entries: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]
): ExtractedTrimesh | null {
  let totalVertices = 0;
  let totalIndices = 0;

  for (const { mesh } of entries) {
    const pos = mesh.geometry.getAttribute('position');
    if (!pos || pos.count < 3) continue;
    totalVertices += pos.count;
    const idx = mesh.geometry.getIndex();
    totalIndices += idx ? idx.count : pos.count;
  }

  if (totalVertices < 3 || totalIndices < 3) return null;

  const vertices = new Float32Array(totalVertices * 3);
  const indices = new Uint32Array(totalIndices);
  const tmpVec = new THREE.Vector3();

  let vOffset = 0;
  let iOffset = 0;

  for (const { mesh, matrix } of entries) {
    const pos = mesh.geometry.getAttribute('position');
    if (!pos || pos.count < 3) continue;

    for (let i = 0; i < pos.count; i++) {
      tmpVec.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(matrix);
      const dst = (vOffset + i) * 3;
      vertices[dst] = tmpVec.x;
      vertices[dst + 1] = tmpVec.y;
      vertices[dst + 2] = tmpVec.z;
    }

    const flipWinding = matrix.determinant() < 0;
    const idx = mesh.geometry.getIndex();
    if (idx) {
      for (let i = 0; i + 2 < idx.count; i += 3) {
        const a = vOffset + idx.getX(i);
        const b = vOffset + idx.getX(i + 1);
        const c = vOffset + idx.getX(i + 2);
        indices[iOffset++] = a;
        indices[iOffset++] = flipWinding ? c : b;
        indices[iOffset++] = flipWinding ? b : c;
      }
    } else {
      for (let i = 0; i + 2 < pos.count; i += 3) {
        const a = vOffset + i;
        const b = vOffset + i + 1;
        const c = vOffset + i + 2;
        indices[iOffset++] = a;
        indices[iOffset++] = flipWinding ? c : b;
        indices[iOffset++] = flipWinding ? b : c;
      }
    }

    vOffset += pos.count;
  }

  if (iOffset < 3) return null;
  return {
    vertices,
    indices: iOffset === indices.length ? indices : indices.subarray(0, iOffset),
  };
}

/**
 * Clones a loaded GLTF scene, hides any `*_collider` meshes (including Blender `.001`
 * suffixes and meshes parented under `*_collider` groups), clones materials for safe
 * instance disposal, and bakes a merged trimesh collider according to `colliderMode`.
 */
export function extractWorldGltfScene(
  template: THREE.Object3D,
  options?: {
    colliderMode?: WorldColliderMode;
    scale?: number | Vec3;
    offset?: Vec3;
    rotationDeg?: Vec3;
  }
): ExtractedWorldScene {
  const mode: WorldColliderMode = options?.colliderMode ?? 'named_collider';
  const modelClone = template.clone(true);
  applyTransform(modelClone, options);

  const wrapper = new THREE.Group();
  wrapper.name = 'GltfWorldWrapper';
  wrapper.add(modelClone);
  wrapper.updateMatrixWorld(true);

  const wrapperInv = new THREE.Matrix4().copy(wrapper.matrixWorld).invert();
  const colliderMeshes: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] = [];
  const visualMeshes: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] = [];
  const colliderMeshNames: string[] = [];
  const clonedMaterials = new Map<THREE.Material, THREE.Material>();

  const cloneMat = (mat: THREE.Material): THREE.Material => {
    const existing = clonedMaterials.get(mat);
    if (existing) return existing;
    const copy = mat.clone();
    clonedMaterials.set(mat, copy);
    return copy;
  };

  wrapper.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const relMatrix = new THREE.Matrix4().multiplyMatrices(wrapperInv, obj.matrixWorld);

    if (hasColliderAncestor(obj, wrapper)) {
      obj.visible = false;
      obj.castShadow = false;
      obj.receiveShadow = false;
      colliderMeshes.push({ mesh: obj, matrix: relMatrix });
      colliderMeshNames.push(obj.name || 'unnamed_collider');
      return;
    }

    obj.castShadow = true;
    obj.receiveShadow = true;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(cloneMat);
    } else if (obj.material) {
      obj.material = cloneMat(obj.material);
    }
    visualMeshes.push({ mesh: obj, matrix: relMatrix });
  });

  let collider: ExtractedTrimesh | null = null;
  if (mode === 'named_collider') {
    collider = colliderMeshes.length > 0 ? bakeMeshesToTrimesh(colliderMeshes) : null;
  } else if (mode === 'visual_mesh') {
    if (colliderMeshes.length > 0) {
      collider = bakeMeshesToTrimesh(colliderMeshes);
    } else if (visualMeshes.length > 0) {
      collider = bakeMeshesToTrimesh(visualMeshes);
    }
  }

  return {
    visualGroup: wrapper,
    collider,
    colliderMeshNames,
    visualMeshCount: visualMeshes.length,
  };
}

export function parseGltfWorldArrayBuffer(
  buffer: ArrayBuffer,
  resourcePath = ''
): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    loader.parse(
      buffer,
      resourcePath,
      (gltf) => resolve(gltf.scene),
      (err) => reject(err)
    );
  });
}

function fetchWorldGltfTemplate(url: string): Promise<THREE.Group> {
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

export async function loadGltfIslandModel(
  visual: GltfIslandVisual
): Promise<ExtractedWorldScene> {
  if (!visual.modelUrl) {
    throw new Error('GLTF island visual requires a non-empty modelUrl.');
  }
  const template = await fetchWorldGltfTemplate(visual.modelUrl);
  return extractWorldGltfScene(template, {
    colliderMode: visual.colliderMode ?? 'named_collider',
    scale: visual.scale,
    offset: visual.offset,
    rotationDeg: visual.rotationDeg,
  });
}

function transformTrimeshForPlacement(
  base: ExtractedTrimesh,
  rotationDeg: Vec3,
  scale: Vec3
): ExtractedTrimesh {
  const euler = new THREE.Euler(
    rotationDeg.x * DEG2RAD,
    rotationDeg.y * DEG2RAD,
    rotationDeg.z * DEG2RAD
  );
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const scaleVec = new THREE.Vector3(scale.x, scale.y, scale.z);
  const mat = new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), quat, scaleVec);

  const vertices = new Float32Array(base.vertices.length);
  const v = new THREE.Vector3();
  for (let i = 0; i < base.vertices.length; i += 3) {
    v.set(base.vertices[i], base.vertices[i + 1], base.vertices[i + 2]).applyMatrix4(mat);
    vertices[i] = v.x;
    vertices[i + 1] = v.y;
    vertices[i + 2] = v.z;
  }

  const flipWinding = scale.x * scale.y * scale.z < 0;
  let indices: Uint32Array;
  if (!flipWinding) {
    indices = base.indices.slice();
  } else {
    indices = new Uint32Array(base.indices.length);
    for (let i = 0; i + 2 < base.indices.length; i += 3) {
      indices[i] = base.indices[i];
      indices[i + 1] = base.indices[i + 2];
      indices[i + 2] = base.indices[i + 1];
    }
  }
  return { vertices, indices };
}

function resolvePlacementModelUrl(placement: WorldPropPlacement): string | null {
  if (placement.modelUrl) return placement.modelUrl;
  const asset = getWorldPropAssetById(placement.assetId);
  return asset?.modelUrl ?? null;
}

/**
 * Pure synchronous builder that batches placements sharing the same modelUrl into
 * `THREE.InstancedMesh` draw calls and produces per-placement Rapier collider payloads.
 */
export function buildInstancedPropGroupFromTemplates(
  placements: WorldPropPlacement[],
  templatesByUrl: ReadonlyMap<string, THREE.Object3D>
): BuiltWorldProps {
  const root = new THREE.Group();
  root.name = 'WorldPropsInstancedGroup';
  const colliders: IslandColliderData[] = [];
  const rotatingBeams: THREE.Group[] = [];
  const disposableMaterials = new Set<THREE.Material>();
  const disposableGeometries = new Set<THREE.BufferGeometry>();

  const grouped = new Map<string, WorldPropPlacement[]>();
  for (const placement of placements) {
    const url = resolvePlacementModelUrl(placement);
    if (!url || !templatesByUrl.has(url)) continue;
    const list = grouped.get(url);
    if (list) list.push(placement);
    else grouped.set(url, [placement]);
  }

  const placementMatrix = new THREE.Matrix4();
  const instanceMatrix = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpScale = new THREE.Vector3();

  for (const [url, groupPlacements] of grouped.entries()) {
    const template = templatesByUrl.get(url)!;
    const firstAsset = getWorldPropAssetById(groupPlacements[0].assetId);
    const defaultColliderMode: WorldColliderMode = firstAsset?.colliderMode ?? 'named_collider';

    // Clone once to gather visual submeshes and extract template-space colliders cleanly
    const extracted = extractWorldGltfScene(template, { colliderMode: defaultColliderMode });
    extracted.visualGroup.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(extracted.visualGroup.matrixWorld).invert();

    const submeshes: {
      geometry: THREE.BufferGeometry;
      material: THREE.Material | THREE.Material[];
      localMatrix: THREE.Matrix4;
      name: string;
    }[] = [];

    extracted.visualGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      const localMatrix = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld);
      const geomClone = obj.geometry.clone();
      disposableGeometries.add(geomClone);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) disposableMaterials.add(m);
      } else if (obj.material) {
        disposableMaterials.add(obj.material);
      }
      submeshes.push({
        geometry: geomClone,
        material: obj.material,
        localMatrix,
        name: obj.name || 'submesh',
      });
    });

    const placementIds = groupPlacements.map((p) => p.id);
    for (const sub of submeshes) {
      const inst = new THREE.InstancedMesh(sub.geometry, sub.material, groupPlacements.length);
      inst.name = `InstancedProp_${sub.name}`;
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.userData.propPlacementIds = placementIds;
      inst.userData.modelUrl = url;

      for (let i = 0; i < groupPlacements.length; i++) {
        const p = groupPlacements[i];
        tmpPos.set(p.position.x, p.position.y, p.position.z);
        tmpEuler.set(p.rotationDeg.x * DEG2RAD, p.rotationDeg.y * DEG2RAD, p.rotationDeg.z * DEG2RAD);
        tmpQuat.setFromEuler(tmpEuler);
        tmpScale.set(p.scale.x, p.scale.y, p.scale.z);
        placementMatrix.compose(tmpPos, tmpQuat, tmpScale);
        instanceMatrix.multiplyMatrices(placementMatrix, sub.localMatrix);
        inst.setMatrixAt(i, instanceMatrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      root.add(inst);
    }

    // Cache visual_mesh fallback lazily if any placement overrides colliderMode
    let cachedVisualMeshCollider: ExtractedTrimesh | null | undefined;
    for (const p of groupPlacements) {
      const asset = getWorldPropAssetById(p.assetId);
      const isCollidable = p.collidable ?? asset?.collidable ?? false;
      const mode: WorldColliderMode = p.colliderMode ?? asset?.colliderMode ?? 'named_collider';
      if (!isCollidable || mode === 'none') continue;

      let baseTrimesh: ExtractedTrimesh | null = null;
      if (mode === defaultColliderMode) {
        baseTrimesh = extracted.collider;
      } else if (mode === 'visual_mesh') {
        if (cachedVisualMeshCollider === undefined) {
          cachedVisualMeshCollider = extractWorldGltfScene(template, {
            colliderMode: 'visual_mesh',
          }).collider;
        }
        baseTrimesh = cachedVisualMeshCollider;
      } else {
        baseTrimesh = extracted.collider;
      }

      if (!baseTrimesh) continue;
      const baked = transformTrimeshForPlacement(baseTrimesh, p.rotationDeg, p.scale);
      colliders.push({
        id: `prop:${p.id}`,
        position: { ...p.position },
        vertices: baked.vertices,
        indices: baked.indices,
      });
    }

    // Attach rotating beacon beams for lighthouse placements
    for (const p of groupPlacements) {
      if (p.assetId !== 'lighthouse') continue;
      const beamWrapper = new THREE.Group();
      beamWrapper.position.set(p.position.x, p.position.y, p.position.z);
      beamWrapper.rotation.set(
        p.rotationDeg.x * DEG2RAD,
        p.rotationDeg.y * DEG2RAD,
        p.rotationDeg.z * DEG2RAD
      );
      beamWrapper.scale.set(p.scale.x, p.scale.y, p.scale.z);
      const beam = createLighthouseBeamGroup();
      beam.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          disposableGeometries.add(obj.geometry);
          if (Array.isArray(obj.material)) obj.material.forEach((m) => disposableMaterials.add(m));
          else if (obj.material) disposableMaterials.add(obj.material);
        }
      });
      beamWrapper.add(beam);
      root.add(beamWrapper);
      rotatingBeams.push(beam);
    }
  }

  return {
    group: root,
    colliders,
    update: (dt: number) => {
      for (const beam of rotatingBeams) {
        beam.rotation.y += dt * 0.9;
      }
    },
    dispose: () => {
      for (const g of disposableGeometries) g.dispose();
      for (const m of disposableMaterials) m.dispose();
    },
  };
}

/**
 * Fetches all unique prop `.glb` templates referenced by `placements` in parallel
 * (tolerating individual missing assets) and returns a batched `BuiltWorldProps`.
 */
export async function loadWorldPropsBatched(
  placements: WorldPropPlacement[],
  options?: { isDisposed?: () => boolean }
): Promise<BuiltWorldProps | null> {
  if (placements.length === 0) return null;

  const uniqueUrls = new Set<string>();
  for (const p of placements) {
    const url = resolvePlacementModelUrl(p);
    if (url) uniqueUrls.add(url);
  }
  if (uniqueUrls.size === 0) return null;

  const urlList = Array.from(uniqueUrls);
  const results = await Promise.allSettled(urlList.map((u) => fetchWorldGltfTemplate(u)));
  if (options?.isDisposed?.()) return null;

  const templatesByUrl = new Map<string, THREE.Object3D>();
  for (let i = 0; i < urlList.length; i++) {
    const res = results[i];
    if (res.status === 'fulfilled') {
      templatesByUrl.set(urlList[i], res.value);
    } else {
      console.warn(`[GltfWorldLoader] Failed to load prop model "${urlList[i]}":`, res.reason);
    }
  }

  if (templatesByUrl.size === 0) return null;
  return buildInstancedPropGroupFromTemplates(placements, templatesByUrl);
}

export function clearGltfWorldCache(): void {
  modelCache.clear();
}
