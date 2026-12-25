import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { computeGearSpecs, type AircraftDesign } from '@sky/shared';
import { AircraftMesh } from '../aircraft/AircraftMesh';

interface AircraftPreviewCanvasProps {
  design: AircraftDesign;
}

type CameraPreset = '3/4' | 'front' | 'side' | 'top';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeFloorY(design: AircraftDesign): number {
  const gears = computeGearSpecs(design.airframe, design.flight.mass);
  const nose = gears[0];
  return nose.localAttach.y - nose.restLength - nose.wheelRadius;
}

export function AircraftPreviewCanvas({ design }: AircraftPreviewCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const meshRef = useRef<AircraftMesh | null>(null);
  const floorGroupRef = useRef<THREE.Group | null>(null);
  const cameraTargetRef = useRef<{ yaw: number; pitch: number; dist: number }>({
    yaw: 0.65,
    pitch: 0.28,
    dist: 15,
  });
  const testControlsRef = useRef(false);
  const [testControls, setTestControls] = useState(false);

  useEffect(() => {
    testControlsRef.current = testControls;
  }, [testControls]);

  const designRef = useRef(design);
  designRef.current = design;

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
    scene.background = new THREE.Color('#0f2338');
    scene.fog = new THREE.Fog('#0f2338', 35, 95);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 200);

    // Studio lighting
    const hemi = new THREE.HemisphereLight('#bae6fd', '#1e293b', 1.15);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff7ed', 2.2);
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

    // Hangar floor + shadow catcher + subtle grid
    const floorGroup = new THREE.Group();
    const floorDisc = new THREE.Mesh(
      new THREE.CircleGeometry(28, 48),
      new THREE.MeshStandardMaterial({
        color: '#132a42',
        roughness: 0.9,
        metalness: 0.08,
      })
    );
    floorDisc.rotation.x = -Math.PI / 2;
    floorDisc.receiveShadow = true;
    floorGroup.add(floorDisc);

    const grid = new THREE.GridHelper(32, 32, '#38bdf8', '#1e3a5f');
    grid.position.y = 0.01;
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.35;
    });
    floorGroup.add(grid);
    floorGroup.position.y = computeFloorY(designRef.current);
    scene.add(floorGroup);
    floorGroupRef.current = floorGroup;

    // Aircraft preview mesh
    const aircraft = new AircraftMesh(designRef.current);
    scene.add(aircraft.root);
    meshRef.current = aircraft;

    // Orbit controls state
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
      e.stopPropagation();
      cameraTargetRef.current.dist = clamp(
        cameraTargetRef.current.dist + Math.sign(e.deltaY) * 1.4,
        6,
        36
      );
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

      const cx = Math.sin(currentYaw) * Math.cos(currentPitch) * currentDist;
      const cy = Math.sin(currentPitch) * currentDist + 0.35;
      const cz = -Math.cos(currentYaw) * Math.cos(currentPitch) * currentDist;
      camera.position.set(cx, cy, cz);
      camera.lookAt(0, 0.25, 0);

      const testing = testControlsRef.current;
      const throttle = testing ? 0.55 + Math.sin(t * 1.4) * 0.42 : 0.15;
      const propRpm = testing ? 2600 : 750;
      propAngle += (propRpm / 60) * Math.PI * 2 * dt;

      aircraft.updateVisuals(
        {
          position: { x: 0, y: 0, z: 0 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          linearVelocity: { x: 0, y: 0, z: 0 },
          angularVelocity: { x: 0, y: 0, z: 0 },
          throttle,
          surfaces: {
            aileron: testing ? Math.sin(t * 2.4) : 0,
            elevator: testing ? Math.sin(t * 1.9) : 0,
            rudder: testing ? Math.sin(t * 1.6) : 0,
            flaps: testing ? (Math.sin(t * 0.8) > 0 ? 0.85 : 0) : 0,
            propRpm,
          },
        },
        {
          aileron: testing ? Math.sin(t * 2.4) : 0,
          elevator: testing ? Math.sin(t * 1.9) : 0,
          rudder: testing ? Math.sin(t * 1.6) : 0,
          flaps: testing ? (Math.sin(t * 0.8) > 0 ? 0.85 : 0) : 0,
          propRpm,
        },
        propAngle,
        0
      );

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
      aircraft.dispose();
      floorDisc.geometry.dispose();
      (floorDisc.material as THREE.Material).dispose();
      grid.geometry.dispose();
      gridMats.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.domElement.remove();
      meshRef.current = null;
      floorGroupRef.current = null;
    };
  }, []);

  // Rebuild aircraft geometry whenever design changes without recreating WebGL context
  useEffect(() => {
    meshRef.current?.rebuild(design);
    if (floorGroupRef.current) {
      floorGroupRef.current.position.y = computeFloorY(design);
    }
  }, [design]);

  const setPreset = (preset: CameraPreset) => {
    const spanScale = clamp(Math.max(design.airframe.wingspan, design.airframe.fuselageLength) / 11, 0.9, 1.8);
    if (preset === '3/4') {
      cameraTargetRef.current = { yaw: 0.65, pitch: 0.28, dist: 15 * spanScale };
    } else if (preset === 'front') {
      cameraTargetRef.current = { yaw: 0, pitch: 0.14, dist: 14 * spanScale };
    } else if (preset === 'side') {
      cameraTargetRef.current = { yaw: Math.PI / 2, pitch: 0.12, dist: 14.5 * spanScale };
    } else if (preset === 'top') {
      cameraTargetRef.current = { yaw: 0, pitch: 1.44, dist: 19 * spanScale };
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl border border-white/15 bg-slate-950/70">
      <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Camera preset pills */}
      <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
        {(['3/4', 'front', 'side', 'top'] as CameraPreset[]).map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setPreset(preset)}
            className="cursor-pointer rounded-full border border-white/20 bg-slate-950/60 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-sky-100 backdrop-blur-sm transition hover:bg-sky-500/35"
          >
            {preset === 'front' ? 'Спереду' : preset === 'side' ? 'Збоку' : preset === 'top' ? 'Зверху' : '3/4'}
          </button>
        ))}
      </div>

      {/* Test surfaces toggle */}
      <div className="absolute right-3 top-3">
        <button
          type="button"
          onClick={() => setTestControls((v) => !v)}
          className={`cursor-pointer rounded-full border px-3 py-1 text-[10px] font-semibold tracking-wider backdrop-blur-sm transition ${
            testControls
              ? 'border-emerald-300/60 bg-emerald-500/35 text-emerald-100'
              : 'border-white/20 bg-slate-950/60 text-white/80 hover:bg-white/15'
          }`}
        >
          {testControls ? 'Тест рулів: ON' : 'Тест рулів: OFF'}
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-slate-950/55 px-2.5 py-1 text-[10px] text-sky-200/75 backdrop-blur-sm">
        Тягни мишкою для обертання · Колесо — зум
      </div>
    </div>
  );
}
