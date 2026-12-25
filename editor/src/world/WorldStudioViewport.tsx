import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  BUILTIN_AIRCRAFT_DESIGNS,
  cloneWorldMap,
  computeSunDirection,
  getWorldPropAssetById,
  type IslandDefinition,
  type ToneMappingMode,
  type Vec3,
  type VisualTheme,
  type WorldMapDefinition,
  type WorldPropPlacement,
} from '@sky/shared';
import { SkyAndClouds } from '@client-world/SkyAndClouds';
import { Ocean } from '@client-world/Ocean';
import { buildIsland, sampleIslandHeight, type BuiltIsland } from '@client-world/IslandBuilder';
import {
  createLighthouseBeamGroup,
  extractWorldGltfScene,
  parseGltfWorldArrayBuffer,
} from '@client-world/GltfWorldLoader';
import { ProceduralAircraftPreview } from '../scene/ProceduralAircraftPreview';
import {
  sampleProceduralWorldGroundY,
  translateIslandInMap,
  type GizmoMode,
  type WorldSelection,
} from './worldStudioState';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export interface GltfInspectionInfo {
  fileName: string;
  modelUrl: string;
  colliderMeshNames: string[];
  visualMeshCount: number;
  triangleCount: number;
}

export interface WorldStudioViewportHandle {
  focusSelection: (overrideSelection?: WorldSelection) => void;
  getCameraGroundTarget: () => Vec3;
  snapSelectedToTerrain: () => void;
  registerDroppedGltf: (file: File) => Promise<void>;
}

interface WorldStudioViewportProps {
  map: WorldMapDefinition;
  theme: VisualTheme;
  selection: WorldSelection;
  gizmoMode: GizmoMode;
  freeFlyMode: boolean;
  moveAttachedChildren: boolean;
  showScaleGhost: boolean;
  onSelect: (sel: WorldSelection) => void;
  onGizmoModeChange: (mode: GizmoMode) => void;
  onToggleFreeFly: () => void;
  onLiveMapChange: (next: WorldMapDefinition) => void;
  onCommitGesture: (gestureStartMap: WorldMapDefinition, finalMap: WorldMapDefinition) => void;
  onPushMapChange: (next: WorldMapDefinition) => void;
  onDeleteSelection: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onGltfLoaded: (info: GltfInspectionInfo) => void;
  onStatus: (msg: string) => void;
}

function toThreeToneMapping(mode: ToneMappingMode): THREE.ToneMapping {
  switch (mode) {
    case 'Reinhard':
      return THREE.ReinhardToneMapping;
    case 'Neutral':
      return THREE.NeutralToneMapping;
    case 'Linear':
      return THREE.LinearToneMapping;
    case 'ACESFilmic':
    default:
      return THREE.ACESFilmicToneMapping;
  }
}

function isTextEntryElement(el: EventTarget | Element | null): boolean {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) {
    const t = el.type.toLowerCase();
    return t !== 'range' && t !== 'color' && t !== 'checkbox' && t !== 'button';
  }
  return false;
}

function countTriangles(obj: THREE.Object3D): number {
  let tris = 0;
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh && child.visible) {
      const idx = child.geometry.getIndex();
      const pos = child.geometry.getAttribute('position');
      if (idx) tris += Math.floor(idx.count / 3);
      else if (pos) tris += Math.floor(pos.count / 3);
    }
  });
  return tris;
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

function resolvePropUrl(p: WorldPropPlacement): string {
  if (p.modelUrl) return p.modelUrl;
  const asset = getWorldPropAssetById(p.assetId);
  return asset?.modelUrl ?? `/world/models/${p.assetId}.glb`;
}

function islandGeomSignature(def: IslandDefinition, localVersion: number): string {
  const rw = def.runway;
  const rwLocal = rw
    ? {
        dx: Math.round((rw.center.x - def.position.x) * 100) / 100,
        dz: Math.round((rw.center.z - def.position.z) * 100) / 100,
        elevation: rw.elevation,
        length: rw.length,
        width: rw.width,
        headingRad: rw.headingRad,
        surface: rw.surface,
      }
    : null;
  const clearLocal = (def.treeClearZones ?? []).map((z) => ({
    id: z.id,
    dx: round2(z.center.x - def.position.x),
    dz: round2(z.center.z - def.position.z),
    r: round2(z.radius),
  }));
  return JSON.stringify({
    biome: def.biome,
    radius: def.radius,
    peakHeight: def.peakHeight,
    seed: def.seed,
    proceduralDetails: def.proceduralDetails !== false,
    treeDensity: round2(def.treeDensity ?? 1),
    clearLocal,
    visual: def.visual ?? { type: 'procedural' },
    rwLocal,
    localVersion,
  });
}

function createMissingProxyMesh(label: string): THREE.Group {
  const g = new THREE.Group();
  g.name = `MissingProxy_${label}`;
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(6, 6, 6),
    new THREE.MeshStandardMaterial({
      color: '#a855f7',
      transparent: true,
      opacity: 0.72,
      roughness: 0.5,
    })
  );
  box.position.y = 3;
  box.castShadow = true;
  g.add(box);
  const wire = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(6.1, 6.1, 6.1)),
    new THREE.LineBasicMaterial({ color: '#f0abfc' })
  );
  wire.position.y = 3;
  g.add(wire);
  return g;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function tagSelectableRecursive(root: THREE.Object3D, sel: WorldSelection): void {
  root.traverse((obj) => {
    if (obj.userData.isRunway && sel?.kind === 'island') return;
    if (obj.parent && obj.parent.userData.selectable?.kind === 'runway') return;
    obj.userData.selectable = sel;
  });
}

function findRunwayGroup(lod: THREE.Object3D): THREE.Group | null {
  let found: THREE.Group | null = null;
  lod.traverse((obj) => {
    if (!found && obj instanceof THREE.Group && obj.userData.isRunway) {
      found = obj;
    }
  });
  return found;
}

export const WorldStudioViewport = forwardRef<WorldStudioViewportHandle, WorldStudioViewportProps>(
  function WorldStudioViewport(
    {
      map,
      theme,
      selection,
      gizmoMode,
      freeFlyMode,
      moveAttachedChildren,
      showScaleGhost,
      onSelect,
      onGizmoModeChange,
      onToggleFreeFly,
      onLiveMapChange,
      onCommitGesture,
      onPushMapChange,
      onDeleteSelection,
      onUndo,
      onRedo,
      onGltfLoaded,
      onStatus,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [dragOver, setDragOver] = useState(false);

    // Live refs accessed inside imperative Three.js loop & event listeners
    const mapRef = useRef(map);
    mapRef.current = map;
    const themeRef = useRef(theme);
    themeRef.current = theme;
    const selectionRef = useRef(selection);
    selectionRef.current = selection;
    const gizmoModeRef = useRef(gizmoMode);
    gizmoModeRef.current = gizmoMode;
    const freeFlyRef = useRef(freeFlyMode);
    freeFlyRef.current = freeFlyMode;
    const moveChildrenRef = useRef(moveAttachedChildren);
    moveChildrenRef.current = moveAttachedChildren;
    const showGhostRef = useRef(showScaleGhost);
    showGhostRef.current = showScaleGhost;

    const callbacksRef = useRef({
      onSelect,
      onGizmoModeChange,
      onToggleFreeFly,
      onLiveMapChange,
      onCommitGesture,
      onPushMapChange,
      onDeleteSelection,
      onUndo,
      onRedo,
      onGltfLoaded,
      onStatus,
    });
    callbacksRef.current = {
      onSelect,
      onGizmoModeChange,
      onToggleFreeFly,
      onLiveMapChange,
      onCommitGesture,
      onPushMapChange,
      onDeleteSelection,
      onUndo,
      onRedo,
      onGltfLoaded,
      onStatus,
    };

    const sceneApiRef = useRef<{
      applyTheme: (t: VisualTheme) => void;
      syncMap: (m: WorldMapDefinition) => void;
      syncSelection: () => void;
      syncGizmoMode: (mode: GizmoMode) => void;
      focusSelection: (override?: WorldSelection) => void;
      getCameraGroundTarget: () => Vec3;
      snapSelectedToTerrain: () => void;
      registerDroppedGltf: (file: File) => Promise<void>;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      focusSelection: (override) => sceneApiRef.current?.focusSelection(override),
      getCameraGroundTarget: () =>
        sceneApiRef.current?.getCameraGroundTarget() ?? { x: 0, y: 12, z: 0 },
      snapSelectedToTerrain: () => sceneApiRef.current?.snapSelectedToTerrain(),
      registerDroppedGltf: (file) =>
        sceneApiRef.current?.registerDroppedGltf(file) ?? Promise.resolve(),
    }));

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let disposed = false;
      const width = container.clientWidth || 960;
      const height = container.clientHeight || 640;

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.toneMapping = toThreeToneMapping(themeRef.current.renderer.toneMapping);
      renderer.toneMappingExposure = themeRef.current.renderer.exposure;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const sunDir = new THREE.Vector3();
      const initialSun = computeSunDirection(themeRef.current.lighting);
      sunDir.set(initialSun.x, initialSun.y, initialSun.z).normalize();
      const initialFogColor = new THREE.Color(themeRef.current.fog.color);
      scene.background = initialFogColor.clone();
      scene.fog = new THREE.FogExp2(initialFogColor.getHex(), themeRef.current.fog.density);

      const hemiLight = new THREE.HemisphereLight(
        themeRef.current.lighting.hemiSkyColor,
        themeRef.current.lighting.hemiGroundColor,
        themeRef.current.lighting.hemiIntensity
      );
      scene.add(hemiLight);

      const sunLight = new THREE.DirectionalLight(
        themeRef.current.lighting.sunColor,
        themeRef.current.lighting.sunIntensity
      );
      sunLight.position.copy(sunDir).multiplyScalar(420);
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(2048, 2048);
      sunLight.shadow.camera.near = 20;
      sunLight.shadow.camera.far = 1600;
      const shadowSpan = 420;
      sunLight.shadow.camera.left = -shadowSpan;
      sunLight.shadow.camera.right = shadowSpan;
      sunLight.shadow.camera.top = shadowSpan;
      sunLight.shadow.camera.bottom = -shadowSpan;
      sunLight.shadow.bias = -0.0005;
      scene.add(sunLight);
      scene.add(sunLight.target);

      const camera = new THREE.PerspectiveCamera(58, width / height, 0.5, 18000);
      camera.position.set(260, 220, 420);

      const orbit = new OrbitControls(camera, renderer.domElement);
      orbit.enableDamping = true;
      orbit.dampingFactor = 0.08;
      orbit.maxDistance = 9000;
      orbit.minDistance = 4;
      orbit.target.set(0, 12, 0);
      orbit.update();

      const skyAndClouds = new SkyAndClouds(sunDir, themeRef.current);
      scene.add(skyAndClouds.skyMesh);
      scene.add(skyAndClouds.cloudGroup);

      const ocean = new Ocean(sunDir, initialFogColor, themeRef.current.fog.density, themeRef.current);
      scene.add(ocean.mesh);

      const islandsRoot = new THREE.Group();
      islandsRoot.name = 'StudioIslandsRoot';
      scene.add(islandsRoot);

      const propsRoot = new THREE.Group();
      propsRoot.name = 'StudioPropsRoot';
      scene.add(propsRoot);

      const clearZonesRoot = new THREE.Group();
      clearZonesRoot.name = 'StudioTreeClearZonesRoot';
      scene.add(clearZonesRoot);

      // Selection ring + subtle arrow for selected islands/runways/props
      const ringGeom = new THREE.RingGeometry(0.94, 1.0, 48);
      ringGeom.rotateX(-Math.PI / 2);
      const selectionRing = new THREE.Mesh(
        ringGeom,
        new THREE.MeshBasicMaterial({
          color: '#38bdf8',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        })
      );
      selectionRing.visible = false;
      scene.add(selectionRing);

      // Scale Reference Ghost (translucent Horizon Bush 11m wingspan aircraft)
      const ghostPreview = new ProceduralAircraftPreview(BUILTIN_AIRCRAFT_DESIGNS[0]);
      ghostPreview.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mat = new THREE.MeshBasicMaterial({
            color: '#22d3ee',
            transparent: true,
            opacity: 0.36,
            wireframe: false,
            depthWrite: false,
          });
          obj.material = mat;
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      ghostPreview.root.visible = false;
      scene.add(ghostPreview.root);

      // Gizmo anchor & Three.js r170 TransformControls
      const gizmoAnchor = new THREE.Object3D();
      scene.add(gizmoAnchor);

      const tc = new TransformControls(camera, renderer.domElement);
      tc.setMode(gizmoModeRef.current);
      tc.setSize(0.85);
      const tcHelper = tc.getHelper();
      scene.add(tcHelper);

      const islandEntries = new Map<string, { geomSig: string; built: BuiltIsland }>();
      const propEntries = new Map<
        string,
        { modelUrl: string; assetId: string; group: THREE.Group; loading: boolean; beam?: THREE.Group }
      >();
      const localTemplates = new Map<string, THREE.Group>();
      const remoteTemplateCache = new Map<string, Promise<THREE.Group>>();
      const gltfLoader = new GLTFLoader();
      let localTemplateVersion = 0;

      let isDraggingGizmo = false;
      let gestureStartMap: WorldMapDefinition | null = null;
      let gestureBaseline: {
        islandRadius?: number;
        islandPeak?: number;
        islandScale?: Vec3;
        rwWidth?: number;
        rwLength?: number;
        zoneRadius?: number;
      } = {};

      const fetchTemplate = (url: string): Promise<THREE.Group> => {
        const local = localTemplates.get(url);
        if (local) return Promise.resolve(local);
        let promise = remoteTemplateCache.get(url);
        if (!promise) {
          promise = gltfLoader.loadAsync(url).then((gltf) => gltf.scene);
          promise.catch(() => {
            remoteTemplateCache.delete(url);
          });
          remoteTemplateCache.set(url, promise);
        }
        return promise;
      };

      const rebuildClearZoneOverlays = () => {
        while (clearZonesRoot.children.length > 0) {
          const child = clearZonesRoot.children[0];
          clearZonesRoot.remove(child);
          disposeObjectTree(child);
        }

        const sel = selectionRef.current;
        for (const isl of mapRef.current.islands) {
          if (!isl.treeClearZones || isl.treeClearZones.length === 0) continue;
          for (const zone of isl.treeClearZones) {
            const isSelected =
              sel?.kind === 'clearZone' &&
              sel.islandId === isl.id &&
              sel.zoneId === zone.id;
            const colorHex = isSelected ? '#fbbf24' : '#f97316';
            const segments = 48;
            const pts: THREE.Vector3[] = [];
            for (let i = 0; i <= segments; i++) {
              const a = (i / segments) * Math.PI * 2;
              const wx = zone.center.x + Math.cos(a) * zone.radius;
              const wz = zone.center.z + Math.sin(a) * zone.radius;
              const gy =
                isl.visual?.type === 'gltf'
                  ? zone.center.y
                  : sampleIslandHeight(isl, wx - isl.position.x, wz - isl.position.z) +
                    isl.position.y;
              pts.push(new THREE.Vector3(wx, Math.max(0.8, gy + 1.1), wz));
            }
            const lineGeom = new THREE.BufferGeometry().setFromPoints(pts);
            const lineMat = new THREE.LineBasicMaterial({
              color: colorHex,
              transparent: true,
              opacity: isSelected ? 0.95 : 0.65,
            });
            const ring = new THREE.Line(lineGeom, lineMat);
            ring.userData.selectable = {
              kind: 'clearZone',
              islandId: isl.id,
              zoneId: zone.id,
            };
            clearZonesRoot.add(ring);

            const centerY =
              isl.visual?.type === 'gltf'
                ? zone.center.y
                : sampleIslandHeight(
                    isl,
                    zone.center.x - isl.position.x,
                    zone.center.z - isl.position.z
                  ) + isl.position.y;
            const handle = new THREE.Mesh(
              new THREE.CylinderGeometry(3.2, 3.2, 0.8, 12),
              new THREE.MeshBasicMaterial({
                color: colorHex,
                transparent: true,
                opacity: isSelected ? 0.72 : 0.35,
              })
            );
            handle.position.set(zone.center.x, Math.max(1.0, centerY + 1.0), zone.center.z);
            handle.userData.selectable = {
              kind: 'clearZone',
              islandId: isl.id,
              zoneId: zone.id,
            };
            clearZonesRoot.add(handle);
          }
        }
      };

      const syncSelectionVisuals = () => {
        rebuildClearZoneOverlays();
        const sel = selectionRef.current;
        const currMap = mapRef.current;
        if (!sel) {
          tc.detach();
          selectionRing.visible = false;
          ghostPreview.root.visible = false;
          return;
        }

        if (sel.kind === 'clearZone') {
          const isl = currMap.islands.find((i) => i.id === sel.islandId);
          const zone = isl?.treeClearZones?.find((z) => z.id === sel.zoneId);
          if (!isl || !zone) {
            tc.detach();
            selectionRing.visible = false;
            ghostPreview.root.visible = false;
            return;
          }
          const cy =
            isl.visual?.type === 'gltf'
              ? zone.center.y
              : sampleIslandHeight(
                  isl,
                  zone.center.x - isl.position.x,
                  zone.center.z - isl.position.z
                ) + isl.position.y;
          if (!isDraggingGizmo) {
            gizmoAnchor.position.set(zone.center.x, Math.max(1.0, cy + 1.2), zone.center.z);
            gizmoAnchor.rotation.set(0, 0, 0);
            gizmoAnchor.scale.set(1, 1, 1);
          }
          tc.attach(gizmoAnchor);
          selectionRing.visible = false;
          ghostPreview.root.visible = false;
          return;
        }

        if (sel.kind === 'island') {
          const island = currMap.islands.find((i) => i.id === sel.islandId);
          if (!island) {
            tc.detach();
            selectionRing.visible = false;
            ghostPreview.root.visible = false;
            return;
          }
          if (!isDraggingGizmo) {
            gizmoAnchor.position.set(island.position.x, island.position.y, island.position.z);
            if (island.visual?.type === 'gltf') {
              const rot = island.visual.rotationDeg ?? { x: 0, y: 0, z: 0 };
              gizmoAnchor.rotation.set(rot.x * DEG2RAD, rot.y * DEG2RAD, rot.z * DEG2RAD);
              if (typeof island.visual.scale === 'number') {
                gizmoAnchor.scale.setScalar(island.visual.scale);
              } else if (island.visual.scale) {
                gizmoAnchor.scale.set(
                  island.visual.scale.x,
                  island.visual.scale.y,
                  island.visual.scale.z
                );
              } else {
                gizmoAnchor.scale.set(1, 1, 1);
              }
            } else {
              gizmoAnchor.rotation.set(0, island.runway ? -island.runway.headingRad : 0, 0);
              gizmoAnchor.scale.set(1, 1, 1);
            }
          }
          tc.attach(gizmoAnchor);

          selectionRing.visible = true;
          selectionRing.position.set(island.position.x, island.position.y + 1.2, island.position.z);
          selectionRing.scale.setScalar(Math.max(20, island.radius * 1.05));

          if (showGhostRef.current) {
            ghostPreview.root.visible = true;
            if (island.runway) {
              const rw = island.runway;
              const off = rw.length * 0.4;
              const gx = rw.center.x - Math.sin(rw.headingRad) * off;
              const gz = rw.center.z + Math.cos(rw.headingRad) * off;
              ghostPreview.root.position.set(gx, rw.elevation + 1.5, gz);
              ghostPreview.root.rotation.set(0, -rw.headingRad, 0);
            } else {
              const gy =
                island.visual?.type === 'gltf'
                  ? island.position.y + 4
                  : sampleIslandHeight(island, 0, 0) + island.position.y + 2;
              ghostPreview.root.position.set(island.position.x, gy, island.position.z);
              ghostPreview.root.rotation.set(0, 0, 0);
            }
          } else {
            ghostPreview.root.visible = false;
          }
          return;
        }

        if (sel.kind === 'runway') {
          const island = currMap.islands.find((i) => i.id === sel.islandId);
          const rw = island?.runway;
          if (!island || !rw) {
            tc.detach();
            selectionRing.visible = false;
            ghostPreview.root.visible = false;
            return;
          }
          if (!isDraggingGizmo) {
            gizmoAnchor.position.set(rw.center.x, rw.elevation, rw.center.z);
            gizmoAnchor.rotation.set(0, -rw.headingRad, 0);
            gizmoAnchor.scale.set(1, 1, 1);
          }
          tc.attach(gizmoAnchor);

          selectionRing.visible = true;
          selectionRing.position.set(rw.center.x, rw.elevation + 0.8, rw.center.z);
          selectionRing.scale.setScalar(Math.max(rw.width, rw.length * 0.55));

          if (showGhostRef.current) {
            ghostPreview.root.visible = true;
            const off = rw.length * 0.4;
            ghostPreview.root.position.set(
              rw.center.x - Math.sin(rw.headingRad) * off,
              rw.elevation + 1.5,
              rw.center.z + Math.cos(rw.headingRad) * off
            );
            ghostPreview.root.rotation.set(0, -rw.headingRad, 0);
          } else {
            ghostPreview.root.visible = false;
          }
          return;
        }

        if (sel.kind === 'prop') {
          const prop = currMap.props.find((p) => p.id === sel.propId);
          if (!prop) {
            tc.detach();
            selectionRing.visible = false;
            ghostPreview.root.visible = false;
            return;
          }
          if (!isDraggingGizmo) {
            gizmoAnchor.position.set(prop.position.x, prop.position.y, prop.position.z);
            gizmoAnchor.rotation.set(
              prop.rotationDeg.x * DEG2RAD,
              prop.rotationDeg.y * DEG2RAD,
              prop.rotationDeg.z * DEG2RAD
            );
            gizmoAnchor.scale.set(prop.scale.x, prop.scale.y, prop.scale.z);
          }
          tc.attach(gizmoAnchor);

          selectionRing.visible = true;
          selectionRing.position.set(prop.position.x, prop.position.y + 0.4, prop.position.z);
          selectionRing.scale.setScalar(Math.max(6, Math.max(prop.scale.x, prop.scale.z) * 8));

          if (showGhostRef.current) {
            ghostPreview.root.visible = true;
            ghostPreview.root.position.set(prop.position.x + 14, prop.position.y + 1.5, prop.position.z);
            ghostPreview.root.rotation.set(0, 0, 0);
          } else {
            ghostPreview.root.visible = false;
          }
        }
      };

      const applyTheme = (t: VisualTheme) => {
        const sun = computeSunDirection(t.lighting);
        sunDir.set(sun.x, sun.y, sun.z).normalize();
        renderer.toneMapping = toThreeToneMapping(t.renderer.toneMapping);
        renderer.toneMappingExposure = t.renderer.exposure;
        if (scene.background instanceof THREE.Color) {
          scene.background.set(t.fog.color);
        }
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.set(t.fog.color);
          scene.fog.density = t.fog.density;
        }
        hemiLight.color.set(t.lighting.hemiSkyColor);
        hemiLight.groundColor.set(t.lighting.hemiGroundColor);
        hemiLight.intensity = t.lighting.hemiIntensity;
        sunLight.color.set(t.lighting.sunColor);
        sunLight.intensity = t.lighting.sunIntensity;
        sunLight.position.copy(sunLight.target.position).addScaledVector(sunDir, 420);

        skyAndClouds.applyTheme(t, sunDir);
        ocean.applyTheme(t, sunDir);
        for (const entry of islandEntries.values()) {
          entry.built.applyTheme(t);
        }
      };

      const syncMap = (nextMap: WorldMapDefinition) => {
        const nextIslandIds = new Set(nextMap.islands.map((i) => i.id));
        for (const [id, entry] of islandEntries.entries()) {
          if (!nextIslandIds.has(id)) {
            islandsRoot.remove(entry.built.lod);
            entry.built.dispose();
            islandEntries.delete(id);
          }
        }

        for (const def of nextMap.islands) {
          const sig = islandGeomSignature(def, localTemplateVersion);
          const existing = islandEntries.get(def.id);
          if (existing && existing.geomSig === sig) {
            existing.built.lod.position.set(def.position.x, def.position.y, def.position.z);
            existing.built.def = def;
            continue;
          }

          if (existing) {
            islandsRoot.remove(existing.built.lod);
            existing.built.dispose();
            islandEntries.delete(def.id);
          }

          // If a GLTF island references a dropped local template, mount it directly without network fetch
          const visual = def.visual;
          if (visual?.type === 'gltf' && localTemplates.has(visual.modelUrl)) {
            const lod = new THREE.LOD();
            lod.position.set(def.position.x, def.position.y, def.position.z);
            const extracted = extractWorldGltfScene(localTemplates.get(visual.modelUrl)!, {
              colliderMode: visual.colliderMode ?? 'named_collider',
              scale: visual.scale,
              offset: visual.offset,
              rotationDeg: visual.rotationDeg,
            });
            lod.addLevel(extracted.visualGroup, 0);
            tagSelectableRecursive(lod, { kind: 'island', islandId: def.id });
            islandsRoot.add(lod);
            const synthetic: BuiltIsland = {
              def,
              lod,
              collider: {
                id: def.id,
                position: { ...def.position },
                vertices: new Float32Array(0),
                indices: new Uint32Array(0),
                runway: def.runway,
              },
              applyTheme: () => {},
              update: () => {},
              dispose: () => disposeObjectTree(lod),
            };
            islandEntries.set(def.id, { geomSig: sig, built: synthetic });
            continue;
          }

          const built = buildIsland(def, themeRef.current, {
            isDisposed: () => disposed || islandEntries.get(def.id)?.built !== built,
          });
          tagSelectableRecursive(built.lod, { kind: 'island', islandId: def.id });
          const rwGroup = findRunwayGroup(built.lod);
          if (rwGroup) {
            rwGroup.traverse((o) => {
              o.userData.selectable = { kind: 'runway', islandId: def.id };
            });
          }
          islandsRoot.add(built.lod);
          islandEntries.set(def.id, { geomSig: sig, built });
        }

        // Sync Props
        const nextPropIds = new Set(nextMap.props.map((p) => p.id));
        for (const [id, entry] of propEntries.entries()) {
          if (!nextPropIds.has(id)) {
            propsRoot.remove(entry.group);
            disposeObjectTree(entry.group);
            propEntries.delete(id);
          }
        }

        for (const p of nextMap.props) {
          const url = resolvePropUrl(p);
          let entry = propEntries.get(p.id);
          if (entry && (entry.modelUrl !== url || entry.assetId !== p.assetId)) {
            propsRoot.remove(entry.group);
            disposeObjectTree(entry.group);
            propEntries.delete(p.id);
            entry = undefined;
          }

          if (!entry) {
            const containerGroup = new THREE.Group();
            containerGroup.name = `Prop_${p.id}`;
            propsRoot.add(containerGroup);
            const newEntry: {
              modelUrl: string;
              assetId: string;
              group: THREE.Group;
              loading: boolean;
              beam?: THREE.Group;
            } = { modelUrl: url, assetId: p.assetId, group: containerGroup, loading: true };
            propEntries.set(p.id, newEntry);

            const mountTemplate = (tpl: THREE.Object3D) => {
              if (disposed || propEntries.get(p.id) !== newEntry) return;
              const extracted = extractWorldGltfScene(tpl, {
                colliderMode: p.colliderMode ?? 'named_collider',
              });
              containerGroup.add(extracted.visualGroup);
              if (p.assetId === 'lighthouse') {
                const beam = createLighthouseBeamGroup();
                containerGroup.add(beam);
                newEntry.beam = beam;
              }
              tagSelectableRecursive(containerGroup, { kind: 'prop', propId: p.id });
              newEntry.loading = false;
            };

            const localTpl = localTemplates.get(url);
            if (localTpl) {
              mountTemplate(localTpl);
            } else {
              fetchTemplate(url)
                .then(mountTemplate)
                .catch(() => {
                  if (disposed || propEntries.get(p.id) !== newEntry) return;
                  const proxy = createMissingProxyMesh(p.assetId);
                  containerGroup.add(proxy);
                  tagSelectableRecursive(containerGroup, { kind: 'prop', propId: p.id });
                  newEntry.loading = false;
                });
            }
            entry = newEntry;
          }

          entry.group.position.set(p.position.x, p.position.y, p.position.z);
          entry.group.rotation.set(
            p.rotationDeg.x * DEG2RAD,
            p.rotationDeg.y * DEG2RAD,
            p.rotationDeg.z * DEG2RAD
          );
          entry.group.scale.set(p.scale.x, p.scale.y, p.scale.z);
          tagSelectableRecursive(entry.group, { kind: 'prop', propId: p.id });
        }

        syncSelectionVisuals();
      };

      // TransformControls gesture lifecycle
      tc.addEventListener('dragging-changed', (event) => {
        isDraggingGizmo = Boolean(event.value);
        orbit.enabled = !isDraggingGizmo;
      });

      tc.addEventListener('mouseDown', () => {
        const currMap = mapRef.current;
        gestureStartMap = cloneWorldMap(currMap);
        gestureBaseline = {};
        const sel = selectionRef.current;
        if (sel?.kind === 'island') {
          const isl = currMap.islands.find((i) => i.id === sel.islandId);
          if (isl) {
            gestureBaseline.islandRadius = isl.radius;
            gestureBaseline.islandPeak = isl.peakHeight;
            if (isl.visual?.type === 'gltf') {
              const s = isl.visual.scale;
              gestureBaseline.islandScale =
                typeof s === 'number'
                  ? { x: s, y: s, z: s }
                  : s
                  ? { ...s }
                  : { x: 1, y: 1, z: 1 };
            }
          }
        } else if (sel?.kind === 'runway') {
          const rw = currMap.islands.find((i) => i.id === sel.islandId)?.runway;
          if (rw) {
            gestureBaseline.rwWidth = rw.width;
            gestureBaseline.rwLength = rw.length;
          }
        } else if (sel?.kind === 'clearZone') {
          const z = currMap.islands
            .find((i) => i.id === sel.islandId)
            ?.treeClearZones?.find((x) => x.id === sel.zoneId);
          if (z) {
            gestureBaseline.zoneRadius = z.radius;
          }
        }
      });

      tc.addEventListener('objectChange', () => {
        if (!isDraggingGizmo) return;
        const sel = selectionRef.current;
        if (!sel) return;
        const currMap = mapRef.current;
        const mode = tc.getMode();

        if (sel.kind === 'island') {
          const isl = currMap.islands.find((i) => i.id === sel.islandId);
          if (!isl) return;
          if (mode === 'translate') {
            const next = translateIslandInMap(
              currMap,
              sel.islandId,
              {
                x: gizmoAnchor.position.x,
                y: gizmoAnchor.position.y,
                z: gizmoAnchor.position.z,
              },
              moveChildrenRef.current
            );
            callbacksRef.current.onLiveMapChange(next);
          } else if (mode === 'rotate') {
            const next = cloneWorldMap(currMap);
            const target = next.islands.find((i) => i.id === sel.islandId);
            if (!target) return;
            if (target.visual?.type === 'gltf') {
              target.visual.rotationDeg = {
                x: round2(gizmoAnchor.rotation.x * RAD2DEG),
                y: round2(gizmoAnchor.rotation.y * RAD2DEG),
                z: round2(gizmoAnchor.rotation.z * RAD2DEG),
              };
            } else if (target.runway) {
              target.runway.headingRad = -gizmoAnchor.rotation.y;
            }
            callbacksRef.current.onLiveMapChange(next);
          } else if (mode === 'scale') {
            const next = cloneWorldMap(currMap);
            const target = next.islands.find((i) => i.id === sel.islandId);
            if (!target) return;
            if (target.visual?.type === 'gltf') {
              const base = gestureBaseline.islandScale ?? { x: 1, y: 1, z: 1 };
              target.visual.scale = {
                x: Math.max(0.05, round2(base.x * Math.max(0.05, gizmoAnchor.scale.x))),
                y: Math.max(0.05, round2(base.y * Math.max(0.05, gizmoAnchor.scale.y))),
                z: Math.max(0.05, round2(base.z * Math.max(0.05, gizmoAnchor.scale.z))),
              };
            } else {
              const xzFactor = Math.max(0.2, (gizmoAnchor.scale.x + gizmoAnchor.scale.z) * 0.5);
              target.radius = Math.max(30, round2((gestureBaseline.islandRadius ?? target.radius) * xzFactor));
              target.peakHeight = Math.max(
                4,
                round2((gestureBaseline.islandPeak ?? target.peakHeight) * Math.max(0.2, gizmoAnchor.scale.y))
              );
            }
            callbacksRef.current.onLiveMapChange(next);
          }
        } else if (sel.kind === 'runway') {
          const next = cloneWorldMap(currMap);
          const target = next.islands.find((i) => i.id === sel.islandId)?.runway;
          if (!target) return;
          if (mode === 'translate') {
            const elev = round2(gizmoAnchor.position.y);
            target.center = {
              x: round2(gizmoAnchor.position.x),
              y: elev,
              z: round2(gizmoAnchor.position.z),
            };
            target.elevation = elev;
          } else if (mode === 'rotate') {
            target.headingRad = -gizmoAnchor.rotation.y;
          } else if (mode === 'scale') {
            target.width = Math.max(
              8,
              Math.min(160, round2((gestureBaseline.rwWidth ?? target.width) * Math.max(0.2, gizmoAnchor.scale.x)))
            );
            target.length = Math.max(
              60,
              Math.min(4000, round2((gestureBaseline.rwLength ?? target.length) * Math.max(0.2, gizmoAnchor.scale.z)))
            );
          }
          callbacksRef.current.onLiveMapChange(next);
        } else if (sel.kind === 'clearZone') {
          const next = cloneWorldMap(currMap);
          const isl = next.islands.find((i) => i.id === sel.islandId);
          const zone = isl?.treeClearZones?.find((z) => z.id === sel.zoneId);
          if (!isl || !zone) return;
          if (mode === 'translate') {
            const groundY =
              isl.visual?.type === 'gltf'
                ? gizmoAnchor.position.y
                : sampleIslandHeight(
                    isl,
                    gizmoAnchor.position.x - isl.position.x,
                    gizmoAnchor.position.z - isl.position.z
                  ) + isl.position.y;
            zone.center = {
              x: round2(gizmoAnchor.position.x),
              y: round2(groundY),
              z: round2(gizmoAnchor.position.z),
            };
          } else if (mode === 'scale') {
            const factor = Math.max(0.1, (gizmoAnchor.scale.x + gizmoAnchor.scale.z) * 0.5);
            zone.radius = Math.max(
              5,
              Math.min(2000, round2((gestureBaseline.zoneRadius ?? zone.radius) * factor))
            );
          }
          callbacksRef.current.onLiveMapChange(next);
        } else if (sel.kind === 'prop') {
          const next = cloneWorldMap(currMap);
          const target = next.props.find((p) => p.id === sel.propId);
          if (!target) return;
          target.position = {
            x: round2(gizmoAnchor.position.x),
            y: round2(gizmoAnchor.position.y),
            z: round2(gizmoAnchor.position.z),
          };
          target.rotationDeg = {
            x: round2(gizmoAnchor.rotation.x * RAD2DEG),
            y: round2(gizmoAnchor.rotation.y * RAD2DEG),
            z: round2(gizmoAnchor.rotation.z * RAD2DEG),
          };
          target.scale = {
            x: Math.max(0.05, round2(gizmoAnchor.scale.x)),
            y: Math.max(0.05, round2(gizmoAnchor.scale.y)),
            z: Math.max(0.05, round2(gizmoAnchor.scale.z)),
          };
          callbacksRef.current.onLiveMapChange(next);
        }
      });

      tc.addEventListener('mouseUp', () => {
        if (gestureStartMap) {
          callbacksRef.current.onCommitGesture(gestureStartMap, mapRef.current);
          gestureStartMap = null;
        }
        syncSelectionVisuals();
      });

      const getCameraGroundTarget = (): Vec3 => {
        const dir = new THREE.Vector3();
        camera.getWorldDirection(dir);
        let wx = orbit.target.x;
        let wz = orbit.target.z;
        if (Math.abs(dir.y) > 0.05 && dir.y < 0) {
          const t = Math.min(800, Math.max(20, -camera.position.y / dir.y));
          wx = camera.position.x + dir.x * t;
          wz = camera.position.z + dir.z * t;
        }
        const hit = sampleProceduralWorldGroundY(
          mapRef.current.islands,
          wx,
          wz,
          sampleIslandHeight
        );
        return { x: round2(wx), y: hit.y, z: round2(wz) };
      };

      const focusSelection = (override?: WorldSelection) => {
        const sel = override !== undefined ? override : selectionRef.current;
        const currMap = mapRef.current;
        if (!sel) return;
        let targetPos = new THREE.Vector3(0, 12, 0);
        let dist = 120;

        if (sel.kind === 'island') {
          const isl = currMap.islands.find((i) => i.id === sel.islandId);
          if (!isl) return;
          targetPos.set(isl.position.x, isl.position.y + Math.min(40, isl.peakHeight * 0.3), isl.position.z);
          dist = Math.max(120, isl.radius * 1.9);
        } else if (sel.kind === 'runway') {
          const rw = currMap.islands.find((i) => i.id === sel.islandId)?.runway;
          if (!rw) return;
          targetPos.set(rw.center.x, rw.elevation + 4, rw.center.z);
          dist = Math.max(100, rw.length * 0.9);
        } else if (sel.kind === 'clearZone') {
          const isl = currMap.islands.find((i) => i.id === sel.islandId);
          const z = isl?.treeClearZones?.find((x) => x.id === sel.zoneId);
          if (!z) return;
          targetPos.set(z.center.x, z.center.y + 4, z.center.z);
          dist = Math.max(60, z.radius * 2.5);
        } else if (sel.kind === 'prop') {
          const p = currMap.props.find((x) => x.id === sel.propId);
          if (!p) return;
          targetPos.set(p.position.x, p.position.y + 4, p.position.z);
          dist = Math.max(28, Math.max(p.scale.x, p.scale.y, p.scale.z) * 28);
        }

        const viewDir = camera.position.clone().sub(orbit.target);
        if (viewDir.lengthSq() < 1) viewDir.set(0.6, 0.5, 0.8);
        viewDir.normalize();
        orbit.target.copy(targetPos);
        camera.position.copy(targetPos).addScaledVector(viewDir, dist);
        orbit.update();
      };

      const raycaster = new THREE.Raycaster();
      const snapPointToTerrain = (wx: number, wz: number): { y: number; islandId?: string } => {
        raycaster.set(new THREE.Vector3(wx, 4000, wz), new THREE.Vector3(0, -1, 0));
        const hits = raycaster.intersectObjects(islandsRoot.children, true);
        for (const h of hits) {
          if (!h.object.visible) continue;
          const sel = h.object.userData.selectable as WorldSelection | undefined;
          if (sel?.kind === 'runway') continue;
          const islandId = sel?.kind === 'island' ? sel.islandId : undefined;
          return { y: round2(h.point.y), islandId };
        }
        return sampleProceduralWorldGroundY(mapRef.current.islands, wx, wz, sampleIslandHeight);
      };

      const snapSelectedToTerrain = () => {
        const sel = selectionRef.current;
        const currMap = mapRef.current;
        if (!sel) return;
        if (sel.kind === 'prop') {
          const next = cloneWorldMap(currMap);
          const p = next.props.find((x) => x.id === sel.propId);
          if (!p) return;
          const ground = snapPointToTerrain(p.position.x, p.position.z);
          p.position.y = ground.y;
          if (ground.islandId) p.islandId = ground.islandId;
          callbacksRef.current.onPushMapChange(next);
          callbacksRef.current.onStatus(`Snapped ${p.id} to Y=${ground.y}m`);
        } else if (sel.kind === 'runway') {
          const next = cloneWorldMap(currMap);
          const isl = next.islands.find((x) => x.id === sel.islandId);
          if (!isl?.runway) return;
          const ground = sampleProceduralWorldGroundY(
            next.islands,
            isl.runway.center.x,
            isl.runway.center.z,
            sampleIslandHeight
          );
          const elev = round2(Math.max(1.5, ground.y));
          isl.runway.elevation = elev;
          isl.runway.center.y = elev;
          callbacksRef.current.onPushMapChange(next);
          callbacksRef.current.onStatus(`Snapped runway elevation to Y=${elev}m`);
        }
      };

      const registerDroppedGltf = async (file: File) => {
        try {
          const buf = await file.arrayBuffer();
          const sceneRoot = await parseGltfWorldArrayBuffer(buf);
          const modelUrl = `/world/models/${file.name}`;
          localTemplates.set(modelUrl, sceneRoot);
          localTemplateVersion++;

          const inspection = extractWorldGltfScene(sceneRoot, {
            colliderMode: 'named_collider',
          });
          const info: GltfInspectionInfo = {
            fileName: file.name,
            modelUrl,
            colliderMeshNames: inspection.colliderMeshNames,
            visualMeshCount: inspection.visualMeshCount,
            triangleCount: countTriangles(inspection.visualGroup),
          };
          callbacksRef.current.onGltfLoaded(info);

          const currMap = mapRef.current;
          const sel = selectionRef.current;
          if (sel?.kind === 'island') {
            const next = cloneWorldMap(currMap);
            const target = next.islands.find((i) => i.id === sel.islandId);
            if (target && target.visual?.type === 'gltf') {
              target.visual.modelUrl = modelUrl;
              callbacksRef.current.onPushMapChange(next);
              callbacksRef.current.onStatus(
                `Loaded ${file.name} onto ${target.name} (${info.colliderMeshNames.length} colliders)`
              );
              return;
            }
          }

          // Spawn as a new prop placement at the camera focus ground position
          const targetPt = getCameraGroundTarget();
          const ground = snapPointToTerrain(targetPt.x, targetPt.z);
          const baseName = file.name.replace(/\.(glb|gltf)$/i, '').replace(/[^a-zA-Z0-9_-]/g, '-');
          const next = cloneWorldMap(currMap);
          const newId = `${baseName || 'custom'}-${next.props.length + 1}`;
          next.props.push({
            id: newId,
            assetId: baseName || 'custom-prop',
            modelUrl,
            ...(ground.islandId ? { islandId: ground.islandId } : {}),
            position: { x: targetPt.x, y: ground.y, z: targetPt.z },
            rotationDeg: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
            collidable: info.colliderMeshNames.length > 0,
            colliderMode: info.colliderMeshNames.length > 0 ? 'named_collider' : 'visual_mesh',
          });
          callbacksRef.current.onPushMapChange(next);
          callbacksRef.current.onSelect({ kind: 'prop', propId: newId });
          callbacksRef.current.onStatus(
            `Spawned ${file.name} (${info.visualMeshCount} meshes, ${info.colliderMeshNames.length} _collider)`
          );
        } catch (err) {
          callbacksRef.current.onStatus(
            `GLB load failed: ${err instanceof Error ? err.message : 'parse error'}`
          );
        }
      };

      sceneApiRef.current = {
        applyTheme,
        syncMap,
        syncSelection: syncSelectionVisuals,
        syncGizmoMode: (mode) => tc.setMode(mode),
        focusSelection,
        getCameraGroundTarget,
        snapSelectedToTerrain,
        registerDroppedGltf,
      };

      // Initial populate
      syncMap(mapRef.current);

      // Click-to-select & RMB free-fly state
      let pointerDownX = 0;
      let pointerDownY = 0;
      let pointerButton = -1;
      let rmbHeld = false;
      const keys = new Set<string>();
      const flyEuler = new THREE.Euler(0, 0, 0, 'YXZ');

      const onPointerDown = (e: PointerEvent) => {
        pointerDownX = e.clientX;
        pointerDownY = e.clientY;
        pointerButton = e.button;
        if (e.button === 2) {
          rmbHeld = true;
          orbit.enabled = false;
          flyEuler.setFromQuaternion(camera.quaternion, 'YXZ');
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!rmbHeld && !freeFlyRef.current) return;
        if (rmbHeld || (freeFlyRef.current && e.buttons === 2)) {
          flyEuler.y -= e.movementX * 0.0035;
          flyEuler.x = Math.max(-1.48, Math.min(1.48, flyEuler.x - e.movementY * 0.0035));
          camera.quaternion.setFromEuler(flyEuler);
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        if (e.button === 2) {
          rmbHeld = false;
          orbit.enabled = !isDraggingGizmo && !freeFlyRef.current;
          const forward = new THREE.Vector3();
          camera.getWorldDirection(forward);
          orbit.target.copy(camera.position).addScaledVector(forward, 180);
          return;
        }
        if (pointerButton === 0 && !isDraggingGizmo) {
          const moved = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
          if (moved < 5) {
            const rect = renderer.domElement.getBoundingClientRect();
            const ndc = new THREE.Vector2(
              ((e.clientX - rect.left) / rect.width) * 2 - 1,
              -((e.clientY - rect.top) / rect.height) * 2 + 1
            );
            raycaster.setFromCamera(ndc, camera);
            const zoneHits = raycaster.intersectObjects(clearZonesRoot.children, true);
            const propHits = raycaster.intersectObjects(propsRoot.children, true);
            const islandHits = raycaster.intersectObjects(islandsRoot.children, true);
            const allHits = [...zoneHits, ...propHits, ...islandHits].sort(
              (a, b) => a.distance - b.distance
            );
            let picked: WorldSelection = null;
            for (const h of allHits) {
              if (!h.object.visible) continue;
              const sel = h.object.userData.selectable as WorldSelection | undefined;
              if (sel) {
                picked = sel;
                break;
              }
            }
            callbacksRef.current.onSelect(picked);
          }
        }
      };

      const onContextMenu = (e: MouseEvent) => e.preventDefault();

      const onKeyDown = (e: KeyboardEvent) => {
        if (isTextEntryElement(e.target)) return;

        // Undo / Redo
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
          e.preventDefault();
          if (e.shiftKey) callbacksRef.current.onRedo();
          else callbacksRef.current.onUndo();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
          e.preventDefault();
          callbacksRef.current.onRedo();
          return;
        }

        keys.add(e.code);
        if (e.repeat) return;

        // 1/2/3 switch gizmo mode anytime
        if (e.code === 'Digit1') {
          callbacksRef.current.onGizmoModeChange('translate');
          return;
        }
        if (e.code === 'Digit2') {
          callbacksRef.current.onGizmoModeChange('rotate');
          return;
        }
        if (e.code === 'Digit3') {
          callbacksRef.current.onGizmoModeChange('scale');
          return;
        }

        if (e.code === 'KeyV') {
          callbacksRef.current.onToggleFreeFly();
          return;
        }
        if (e.code === 'KeyF') {
          focusSelection();
          return;
        }
        if (e.code === 'KeyG') {
          snapSelectedToTerrain();
          return;
        }
        if (e.code === 'Delete' || e.code === 'Backspace') {
          callbacksRef.current.onDeleteSelection();
          return;
        }

        // W/E/R switch gizmo mode when not actively flying
        if (!rmbHeld && !freeFlyRef.current) {
          if (e.code === 'KeyW') callbacksRef.current.onGizmoModeChange('translate');
          else if (e.code === 'KeyE') callbacksRef.current.onGizmoModeChange('rotate');
          else if (e.code === 'KeyR') callbacksRef.current.onGizmoModeChange('scale');
        }
      };

      const onKeyUp = (e: KeyboardEvent) => {
        keys.delete(e.code);
      };

      const onBlur = () => {
        keys.clear();
        rmbHeld = false;
      };

      const onResize = () => {
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('contextmenu', onContextMenu);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      window.addEventListener('resize', onResize);

      let lastMs = performance.now();
      let simTime = 0;
      let rafId = 0;
      const moveVec = new THREE.Vector3();
      const fwdVec = new THREE.Vector3();
      const rightVec = new THREE.Vector3();
      const upVec = new THREE.Vector3(0, 1, 0);

      const loop = (nowMs: number) => {
        if (disposed) return;
        rafId = requestAnimationFrame(loop);

        const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
        lastMs = nowMs;
        simTime += dt;

        // Free-fly movement when RMB is held or Free-Fly mode is toggled on
        const flying = rmbHeld || freeFlyRef.current;
        orbit.enabled = !isDraggingGizmo && !flying;
        if (flying) {
          const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 600 : 150) * dt;
          camera.getWorldDirection(fwdVec);
          rightVec.crossVectors(fwdVec, upVec).normalize();
          moveVec.set(0, 0, 0);
          if (keys.has('KeyW') || keys.has('ArrowUp')) moveVec.add(fwdVec);
          if (keys.has('KeyS') || keys.has('ArrowDown')) moveVec.sub(fwdVec);
          if (keys.has('KeyD') || keys.has('ArrowRight')) moveVec.add(rightVec);
          if (keys.has('KeyA') || keys.has('ArrowLeft')) moveVec.sub(rightVec);
          if (keys.has('KeyE') || keys.has('Space')) moveVec.y += 1;
          if (keys.has('KeyQ') || keys.has('ControlLeft')) moveVec.y -= 1;
          if (moveVec.lengthSq() > 0) {
            moveVec.normalize().multiplyScalar(speed);
            camera.position.add(moveVec);
          }
          orbit.target.copy(camera.position).addScaledVector(fwdVec, 180);
        } else {
          orbit.update();
        }

        // Keep shadow frustum centered near the camera target
        sunLight.target.position.set(orbit.target.x, 0, orbit.target.z);
        sunLight.position.copy(sunLight.target.position).addScaledVector(sunDir, 420);

        skyAndClouds.update(camera.position, dt);
        ocean.update(simTime, camera.position, { x: 0, z: 0 });
        for (const entry of islandEntries.values()) {
          entry.built.update(dt);
        }
        for (const entry of propEntries.values()) {
          if (entry.beam) entry.beam.rotation.y += dt * 0.9;
        }

        renderer.render(scene, camera);
      };

      rafId = requestAnimationFrame(loop);

      return () => {
        disposed = true;
        sceneApiRef.current = null;
        cancelAnimationFrame(rafId);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('contextmenu', onContextMenu);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('resize', onResize);

        tc.detach();
        tc.dispose();
        orbit.dispose();
        for (const entry of islandEntries.values()) entry.built.dispose();
        islandEntries.clear();
        for (const entry of propEntries.values()) disposeObjectTree(entry.group);
        propEntries.clear();
        while (clearZonesRoot.children.length > 0) {
          const child = clearZonesRoot.children[0];
          clearZonesRoot.remove(child);
          disposeObjectTree(child);
        }
        ghostPreview.dispose();
        selectionRing.geometry.dispose();
        (selectionRing.material as THREE.Material).dispose();
        ocean.dispose();
        skyAndClouds.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    }, []);

    // Synchronize declarative props into the live Three.js scene
    useEffect(() => {
      sceneApiRef.current?.syncMap(map);
    }, [map]);

    useEffect(() => {
      sceneApiRef.current?.applyTheme(theme);
    }, [theme]);

    useEffect(() => {
      sceneApiRef.current?.syncSelection();
    }, [selection, showScaleGhost, map]);

    useEffect(() => {
      sceneApiRef.current?.syncGizmoMode(gizmoMode);
    }, [gizmoMode]);

    const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (!dragOver) setDragOver(true);
    };

    const handleDragLeave = () => {
      setDragOver(false);
    };

    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragOver(false);
      const file = Array.from(e.dataTransfer.files).find((f) =>
        /\.(glb|gltf)$/i.test(f.name)
      );
      if (file) {
        void sceneApiRef.current?.registerDroppedGltf(file);
      }
    };

    return (
      <div
        className="relative h-full w-full overflow-hidden bg-sky-950"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div ref={containerRef} className="h-full w-full" />

        {/* Subtle bottom-left navigation hint */}
        <div className="pointer-events-none fixed bottom-3 left-76 rounded border border-white/15 bg-slate-950/65 px-2.5 py-1 font-mono text-[10px] text-white/75 backdrop-blur-sm">
          <span className="text-sky-300">LMB</span> Select/Orbit ·{' '}
          <span className="text-sky-300">RMB+WASD/QE</span> Fly ·{' '}
          <span className="text-amber-300">W/E/R</span> Gizmo ·{' '}
          <span className="text-amber-300">G</span> Snap ·{' '}
          <span className="text-amber-300">F</span> Focus ·{' '}
          <span className="text-amber-300">V</span> Free-Fly
          {freeFlyMode && (
            <span className="ml-2 rounded bg-emerald-500/25 px-1.5 py-0.5 font-semibold text-emerald-300">
              FREE-FLY ON
            </span>
          )}
        </div>

        {dragOver && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center border-2 border-dashed border-sky-300 bg-sky-950/55">
            <div className="rounded border border-sky-300/60 bg-slate-950/90 px-5 py-3 font-mono text-xs font-semibold tracking-wider text-sky-200">
              DROP .GLB / .GLTF TO PLACE OR ASSIGN
            </div>
          </div>
        )}
      </div>
    );
  }
);
