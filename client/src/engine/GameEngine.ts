import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  FIXED_TIMESTEP,
  aircraftDesignToSpec,
  cloneAircraftDesign,
  cloneVisualTheme,
  cloneWorldMap,
  computeGearRestHeight,
  computeHangarSlotWorldTransform,
  computeMothershipApproachSpawn,
  computeSunDirection,
  findHubIsland,
  sanitizeVisualTheme,
  sanitizeWorldMap,
  type AircraftDesign,
  type SpawnAtPayload,
  type ToneMappingMode,
  type VisualTheme,
  type WorldMapDefinition,
} from '@sky/shared';
import { FlightPhysicsWorld } from '../physics/FlightPhysicsWorld';
import { FloatingOrigin } from '../world/FloatingOrigin';
import { Ocean, sampleOceanWaveHeight } from '../world/Ocean';
import { SkyAndClouds } from '../world/SkyAndClouds';
import { buildIsland, type BuiltIsland } from '../world/IslandBuilder';
import { loadWorldPropsBatched, type BuiltWorldProps } from '../world/GltfWorldLoader';
import { MothershipMesh } from '../world/MothershipMesh';
import { MothershipController } from '../world/MothershipController';
import { AircraftMesh } from '../aircraft/AircraftMesh';
import { FlightCamera } from '../camera/FlightCamera';
import { InputManager } from '../input/InputManager';
import { EngineAudio } from '../audio/EngineAudio';
import { useFlightStore } from '../store/flightStore';
import { useMultiplayerStore } from '../store/multiplayerStore';
import { useAircraftStore } from '../store/aircraftStore';
import { useMothershipStore } from '../store/mothershipStore';
import { useThemeStore } from '../store/themeStore';
import { useWorldStore } from '../store/worldStore';
import { RemoteAircraftManager } from '../network/RemoteAircraftManager';
import { MultiplayerClient } from '../network/MultiplayerClient';
import { publishMarkers } from '../network/markerBridge';

const TELEMETRY_INTERVAL_SEC = 0.04; // 25 Hz HUD update rate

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
  private hemiLight: THREE.HemisphereLight | null = null;
  private sunLight: THREE.DirectionalLight | null = null;
  private activeTheme: VisualTheme = cloneVisualTheme(useThemeStore.getState().activeTheme);
  private readonly sunDir = new THREE.Vector3();

  private physics: FlightPhysicsWorld | null = null;
  private readonly floatingOrigin = new FloatingOrigin();
  private ocean: Ocean | null = null;
  private skyAndClouds: SkyAndClouds | null = null;
  private islands: BuiltIsland[] = [];
  private builtProps: BuiltWorldProps | null = null;
  private activeMap: WorldMapDefinition = cloneWorldMap(useWorldStore.getState().activeMap);
  private mapGeneration = 0;
  private mothershipMesh: MothershipMesh | null = null;
  private mothershipController: MothershipController | null = null;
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

  // Fixed-timestep render interpolation buffers (eliminates aircraft/hangar micro-jitter)
  private readonly prevRenderPos = new THREE.Vector3();
  private readonly prevRenderQuat = new THREE.Quaternion();
  private readonly currRenderPos = new THREE.Vector3();
  private readonly currRenderQuat = new THREE.Quaternion();
  private readonly interpRenderPos = new THREE.Vector3();
  private readonly interpRenderQuat = new THREE.Quaternion();
  private readonly tmpMsLocalPos = new THREE.Vector3();
  private readonly tmpMsQuat = new THREE.Quaternion();
  private prevPropAngle = 0;
  private hasPrevRenderState = false;

  private snapRenderInterpolation(): void {
    if (!this.physics) return;
    const s = this.physics.getTransformState();
    this.prevRenderPos.set(s.position.x, s.position.y, s.position.z);
    this.prevRenderQuat.set(s.quaternion.x, s.quaternion.y, s.quaternion.z, s.quaternion.w);
    this.prevPropAngle = this.physics.getPropAngle();
    this.hasPrevRenderState = true;
  }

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

    const initialTheme = cloneVisualTheme(useThemeStore.getState().activeTheme);
    this.activeTheme = initialTheme;
    const initialSun = computeSunDirection(initialTheme.lighting);
    this.sunDir.set(initialSun.x, initialSun.y, initialSun.z).normalize();
    const fogColor = new THREE.Color(initialTheme.fog.color);

    // Renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = toThreeToneMapping(initialTheme.renderer.toneMapping);
    renderer.toneMappingExposure = initialTheme.renderer.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    // Scene & fog
    const scene = new THREE.Scene();
    scene.background = fogColor;
    scene.fog = new THREE.FogExp2(fogColor.getHex(), initialTheme.fog.density);
    this.scene = scene;

    // World root shifted by floating origin
    const worldRoot = new THREE.Group();
    scene.add(worldRoot);
    this.worldRoot = worldRoot;

    // Lighting
    const hemi = new THREE.HemisphereLight(
      initialTheme.lighting.hemiSkyColor,
      initialTheme.lighting.hemiGroundColor,
      initialTheme.lighting.hemiIntensity
    );
    scene.add(hemi);
    this.hemiLight = hemi;

    const sunLight = new THREE.DirectionalLight(
      initialTheme.lighting.sunColor,
      initialTheme.lighting.sunIntensity
    );
    sunLight.position.copy(this.sunDir).multiplyScalar(220);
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
    const skyAndClouds = new SkyAndClouds(this.sunDir, initialTheme);
    scene.add(skyAndClouds.skyMesh);
    worldRoot.add(skyAndClouds.cloudGroup);
    this.skyAndClouds = skyAndClouds;

    // Endless GLSL ocean
    const ocean = new Ocean(this.sunDir, fogColor, initialTheme.fog.density, initialTheme);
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
      (wx, wz, t) => sampleOceanWaveHeight(wx, wz, t, this.activeTheme.ocean.waveAmplitudeScale)
    );
    this.physics = physics;

    // Build archipelago islands & batched .glb props from the active WorldMap
    this.activeMap = cloneWorldMap(useWorldStore.getState().activeMap);
    this.applyWorldMap(this.activeMap);

    // Flying Mothership Hub ("The Zanbani") attached directly to scene (shifted via FloatingOrigin)
    const mothershipMesh = new MothershipMesh();
    scene.add(mothershipMesh.root);
    this.mothershipMesh = mothershipMesh;
    const mothershipController = new MothershipController();
    this.mothershipController = mothershipController;

    // Player aircraft mesh & trails (trails live in local scene space so shiftTrails does not double-shift)
    const aircraft = new AircraftMesh(activeDesign);
    scene.add(aircraft.root);
    scene.add(aircraft.trailGroup);
    this.aircraft = aircraft;
    flightCamera.setAircraftDesign(activeDesign);

    // Remote multiplayer aircraft manager & Colyseus client
    const remoteAircraft = new RemoteAircraftManager(scene);
    this.remoteAircraft = remoteAircraft;
    const multiplayer = new MultiplayerClient(
      remoteAircraft,
      (payload) => {
        this.spawnAt(payload);
      },
      {
        onWorldTimeSync: (worldTimeSec) => {
          this.mothershipController?.syncServerTime(worldTimeSec);
        },
        onMothershipSlotAssigned: (slot) => {
          this.mothershipController?.setAssignedSlot(slot);
          if (this.mothershipController) {
            useMothershipStore
              .getState()
              .setDockState(this.mothershipController.getPhase(), slot);
          }
        },
      }
    );
    this.multiplayer = multiplayer;

    // Register floating origin listeners
    this.floatingOrigin.onShift((dx, dz) => {
      physics.shiftOrigin(dx, dz);
      this.prevRenderPos.x -= dx;
      this.prevRenderPos.z -= dz;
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
      onCycleHudMode: () => useFlightStore.getState().cycleHudMode(),
      onToggleMenu: () => useFlightStore.getState().toggleMenuOpen(),
      onToggleLookDev: () => useThemeStore.getState().togglePanelOpen(),
      onOpenChat: () => useMultiplayerStore.getState().setChatOpen(true),
      isBlocked: () =>
        useFlightStore.getState().menuOpen || useMultiplayerStore.getState().chatOpen,
      isDocked: () => this.mothershipController?.getPhase() === 'docked',
      onLaunchFromMothership: () => this.launchFromMothership(),
    });
    this.input = input;

    // Register UI action callbacks
    useThemeStore.getState().registerApplyCallback((theme) => {
      this.applyVisualTheme(theme);
    });

    useWorldStore.getState().registerApplyCallback((map) => {
      this.applyWorldMap(map);
    });

    useAircraftStore.getState().registerApplyCallback((design, options) => {
      this.applyAircraftDesign(design, options);
    });

    useMothershipStore.getState().registerActions({
      launchFromMothership: () => this.launchFromMothership(),
      spawnAtMothershipHub: () => this.spawnAtMothershipHub(),
      spawnAtMothershipApproach: () => this.spawnAtMothershipApproach(),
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
        const aircraftId = useAircraftStore.getState().activeAircraftId;
        this.multiplayer?.updateProfile(cleanName, color, aircraftId);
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

  private releaseFromMothershipIfNeeded(): void {
    if (!this.mothershipController || !this.physics) return;
    if (this.mothershipController.isExternallyControlled()) {
      this.mothershipController.forceFlying(true);
      this.physics.setDockControlActive(false);
      this.multiplayer?.sendMothershipUndock();
      useMothershipStore.getState().setDockState('flying', -1);
    }
  }

  private syncMothershipColliderImmediate(): void {
    if (!this.mothershipController || !this.physics) return;
    const pose = this.mothershipController.getPose();
    this.physics.updateMothershipBody(
      this.floatingOrigin.toLocalPos(pose.position),
      pose.quaternion,
      pose.velocity,
      true
    );
  }

  public resetToRunway(): void {
    if (!this.physics || !this.aircraft || !this.flightCamera || !this.input || !this.worldRoot) return;
    this.releaseFromMothershipIfNeeded();
    const { dx, dz } = this.floatingOrigin.reset();
    this.physics.shiftOrigin(dx, dz);
    this.worldRoot.position.set(0, 0, 0);
    this.remoteAircraft?.shiftOrigin(dx, dz);
    this.input.throttle = 0;
    this.input.flaps = 0;
    this.physics.resetToRunway(this.floatingOrigin.offset);
    this.syncMothershipColliderImmediate();
    this.snapRenderInterpolation();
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
    this.releaseFromMothershipIfNeeded();
    const { dx, dz } = this.floatingOrigin.reset();
    this.physics.shiftOrigin(dx, dz);
    this.worldRoot.position.set(0, 0, 0);
    this.remoteAircraft?.shiftOrigin(dx, dz);
    this.input.throttle = 0.72;
    this.input.flaps = 0;
    this.physics.resetToAirStart(this.floatingOrigin.offset);
    this.syncMothershipColliderImmediate();
    this.snapRenderInterpolation();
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

  public spawnAtMothershipHub(): void {
    if (
      !this.physics ||
      !this.aircraft ||
      !this.flightCamera ||
      !this.input ||
      !this.worldRoot ||
      !this.mothershipController
    ) {
      return;
    }

    const { dx, dz } = this.floatingOrigin.reset();
    this.physics.shiftOrigin(dx, dz);
    this.worldRoot.position.set(0, 0, 0);
    this.remoteAircraft?.shiftOrigin(dx, dz);

    const pose = this.mothershipController.getPose();
    const gearRestHeight = computeGearRestHeight(this.physics.spec);
    this.mothershipController.dockImmediately(0);
    const parked = computeHangarSlotWorldTransform(0, pose, gearRestHeight);

    this.input.throttle = 0;
    this.input.flaps = 0;
    this.physics.setDockControlActive(true);
    this.physics.updateMothershipBody(
      this.floatingOrigin.toLocalPos(pose.position),
      pose.quaternion,
      pose.velocity,
      true
    );
    this.physics.syncExternalTransform(
      this.floatingOrigin.toLocalPos(parked.position),
      parked.quaternion,
      parked.linearVelocity,
      this.floatingOrigin.offset,
      0,
      true,
      420,
      0
    );
    this.floatingOrigin.checkAndShift(this.physics.getTransformState().position);
    this.snapRenderInterpolation();
    this.aircraft.resetTrails();

    const state = this.physics.getTransformState();
    this.aircraft.updateVisuals(state, state.surfaces, this.physics.getPropAngle(), 0);
    const shipLocal = this.floatingOrigin.toLocalPos(pose.position);
    this.flightCamera.snapHangarView(
      new THREE.Vector3(state.position.x, state.position.y, state.position.z),
      new THREE.Vector3(shipLocal.x, shipLocal.y, shipLocal.z),
      new THREE.Quaternion(pose.quaternion.x, pose.quaternion.y, pose.quaternion.z, pose.quaternion.w)
    );

    this.multiplayer?.notifyReset();
    this.multiplayer?.sendMothershipDock(0);
    useMothershipStore.getState().setDockState('docked', 0);
    useFlightStore.getState().setTelemetry(this.physics.getTelemetry());
    this.showToast('Docked aboard Zanbani Hub');
  }

  public spawnAtMothershipApproach(): void {
    if (!this.mothershipController) return;
    this.releaseFromMothershipIfNeeded();
    const spawn = computeMothershipApproachSpawn(this.mothershipController.getPose());
    this.spawnAt(spawn);
    this.multiplayer?.notifyReset();
  }

  public launchFromMothership(): void {
    if (!this.mothershipController) return;
    if (!this.mothershipController.startLaunch()) return;
    this.multiplayer?.sendMothershipUndock();
    useMothershipStore
      .getState()
      .setDockState('launching', this.mothershipController.getSlot());
    this.showToast('Launching from Zanbani Hangar');
  }

  public spawnAt(payload: SpawnAtPayload): void {
    if (!this.physics || !this.aircraft || !this.flightCamera || !this.input || !this.worldRoot) return;
    this.releaseFromMothershipIfNeeded();
    const { dx, dz } = this.floatingOrigin.reset();
    this.physics.shiftOrigin(dx, dz);
    this.worldRoot.position.set(0, 0, 0);
    this.remoteAircraft?.shiftOrigin(dx, dz);

    this.input.throttle = payload.throttle;
    this.input.flaps = 0;
    this.physics.spawnAt(payload, this.floatingOrigin.offset);
    this.syncMothershipColliderImmediate();
    this.floatingOrigin.checkAndShift(this.physics.getTransformState().position);
    this.snapRenderInterpolation();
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
    } else if (payload.reason === 'mothership_approach') {
      this.showToast(
        payload.targetNickname
          ? `Approaching Zanbani Hub to join ${payload.targetNickname}`
          : 'On final approach to Zanbani Hangar'
      );
    }
  }

  public applyAircraftDesign(
    design: AircraftDesign,
    options?: { resetToRunway?: boolean }
  ): void {
    if (!this.aircraft || !this.physics || !this.flightCamera) return;
    const isExternal = this.mothershipController?.isExternallyControlled() ?? false;
    this.aircraft.rebuild(design);
    this.aircraft.resetTrails();
    this.physics.setAircraftSpec(aircraftDesignToSpec(design), !isExternal);
    this.flightCamera.setAircraftDesign(design);

    const mp = useMultiplayerStore.getState();
    this.multiplayer?.updateProfile(mp.nickname, design.colors.accent, design.id);

    if (isExternal && this.mothershipController) {
      const gearRestHeight = computeGearRestHeight(this.physics.spec);
      const out = this.mothershipController.stepExternalControl(0, gearRestHeight);
      this.physics.syncExternalTransform(
        this.floatingOrigin.toLocalPos(out.worldPos),
        out.quat,
        out.worldVel,
        this.floatingOrigin.offset,
        out.throttle,
        out.isGrounded,
        out.propRpm,
        0
      );
      const state = this.physics.getTransformState();
      this.aircraft.updateVisuals(state, state.surfaces, this.physics.getPropAngle(), 0);
      useFlightStore.getState().setTelemetry(this.physics.getTelemetry());
    } else if (options?.resetToRunway) {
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

  public applyWorldMap(map: WorldMapDefinition): void {
    if (this.disposed || !this.worldRoot || !this.physics) return;
    const clean = sanitizeWorldMap(map, this.activeMap);
    this.activeMap = clean;
    const gen = ++this.mapGeneration;

    // Tear down previous islands, props, and terrain/prop colliders
    for (const island of this.islands) {
      this.worldRoot.remove(island.lod);
      island.dispose();
    }
    this.islands = [];

    if (this.builtProps) {
      this.worldRoot.remove(this.builtProps.group);
      this.builtProps.dispose();
      this.builtProps = null;
    }

    this.physics.clearWorldColliders();
    this.physics.setHubRunway(findHubIsland(clean).runway);

    // Build procedural & async .glb islands
    const worldRoot = this.worldRoot;
    const physics = this.physics;
    this.islands = clean.islands.map((def) => {
      const built = buildIsland(def, this.activeTheme, {
        isDisposed: () => this.disposed || this.mapGeneration !== gen,
        onAsyncCollider: (col) => {
          if (!this.disposed && this.mapGeneration === gen) {
            physics.addIslandCollider(col, this.floatingOrigin.offset);
          }
        },
      });
      worldRoot.add(built.lod);
      physics.addIslandCollider(built.collider, this.floatingOrigin.offset);
      return built;
    });

    // Load and batch static .glb world props into InstancedMesh groups
    loadWorldPropsBatched(clean.props, {
      isDisposed: () => this.disposed || this.mapGeneration !== gen,
    })
      .then((builtProps) => {
        if (!builtProps) return;
        if (this.disposed || this.mapGeneration !== gen) {
          builtProps.dispose();
          return;
        }
        worldRoot.add(builtProps.group);
        this.builtProps = builtProps;
        for (const col of builtProps.colliders) {
          physics.addIslandCollider(col, this.floatingOrigin.offset);
        }
      })
      .catch((err) => {
        console.warn('[GameEngine] Failed to load world props:', err);
      });
  }

  public applyVisualTheme(theme: VisualTheme): void {
    if (this.disposed) return;
    const clean = sanitizeVisualTheme(theme, this.activeTheme);
    this.activeTheme = clean;
    const sun = computeSunDirection(clean.lighting);
    this.sunDir.set(sun.x, sun.y, sun.z).normalize();

    if (this.renderer) {
      this.renderer.toneMapping = toThreeToneMapping(clean.renderer.toneMapping);
      this.renderer.toneMappingExposure = clean.renderer.exposure;
    }

    if (this.scene) {
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.set(clean.fog.color);
      } else {
        this.scene.background = new THREE.Color(clean.fog.color);
      }
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.set(clean.fog.color);
        this.scene.fog.density = clean.fog.density;
      } else {
        this.scene.fog = new THREE.FogExp2(clean.fog.color, clean.fog.density);
      }
    }

    if (this.hemiLight) {
      this.hemiLight.color.set(clean.lighting.hemiSkyColor);
      this.hemiLight.groundColor.set(clean.lighting.hemiGroundColor);
      this.hemiLight.intensity = clean.lighting.hemiIntensity;
    }

    if (this.sunLight) {
      this.sunLight.color.set(clean.lighting.sunColor);
      this.sunLight.intensity = clean.lighting.sunIntensity;
      this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(this.sunDir, 220);
    }

    this.skyAndClouds?.applyTheme(clean, this.sunDir);
    this.ocean?.applyTheme(clean, this.sunDir);
    for (const island of this.islands) {
      island.applyTheme(clean);
    }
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
    const mothershipMesh = this.mothershipMesh!;
    const mothershipController = this.mothershipController!;
    const renderer = this.renderer!;
    const scene = this.scene!;

    // Fixed 120 Hz physics stepping synchronized with The Zanbani orbit
    const ctrl = input.sample(frameDt);
    let steps = 0;
    const gearRestHeight = computeGearRestHeight(physics.spec);
    while (this.accumulator >= FIXED_TIMESTEP && steps < 8) {
      const pose = mothershipController.advanceTime(FIXED_TIMESTEP);
      const shipLocal = this.floatingOrigin.toLocalPos(pose.position);

      if (mothershipController.isExternallyControlled()) {
        const out = mothershipController.stepExternalControl(FIXED_TIMESTEP, gearRestHeight);
        physics.updateMothershipBody(shipLocal, pose.quaternion, pose.velocity, true);
        if (out.releaseLaunch) {
          physics.setDockControlActive(false);
          physics.spawnAt(out.releaseLaunch, this.floatingOrigin.offset);
          this.snapRenderInterpolation();
          input.throttle = out.releaseLaunch.throttle;
          input.flaps = 0;
          aircraft.resetTrails();
          useMothershipStore.getState().setDockState('flying', -1);
        } else {
          physics.syncExternalTransform(
            this.floatingOrigin.toLocalPos(out.worldPos),
            out.quat,
            out.worldVel,
            this.floatingOrigin.offset,
            out.throttle,
            out.isGrounded,
            out.propRpm,
            FIXED_TIMESTEP
          );
        }
      } else {
        this.snapRenderInterpolation();
        physics.updateMothershipBody(shipLocal, pose.quaternion, pose.velocity, false);
        physics.step(ctrl, FIXED_TIMESTEP, this.floatingOrigin.offset);
      }

      this.accumulator -= FIXED_TIMESTEP;
      steps++;
    }

    // Floating origin check on player's local coordinates
    const state = physics.getTransformState();
    this.floatingOrigin.checkAndShift(state.position);

    let latestState = physics.getTransformState();
    let telemetry = physics.getTelemetry();

    // Evaluate rear hangar capture / approach guidance while flying
    let approachTelemetry = {
      active: false,
      distanceM: 0,
      closingSpeedMs: 0,
      aligned: false,
      tooFast: false,
    };
    if (!mothershipController.isExternallyControlled()) {
      const approach = mothershipController.evaluateFlightApproach(
        telemetry.worldPos,
        latestState.quaternion,
        latestState.linearVelocity,
        telemetry.isCrashed
      );
      approachTelemetry = {
        active: approach.inApproachCone,
        distanceM: approach.distanceM,
        closingSpeedMs: approach.closingSpeedMs,
        aligned: approach.aligned,
        tooFast: approach.tooFast,
      };
      if (approach.shouldCapture) {
        physics.setDockControlActive(true);
        mothershipController.startDockingFromFlight(
          telemetry.worldPos,
          latestState.quaternion,
          0
        );
        aircraft.resetTrails();
        this.multiplayer?.sendMothershipDock();
        useMothershipStore.getState().setDockState('docking', 0);
        this.showToast('Capturing into Zanbani Hangar...');
        latestState = physics.getTransformState();
        telemetry = physics.getTelemetry();
      }
    }

    // Compute continuous render-time transforms so mothership, aircraft, camera,
    // and docked remote pilots all render at the exact same instant (zero jitter).
    const renderAlpha = Math.min(1, Math.max(0, this.accumulator / FIXED_TIMESTEP));
    const renderMsPose = mothershipController.getRenderPose(this.accumulator);
    const renderMsLocalPos = this.floatingOrigin.toLocalPos(renderMsPose.position);
    mothershipMesh.update(renderMsLocalPos, renderMsPose.quaternion, frameDt);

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

    const dockPhase = mothershipController.getPhase();
    let renderPropAngle = physics.getPropAngle();
    if (mothershipController.isExternallyControlled()) {
      const extRender = mothershipController.getRenderExternalTransform(
        this.accumulator,
        gearRestHeight
      );
      const extLocal = this.floatingOrigin.toLocalPos(extRender.worldPos);
      this.interpRenderPos.set(extLocal.x, extLocal.y, extLocal.z);
      this.interpRenderQuat.set(
        extRender.quat.x,
        extRender.quat.y,
        extRender.quat.z,
        extRender.quat.w
      );
    } else {
      this.currRenderPos.set(
        latestState.position.x,
        latestState.position.y,
        latestState.position.z
      );
      this.currRenderQuat.set(
        latestState.quaternion.x,
        latestState.quaternion.y,
        latestState.quaternion.z,
        latestState.quaternion.w
      );
      if (this.hasPrevRenderState) {
        this.interpRenderPos.lerpVectors(
          this.prevRenderPos,
          this.currRenderPos,
          renderAlpha
        );
        this.interpRenderQuat.slerpQuaternions(
          this.prevRenderQuat,
          this.currRenderQuat,
          renderAlpha
        );
        renderPropAngle =
          this.prevPropAngle + (renderPropAngle - this.prevPropAngle) * renderAlpha;
      } else {
        this.interpRenderPos.copy(this.currRenderPos);
        this.interpRenderQuat.copy(this.currRenderQuat);
      }
    }

    // Update aircraft visuals & wingtip trails with interpolated render transform
    aircraft.updateVisuals(
      {
        ...latestState,
        position: {
          x: this.interpRenderPos.x,
          y: this.interpRenderPos.y,
          z: this.interpRenderPos.z,
        },
        quaternion: {
          x: this.interpRenderQuat.x,
          y: this.interpRenderQuat.y,
          z: this.interpRenderQuat.z,
          w: this.interpRenderQuat.w,
        },
      },
      latestState.surfaces,
      renderPropAngle,
      dockPhase === 'docked' || dockPhase === 'docking' ? 0 : telemetry.airspeedMs
    );

    // Update camera
    if (dockPhase === 'docking' || dockPhase === 'docked') {
      this.tmpMsLocalPos.set(renderMsLocalPos.x, renderMsLocalPos.y, renderMsLocalPos.z);
      this.tmpMsQuat.set(
        renderMsPose.quaternion.x,
        renderMsPose.quaternion.y,
        renderMsPose.quaternion.z,
        renderMsPose.quaternion.w
      );
      flightCamera.updateHangarView(
        this.interpRenderPos,
        this.tmpMsLocalPos,
        this.tmpMsQuat,
        frameDt
      );
    } else {
      flightCamera.update(
        this.interpRenderPos,
        this.interpRenderQuat,
        telemetry.airspeedMs,
        frameDt
      );
    }

    // Update remote multiplayer aircraft & emit 60 FPS projected friend/hub markers
    if (this.remoteAircraft) {
      const markers = this.remoteAircraft.update(
        nowMs,
        frameDt,
        this.floatingOrigin,
        flightCamera.camera,
        this.container.clientWidth || window.innerWidth,
        this.container.clientHeight || window.innerHeight,
        telemetry.worldPos,
        useMultiplayerStore.getState().players,
        renderMsPose,
        dockPhase !== 'flying'
      );
      publishMarkers(markers);
    }

    // Keep shadow frustum centered near the aircraft
    if (this.sunLight) {
      this.sunLight.target.position.copy(this.interpRenderPos);
      this.sunLight.position.copy(this.interpRenderPos).addScaledVector(this.sunDir, 220);
    }

    // Update sky, clouds, ocean shader, island animations, and prop animations (e.g. lighthouse beams)
    skyAndClouds.update(flightCamera.camera.position, frameDt);
    ocean.update(this.simTime, flightCamera.camera.position, this.floatingOrigin.offset);
    for (const island of this.islands) {
      island.update(frameDt);
    }
    this.builtProps?.update(frameDt);

    // Update procedural audio
    if (dockPhase === 'docked') {
      this.audio.update(0.06, 0, false);
    } else {
      this.audio.update(telemetry.throttle, telemetry.airspeedMs, telemetry.isCrashed);
    }

    // Render frame (shadow map once per frame + backdrop pre-pass for water refraction/depth)
    renderer.shadowMap.needsUpdate = true;
    ocean.renderBackdrop(renderer, scene, flightCamera.camera);
    renderer.shadowMap.needsUpdate = false;
    renderer.render(scene, flightCamera.camera);

    // Push throttled telemetry snapshot to Zustand (~25 Hz)
    this.telemetryTimer += frameDt;
    if (this.telemetryTimer >= TELEMETRY_INTERVAL_SEC) {
      this.telemetryTimer = 0;
      useFlightStore.getState().setTelemetry(telemetry);
      useMothershipStore.getState().setMothershipTelemetry(
        dockPhase,
        mothershipController.getSlot(),
        renderMsPose.position,
        renderMsPose.headingDeg,
        approachTelemetry
      );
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
    this.mapGeneration++;
    useThemeStore.getState().registerApplyCallback(() => {});
    useWorldStore.getState().registerApplyCallback(() => {});
    for (const island of this.islands) {
      this.worldRoot?.remove(island.lod);
      island.dispose();
    }
    this.islands = [];
    if (this.builtProps) {
      this.worldRoot?.remove(this.builtProps.group);
      this.builtProps.dispose();
      this.builtProps = null;
    }
    this.multiplayer?.dispose();
    this.remoteAircraft?.dispose();
    this.input?.dispose();
    this.flightCamera?.dispose();
    this.aircraft?.dispose();
    this.mothershipMesh?.dispose();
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
