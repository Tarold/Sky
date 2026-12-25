import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { AircraftDesign } from '@sky/shared';
import { ProceduralAircraftPreview } from '../scene/ProceduralAircraftPreview';
import { StudioDebugOverlays, type OverlayVisibility } from '../scene/StudioDebugOverlays';
import type { StudioGltfAsset } from '../scene/GltfStudioInspector';

interface StudioViewportProps {
  design: AircraftDesign;
  gltfAsset: StudioGltfAsset | null;
  overlays: OverlayVisibility;
  onDropGltfFile: (file: File) => void;
}

type CameraPreset = '3/4' | 'front' | 'side' | 'top';

const DEG2RAD = Math.PI / 180;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function StudioViewport({
  design,
  gltfAsset,
  overlays,
  onDropGltfFile,
}: StudioViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const procPreviewRef = useRef<ProceduralAircraftPreview | null>(null);
  const gltfMountRef = useRef<THREE.Group | null>(null);
  const overlaysRef = useRef<StudioDebugOverlays | null>(null);
  const floorGroupRef = useRef<THREE.Group | null>(null);

  const cameraTargetRef = useRef({ yaw: 0.65, pitch: 0.28, dist: 15 });
  const designRef = useRef(design);
  designRef.current = design;
  const gltfAssetRef = useRef(gltfAsset);
  gltfAssetRef.current = gltfAsset;

  const [autoSweep, setAutoSweep] = useState(false);
  const [aileron, setAileron] = useState(0);
  const [elevator, setElevator] = useState(0);
  const [rudder, setRudder] = useState(0);
  const [flaps, setFlaps] = useState(0);
  const [throttle, setThrottle] = useState(0.25);
  const [dragOver, setDragOver] = useState(false);

  const controlStateRef = useRef({
    autoSweep: false,
    aileron: 0,
    elevator: 0,
    rudder: 0,
    flaps: 0,
    throttle: 0.25,
  });
  controlStateRef.current = { autoSweep, aileron, elevator, rudder, flaps, throttle };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    const width = Math.max(100, container.clientWidth);
    const height = Math.max(100, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b1220');
    scene.fog = new THREE.Fog('#0b1220', 40, 110);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.15, 250);

    // Studio lighting
    scene.add(new THREE.HemisphereLight('#bae6fd', '#1e293b', 1.15));
    const keyLight = new THREE.DirectionalLight('#fff7ed', 2.1);
    keyLight.position.set(14, 22, -10);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 65;
    const d = 14;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.85);
    rimLight.position.set(-14, 8, 16);
    scene.add(rimLight);

    // Ground plane + grid
    const floorGroup = new THREE.Group();
    const floorDisc = new THREE.Mesh(
      new THREE.CircleGeometry(30, 48),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.92, metalness: 0.05 })
    );
    floorDisc.rotation.x = -Math.PI / 2;
    floorDisc.receiveShadow = true;
    floorGroup.add(floorDisc);

    const grid = new THREE.GridHelper(32, 32, '#334155', '#1e293b');
    grid.position.y = 0.01;
    floorGroup.add(grid);
    scene.add(floorGroup);
    floorGroupRef.current = floorGroup;

    // Procedural preview & GLTF mount
    const procPreview = new ProceduralAircraftPreview(designRef.current);
    scene.add(procPreview.root);
    procPreviewRef.current = procPreview;

    const gltfMount = new THREE.Group();
    scene.add(gltfMount);
    gltfMountRef.current = gltfMount;

    // Debug overlays
    const dbg = new StudioDebugOverlays();
    const lowestY = dbg.updateForDesign(designRef.current);
    floorGroup.position.y = lowestY;
    scene.add(dbg.root);
    overlaysRef.current = dbg;

    // Orbit controls
    let currentYaw = cameraTargetRef.current.yaw;
    let currentPitch = cameraTargetRef.current.pitch;
    let currentDist = cameraTargetRef.current.dist;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      cameraTargetRef.current.yaw -= dx * 0.008;
      cameraTargetRef.current.pitch = clamp(cameraTargetRef.current.pitch + dy * 0.007, -0.15, 1.48);
    };
    const onPointerUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cameraTargetRef.current.dist = clamp(cameraTargetRef.current.dist + Math.sign(e.deltaY) * 1.4, 5, 42);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !container) return;
      const w = Math.max(100, container.clientWidth);
      const h = Math.max(100, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let t = 0;
    let lastMs = performance.now();
    let propAngle = 0;

    const animate = (nowMs: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      t += dt;

      const alpha = 1 - Math.exp(-dt * 10);
      currentYaw += (cameraTargetRef.current.yaw - currentYaw) * alpha;
      currentPitch += (cameraTargetRef.current.pitch - currentPitch) * alpha;
      currentDist += (cameraTargetRef.current.dist - currentDist) * alpha;

      camera.position.set(
        Math.sin(currentYaw) * Math.cos(currentPitch) * currentDist,
        Math.sin(currentPitch) * currentDist + 0.35,
        -Math.cos(currentYaw) * Math.cos(currentPitch) * currentDist
      );
      camera.lookAt(0, 0.25, 0);

      const cs = controlStateRef.current;
      const activeThrottle = cs.autoSweep ? 0.55 + Math.sin(t * 1.4) * 0.42 : cs.throttle;
      const propRpm = 500 + activeThrottle * 2600;
      propAngle += (propRpm / 60) * Math.PI * 2 * dt;

      const surfaces = cs.autoSweep
        ? {
            aileron: Math.sin(t * 2.4),
            elevator: Math.sin(t * 1.9),
            rudder: Math.sin(t * 1.6),
            flaps: Math.sin(t * 0.8) > 0 ? 1 : 0,
            propRpm,
          }
        : {
            aileron: cs.aileron,
            elevator: cs.elevator,
            rudder: cs.rudder,
            flaps: cs.flaps,
            propRpm,
          };

      const dsn = designRef.current;
      const showGltf = dsn.visual?.type === 'gltf' && gltfAssetRef.current !== null;
      procPreview.root.visible = !showGltf;
      gltfMount.visible = showGltf;

      if (showGltf && gltfAssetRef.current) {
        const v = dsn.visual;
        if (v?.type === 'gltf') {
          if (typeof v.scale === 'number') gltfMount.scale.setScalar(v.scale);
          else if (v.scale) gltfMount.scale.set(v.scale.x, v.scale.y, v.scale.z);
          else gltfMount.scale.setScalar(1);
          gltfMount.position.set(v.offset?.x ?? 0, v.offset?.y ?? 0, v.offset?.z ?? 0);
          gltfMount.rotation.set(
            (v.rotationDeg?.x ?? 0) * DEG2RAD,
            (v.rotationDeg?.y ?? 0) * DEG2RAD,
            (v.rotationDeg?.z ?? 0) * DEG2RAD
          );
        }
        gltfAssetRef.current.applyControls(surfaces, activeThrottle, propAngle);
      } else {
        procPreview.applyControls(surfaces, activeThrottle, propAngle);
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      procPreview.dispose();
      dbg.dispose();
      floorDisc.geometry.dispose();
      (floorDisc.material as THREE.Material).dispose();
      grid.geometry.dispose();
      (Array.isArray(grid.material) ? grid.material : [grid.material]).forEach((m) => m.dispose());
      renderer.dispose();
      renderer.domElement.remove();
      procPreviewRef.current = null;
      gltfMountRef.current = null;
      overlaysRef.current = null;
      floorGroupRef.current = null;
    };
  }, []);

  // Sync procedural aircraft, overlays, and floor when design changes
  useEffect(() => {
    procPreviewRef.current?.rebuild(design);
    gltfAsset?.setAccentColor(design.colors.accent);
    if (overlaysRef.current) {
      const lowestY = overlaysRef.current.updateForDesign(design);
      if (floorGroupRef.current) {
        floorGroupRef.current.position.y = lowestY;
      }
    }
  }, [design, gltfAsset]);

  // Mount/unmount loaded GLTF asset
  useEffect(() => {
    const mount = gltfMountRef.current;
    if (!mount) return;
    while (mount.children.length > 0) mount.remove(mount.children[0]);
    if (gltfAsset) {
      gltfAsset.setAccentColor(designRef.current.colors.accent);
      mount.add(gltfAsset.scene);
    }
  }, [gltfAsset]);

  useEffect(() => {
    overlaysRef.current?.setVisibility(overlays);
  }, [overlays]);

  const setPreset = (preset: CameraPreset) => {
    const spanScale = clamp(Math.max(design.airframe.wingspan, design.airframe.fuselageLength) / 11, 0.9, 1.9);
    if (preset === '3/4') cameraTargetRef.current = { yaw: 0.65, pitch: 0.28, dist: 15 * spanScale };
    else if (preset === 'front') cameraTargetRef.current = { yaw: 0, pitch: 0.14, dist: 14 * spanScale };
    else if (preset === 'side') cameraTargetRef.current = { yaw: Math.PI / 2, pitch: 0.12, dist: 14.5 * spanScale };
    else cameraTargetRef.current = { yaw: 0, pitch: 1.44, dist: 19 * spanScale };
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.name.toLowerCase().endsWith('.glb') || file.name.toLowerCase().endsWith('.gltf'))) {
      onDropGltfFile(file);
    }
  };

  return (
    <div
      className="relative flex h-full flex-col bg-slate-950"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {/* 3D Canvas */}
      <div className="relative min-h-0 flex-1">
        <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

        {/* Camera Presets */}
        <div className="absolute left-3 top-3 flex gap-1.5 font-mono text-[10px]">
          {(['3/4', 'front', 'side', 'top'] as CameraPreset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPreset(p)}
              className="cursor-pointer rounded border border-white/15 bg-slate-950/80 px-2.5 py-1 uppercase tracking-wider text-white/80 transition hover:border-sky-400 hover:text-white"
            >
              {p}
            </button>
          ))}
        </div>

        {/* Drag hint */}
        <div className="pointer-events-none absolute bottom-3 left-3 font-mono text-[10px] text-white/45">
          Drag to orbit · Scroll to zoom · Drop .glb/.gltf to preview
        </div>

        {/* Drag-over overlay */}
        {dragOver && (
          <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded border-2 border-dashed border-sky-400 bg-slate-950/75 font-mono text-sm font-semibold tracking-wider text-sky-200">
            DROP .GLB / .GLTF AIRCRAFT MODEL
          </div>
        )}
      </div>

      {/* Control surface test bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/10 bg-slate-900/90 px-4 py-2 font-mono text-[10px]">
        <button
          type="button"
          onClick={() => setAutoSweep((v) => !v)}
          className={`cursor-pointer rounded border px-2.5 py-1 font-semibold tracking-wider transition ${
            autoSweep
              ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
              : 'border-white/20 text-white/75 hover:bg-white/10'
          }`}
        >
          SWEEP {autoSweep ? 'ON' : 'OFF'}
        </button>

        <label className="flex items-center gap-2 text-white/70">
          <span>AIL</span>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.05}
            disabled={autoSweep}
            value={aileron}
            onChange={(e) => setAileron(parseFloat(e.target.value))}
            className="w-16 accent-sky-400"
          />
        </label>
        <label className="flex items-center gap-2 text-white/70">
          <span>ELV</span>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.05}
            disabled={autoSweep}
            value={elevator}
            onChange={(e) => setElevator(parseFloat(e.target.value))}
            className="w-16 accent-sky-400"
          />
        </label>
        <label className="flex items-center gap-2 text-white/70">
          <span>RUD</span>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.05}
            disabled={autoSweep}
            value={rudder}
            onChange={(e) => setRudder(parseFloat(e.target.value))}
            className="w-16 accent-sky-400"
          />
        </label>
        <label className="flex items-center gap-2 text-white/70">
          <span>FLP</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.5}
            disabled={autoSweep}
            value={flaps}
            onChange={(e) => setFlaps(parseFloat(e.target.value))}
            className="w-14 accent-sky-400"
          />
        </label>
        <label className="flex items-center gap-2 text-white/70">
          <span>THR</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            disabled={autoSweep}
            value={throttle}
            onChange={(e) => setThrottle(parseFloat(e.target.value))}
            className="w-16 accent-amber-400"
          />
        </label>
      </div>
    </div>
  );
}
