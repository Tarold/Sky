import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  FIXED_TIMESTEP,
  WORLD_ISLANDS,
  aircraftDesignToSpec,
  cloneAircraftDesign,
  serializeAircraftDesign,
  type AircraftDesign,
  type SpawnAtPayload,
} from '@sky/shared';
import { FlightPhysicsWorld } from '../physics/FlightPhysicsWorld';
import { FloatingOrigin } from '../world/FloatingOrigin';
import { Ocean, sampleOceanWaveHeight } from '../world/Ocean';
import { SkyAndClouds } from '../world/SkyAndClouds';
import { buildIsland, type BuiltIsland } from '../world/IslandBuilder';
import { AircraftMesh } from '../aircraft/AircraftMesh';
import { FlightCamera } from '../camera/FlightCamera';
import { InputManager } from '../input/InputManager';
import { EngineAudio } from '../audio/EngineAudio';
import { useFlightStore } from '../store/flightStore';
import { useMultiplayerStore } from '../store/multiplayerStore';
import { useAircraftStore } from '../store/aircraftStore';
import { RemoteAircraftManager } from '../network/RemoteAircraftManager';
import { MultiplayerClient } from '../network/MultiplayerClient';
import { publishMarkers } from '../network/markerBridge';

const TELEMETRY_INTERVAL_SEC = 0.04; // 25 Hz HUD update rate
const FOG_COLOR = new THREE.Color('#c2e7ff');
const FOG_DENSITY = 0.00024;
const SUN_DIR = new THREE.Vector3(0.55, 0.65, -0.45).normalize();

/**
 * Top-level game engine managing Three.js rendering, Rapier.js 120 Hz fixed-timestep
 * physics, floating origin, input, audio, and React HUD telemetry throttling.
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private disposed = false;
  private rafId: number | null = null;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private worldRoot: THREE.Group | null = null;
  private sunLight: THREE.DirectionalLight | null = null;

  private physics: FlightPhysicsWorld | null = null;
  private readonly floatingOrigin = new FloatingOrigin();
  private ocean: Ocean | null = null;
  private skyAndClouds: SkyAndClouds | null = null;
  private islands: BuiltIsland[] = [];
  private aircraft: AircraftMesh | null = null;
  private remoteAircraft: RemoteAircraftManager | null = null;
  private multiplayer: MultiplayerClient | null = null;
  private flightCamera: FlightCamera | null = null;
  private input: InputManager | null = null;
  private readonly audio = new EngineAudio();
  private toastTimer: number | null = null;

  private lastFrameMs = 0;
  private accumulator = 0;
  private simTime = 0;
  private telemetryTimer = 0;

  public async init(): Promise<void> {
    try {
      await RAPIER.init();
    } catch (err) {
      if (!this.disposed) {
        useFlightStore.getState().setError(
          err instanceof Error ? err.message : 'Failed to initialize Rapier physics engine.'
        );
      }
      return;
    }

    if (this.disposed) return;

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    // Renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    // Scene & fog
    const scene = new THREE.Scene();
    scene.background = FOG_COLOR;
    scene.fog = new THREE.FogExp2(FOG_COLOR.getHex(), FOG_DENSITY);
    this.scene = scene;

    // World root shifted by floating origin
    const worldRoot = new THREE.Group();
    scene.add(worldRoot);
    this.worldRoot = worldRoot;

    // Lighting
    const hemi = new THREE.HemisphereLight('#c4e8ff', '#2b5e4c', 0.85);
    scene.add(hemi);

    const sunLight = new THREE.DirectionalLight('#fff5db', 2.0);
    sunLight.position.copy(SUN_DIR).multiplyScalar(220);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 520;
    const d = 140;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);
    scene.add(sunLight.target);
    this.sunLight = sunLight;

    // Camera
    const camera = new THREE.PerspectiveCamera(60, width / height, 0.3, 14000);
    const flightCamera = new FlightCamera(camera, renderer.domElement);
    this.flightCamera = flightCamera;

    // Sky & clouds
    const skyAndClouds = new SkyAndClouds(SUN_DIR);
    scene.add(skyAndClouds.skyMesh);
    worldRoot.add(skyAndClouds.cloudGroup);
    this.skyAndClouds = skyAndClouds;

    // Endless GLSL ocean
    const ocean = new Ocean(SUN_DIR, FOG_COLOR, FOG_DENSITY);
    scene.add(ocean.mesh);
    this.ocean = ocean;

    // Active aircraft design (built-in or saved custom design)
    const activeDesign = cloneAircraftDesign(useAircraftStore.getState().getActiveDesign());
    const storedColor = useMultiplayerStore.getState().liveryColor;
    if (activeDesign.id === 'horizon-bush' && storedColor) {
      activeDesign.colors.accent = storedColor;
    }

    // Physics world
    const physics = new FlightPhysicsWorld(
      aircraftDesignToSpec(activeDesign),
      sampleOceanWaveHeight
    );
    this.physics = physics;

    // Build stylized archipelago islands (visual LOD + Rapier colliders)
    this.islands = WORLD_ISLANDS.map((def) => {
      const built = buildIsland(def);
      worldRoot.add(built.lod);
      physics.addIslandCollider(built.collider, this.floatingOrigin.offset);
      return built;
    });

    // Player aircraft mesh & trails (trails live in local scene space so shiftTrails does not double-shift)
    const aircraft = new AircraftMesh(activeDesign);
    scene.add(aircraft.root);
    scene.add(aircraft.trailGroup);
    this.aircraft = aircraft;
    flightCamera.setAircraftDimensions(activeDesign.airframe);

    // Remote multiplayer aircraft manager & Colyseus client
    const remoteAircraft = new RemoteAircraftManager(scene);
    this.remoteAircraft = remoteAircraft;
    const multiplayer = new MultiplayerClient(remoteAircraft, (payload) => {
      this.spawnAt(payload);
    });
    this.multiplayer = multiplayer;

    // Register floating origin listeners
    this.floatingOrigin.onShift((dx, dz) => {
      physics.shiftOrigin(dx, dz);
      worldRoot.position.x -= dx;
      worldRoot.position.z -= dz;
      aircraft.shiftTrails(dx, dz);
      remoteAircraft.shiftOrigin(dx, dz);
      flightCamera.shiftOrigin(dx, dz);
    });

    // Input manager
    const input = new InputManager({
      onToggleFbw: () => this.toggleFbw(),
      onCycleCamera: () => this.cycleCamera(),
      onResetRunway: () => this.resetToRunway(),
      onResetAirStart: () => this.resetToAirStart(),
      onToggleHelp: () => useFlightStore.getState().toggleShowControls(),
      onOpenChat: () => useMultiplayerStore.getState().setChatOpen(true),
      onToggleEditor: () => useAircraftStore.getState().toggleEditor(),
      isBlocked: () => useAircraftStore.getState().editorOpen,
    });
    this.input = input;

    // Register UI action callbacks
    useAircraftStore.getState().registerApplyCallback((design, options) => {
      this.applyAircraftDesign(design, options);
    });

    useFlightStore.getState().registerActions({
      resetToRunway: () => this.resetToRunway(),
      resetToAirStart: () => this.resetToAirStart(),
      toggleFbw: () => this.toggleFbw(),
      cycleCamera: () => this.cycleCamera(),
      toggleInvertPitch: () => this.toggleInvertPitch(),
      toggleMute: () => this.toggleMute(),
    });

    useMultiplayerStore.getState().registerActions({
      reconnect: () => this.multiplayer?.reconnectNow(),
      sendChat: (text) => this.multiplayer?.sendChat(text),
      joinFriend: (sessionId) => this.multiplayer?.joinFriend(sessionId),
      updateProfile: (nickname, color) => {
        const cleanName = nickname.trim().slice(0, 18) || useMultiplayerStore.getState().nickname;
        this.aircraft?.setAccentColor(color);
        const currentDesign = this.aircraft?.getDesign();
        const designJson = currentDesign ? serializeAircraftDesign(currentDesign) : undefined;
        this.multiplayer?.updateProfile(cleanName, color, designJson);
      },
    });

    // Spawn on Hub runway & snap camera
    this.resetToRunway();

    // Connect to Colyseus open world (falls back gracefully to offline solo mode)
    multiplayer.connect();

    // Unlock audio on first pointer or key interaction
    const unlockAudio = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });
    window.addEventListener('resize', this.onResize);

    useFlightStore.getState().setReady(true);

    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  constructor(container: HTMLElement) {
    this.container = container;
  }

  private readonly onResize = () => {
    if (!this.renderer || !this.flightCamera) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.flightCamera.camera.aspect = width / height;
    this.flightCamera.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  public resetToRunway(): void {
    if (!this.physics || !this.aircraft || !this.flightCamera || !this.input || !this.worldRoot) return;
    const { dx, dz } = this.floatingOrigin.reset();
    this.physics.shiftOrigin(dx, dz);
    this.worldRoot.position.set(0, 0, 0);
    this.remoteAircraft?.shiftOrigin(dx, dz);
    this.input.throttle = 0;
    this.input.flaps = 0;
    this.physics.resetToRunway(this.floatingOrigin.offset);
    this.aircraft.resetTrails();
    const state = this.physics.getTransformState();
    this.aircraft.updateVisuals(state, state.surfaces, this.physics.getPropAngle(), 0);
    this.flightCamera.snapToTarget(
      new THREE.Vector3(state.position.x, state.position.y, state.position.z),
      new THREE.Quaternion(state.quaternion.x, state.quaternion.y, state.quaternion.z, state.quaternion.w)
    );
    this.multiplayer?.notifyReset();
    useFlightStore.getState().setTelemetry(this.physics.getTelemetry());
  }

  public resetToAirStart(): void {
    if (!this.physics || !this.aircraft || !this.flightCamera || !this.input || !this.worldRoot) return;
    const { dx, dz } = this.floatingOrigin.reset();
    this.physics.shiftOrigin(dx, dz);
    this.worldRoot.position.set(0, 0, 0);
    this.remoteAircraft?.shiftOrigin(dx, dz);
    this.input.throttle = 0.72;
    this.input.flaps = 0;
    this.physics.resetToAirStart(this.floatingOrigin.offset);
    this.aircraft.resetTrails();
    const state = this.physics.getTransformState();
    this.aircraft.updateVisuals(state, state.surfaces, this.physics.getPropAngle(), 62);
    this.flightCamera.snapToTarget(
      new THREE.Vector3(state.position.x, state.position.y, state.position.z),
      new THREE.Quaternion(state.quaternion.x, state.quaternion.y, state.quaternion.z, state.quaternion.w)
    );
    this.multiplayer?.notifyReset();
    useFlightStore.getState().setTelemetry(this.physics.getTelemetry());
  }

  public spawnAt(payload: SpawnAtPayload): void {
    if (!this.physics || !this.aircraft || !this.flightCamera || !this.input || !this.worldRoot) return;
    const { dx, dz } = this.floatingOrigin.reset();
    this.physics.shiftOrigin(dx, dz);
    this.worldRoot.position.set(0, 0, 0);
    this.remoteAircraft?.shiftOrigin(dx, dz);

    this.input.throttle = payload.throttle;
    this.input.flaps = 0;
    this.physics.spawnAt(payload, this.floatingOrigin.offset);
    this.floatingOrigin.checkAndShift(this.physics.getTransformState().position);
    this.aircraft.resetTrails();

    const state = this.physics.getTransformState();
    const speed = Math.hypot(
      state.linearVelocity.x,
      state.linearVelocity.y,
      state.linearVelocity.z
    );
    this.aircraft.updateVisuals(state, state.surfaces, this.physics.getPropAngle(), speed);
    this.flightCamera.snapToTarget(
      new THREE.Vector3(state.position.x, state.position.y, state.position.z),
      new THREE.Quaternion(state.quaternion.x, state.quaternion.y, state.quaternion.z, state.quaternion.w)
    );
    useFlightStore.getState().setTelemetry(this.physics.getTelemetry());

    if (payload.reason === 'join_friend' && payload.targetNickname) {
      this.showToast(`Joined ${payload.targetNickname} in formation`);
    }
  }

  public applyAircraftDesign(
    design: AircraftDesign,
    options?: { resetToRunway?: boolean }
  ): void {
    if (!this.aircraft || !this.physics || !this.flightCamera) return;
    this.aircraft.rebuild(design);
    this.aircraft.resetTrails();
    this.physics.setAircraftSpec(aircraftDesignToSpec(design), true);
    this.flightCamera.setAircraftDimensions(design.airframe);

    const mp = useMultiplayerStore.getState();
    this.multiplayer?.updateProfile(
      mp.nickname,
      design.colors.accent,
      serializeAircraftDesign(design)
    );

    if (options?.resetToRunway) {
      this.resetToRunway();
    } else {
      const state = this.physics.getTransformState();
      const speed = Math.hypot(
        state.linearVelocity.x,
        state.linearVelocity.y,
        state.linearVelocity.z
      );
      this.aircraft.updateVisuals(state, state.surfaces, this.physics.getPropAngle(), speed);
      useFlightStore.getState().setTelemetry(this.physics.getTelemetry());
    }
    this.showToast(`Aircraft: ${design.name}`);
  }

  private showToast(message: string): void {
    useMultiplayerStore.getState().setToast(message);
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastTimer = null;
      useMultiplayerStore.getState().setToast(null);
    }, 3200);
  }

  public toggleFbw(): void {
    if (!this.physics) return;
    this.physics.fbw.enabled = !this.physics.fbw.enabled;
    useFlightStore.getState().setTelemetry({
      ...this.physics.getTelemetry(),
      fbwEnabled: this.physics.fbw.enabled,
    });
  }

  public cycleCamera(): void {
    if (!this.flightCamera) return;
    const next = this.flightCamera.cycleMode();
    useFlightStore.getState().setCameraMode(next);
  }

  public toggleInvertPitch(): void {
    if (!this.input) return;
    this.input.invertPitch = !this.input.invertPitch;
    useFlightStore.getState().setInvertPitch(this.input.invertPitch);
  }

  public toggleMute(): void {
    const next = !this.audio.muted;
    this.audio.setMuted(next);
    useFlightStore.getState().setMuted(next);
  }

  private readonly loop = (nowMs: number) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const frameDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.simTime += frameDt;
    this.accumulator += frameDt;

    const physics = this.physics!;
    const input = this.input!;
    const aircraft = this.aircraft!;
    const flightCamera = this.flightCamera!;
    const ocean = this.ocean!;
    const skyAndClouds = this.skyAndClouds!;
    const renderer = this.renderer!;
    const scene = this.scene!;

    // Fixed 120 Hz physics stepping
    const ctrl = input.sample(frameDt);
    let steps = 0;
    while (this.accumulator >= FIXED_TIMESTEP && steps < 8) {
      physics.step(ctrl, FIXED_TIMESTEP, this.floatingOrigin.offset);
      this.accumulator -= FIXED_TIMESTEP;
      steps++;
    }

    // Floating origin check on player's local coordinates
    const state = physics.getTransformState();
    this.floatingOrigin.checkAndShift(state.position);

    const latestState = physics.getTransformState();
    const telemetry = physics.getTelemetry();

    // Send local world-space transform to multiplayer server (~20 Hz)
    this.multiplayer?.sendTransform(
      {
        ...latestState,
        position: this.floatingOrigin.toWorldPos(latestState.position),
      },
      telemetry.isGrounded,
      telemetry.isCrashed,
      frameDt
    );

    // Update aircraft visuals & wingtip trails
    aircraft.updateVisuals(
      latestState,
      latestState.surfaces,
      physics.getPropAngle(),
      telemetry.airspeedMs
    );

    // Update camera
    const targetPos = new THREE.Vector3(
      latestState.position.x,
      latestState.position.y,
      latestState.position.z
    );
    const targetQuat = new THREE.Quaternion(
      latestState.quaternion.x,
      latestState.quaternion.y,
      latestState.quaternion.z,
      latestState.quaternion.w
    );
    flightCamera.update(targetPos, targetQuat, telemetry.airspeedMs, frameDt);

    // Update remote multiplayer aircraft & emit 60 FPS projected friend markers
    if (this.remoteAircraft) {
      const markers = this.remoteAircraft.update(
        nowMs,
        frameDt,
        this.floatingOrigin,
        flightCamera.camera,
        this.container.clientWidth || window.innerWidth,
        this.container.clientHeight || window.innerHeight,
        telemetry.worldPos,
        useMultiplayerStore.getState().players
      );
      publishMarkers(markers);
    }

    // Keep shadow frustum centered near the aircraft
    if (this.sunLight) {
      this.sunLight.target.position.copy(targetPos);
      this.sunLight.position.copy(targetPos).addScaledVector(SUN_DIR, 220);
    }

    // Update sky, clouds, ocean shader, and island animations (e.g. lighthouse beam)
    skyAndClouds.update(flightCamera.camera.position, frameDt);
    ocean.update(this.simTime, flightCamera.camera.position, this.floatingOrigin.offset);
    for (const island of this.islands) {
      island.update(frameDt);
    }

    // Update procedural audio
    this.audio.update(telemetry.throttle, telemetry.airspeedMs, telemetry.isCrashed);

    // Render frame
    renderer.render(scene, flightCamera.camera);

    // Push throttled telemetry snapshot to Zustand (~25 Hz)
    this.telemetryTimer += frameDt;
    if (this.telemetryTimer >= TELEMETRY_INTERVAL_SEC) {
      this.telemetryTimer = 0;
      useFlightStore.getState().setTelemetry(telemetry);
    }
  };

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.onResize);
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    publishMarkers([]);
    this.multiplayer?.dispose();
    this.remoteAircraft?.dispose();
    this.input?.dispose();
    this.flightCamera?.dispose();
    this.aircraft?.dispose();
    this.ocean?.dispose();
    this.skyAndClouds?.dispose();
    this.audio.dispose();
    this.physics?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }
    this.scene = null;
  }
}
