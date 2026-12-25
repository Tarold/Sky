export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface ControlInput {
  /** +1 = pitch up (nose up), -1 = pitch down */
  pitch: number;
  /** +1 = roll right (right wing down), -1 = roll left */
  roll: number;
  /** +1 = yaw right (nose right), -1 = yaw left */
  yaw: number;
  /** 0..1 engine throttle */
  throttle: number;
  /** 0..1 wheel brakes */
  brakes: number;
  /** 0..1 flap deployment (0, 0.5, 1.0) */
  flaps: number;
}

export interface ControlSurfaceState {
  aileron: number;
  elevator: number;
  rudder: number;
  flaps: number;
  propRpm: number;
}

/**
 * Network-ready aircraft state snapshot for Phase 2 Colyseus synchronization.
 */
export interface PlayerTransformState {
  position: Vec3;
  quaternion: Quat;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
  throttle: number;
  surfaces: ControlSurfaceState;
}

export interface FlightTelemetry {
  airspeedMs: number;
  groundSpeedMs: number;
  altitudeMsl: number;
  altitudeAgl: number;
  verticalSpeedMs: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
  sideslipDeg: number;
  throttle: number;
  flaps: number;
  brakes: number;
  gLoad: number;
  isGrounded: boolean;
  isStalling: boolean;
  isOverspeed: boolean;
  isCrashed: boolean;
  isOnWater: boolean;
  fbwEnabled: boolean;
  windSpeedMs: number;
  windHeadingDeg: number;
  worldPos: Vec3;
}

export interface GearSpec {
  id: 'nose' | 'left' | 'right';
  localAttach: Vec3;
  restLength: number;
  stiffness: number;
  damping: number;
  maxForce: number;
  wheelRadius: number;
  steerable: boolean;
  braked: boolean;
}

export interface AircraftSpec {
  mass: number;
  wingArea: number;
  wingspan: number;
  aspectRatio: number;
  maxThrust: number;
  /** Zero-AoA lift coefficient */
  cl0: number;
  /** Lift slope (per radian) */
  clAlpha: number;
  /** Critical stall angle of attack (radians) */
  stallAngleRad: number;
  /** Parasitic drag coefficient */
  cd0: number;
  /** Oswald span efficiency factor */
  oswaldEfficiency: number;
  flapClBonus: number;
  flapCdBonus: number;
  maxSpeedMs: number;
  inertia: Vec3;
  controlAuthority: {
    pitch: number;
    roll: number;
    yaw: number;
  };
  gearSpecs: GearSpec[];
  /** Optional collider hints for parametric aircraft designs */
  fuselageLength?: number;
  fuselageRadius?: number;
}

export type WingLayout = 'high' | 'mid' | 'low' | 'biplane' | 'delta';
export type TailLayout = 'conventional' | 't-tail' | 'v-tail' | 'twin';
export type EngineType = 'prop_nose' | 'twin_prop' | 'jet_single' | 'jet_twin';
export type PartShape = 'box' | 'cylinder' | 'cone' | 'sphere';
export type PartColorSlot = 'body' | 'accent' | 'secondary' | 'glass' | 'dark' | 'custom';

export interface CustomAircraftPart {
  id: string;
  name: string;
  shape: PartShape;
  position: Vec3;
  rotationDeg: Vec3;
  scale: Vec3;
  colorSlot: PartColorSlot;
  customColor?: string;
  mirrorX: boolean;
}

export interface AircraftColors {
  body: string;
  accent: string;
  secondary: string;
  glass: string;
}

export interface AircraftAirframe {
  wingLayout: WingLayout;
  tailLayout: TailLayout;
  engineType: EngineType;
  fuselageLength: number;
  fuselageWidth: number;
  fuselageHeight: number;
  wingspan: number;
  wingChord: number;
  wingSweepDeg: number;
  wingDihedralDeg: number;
  tailSpan: number;
  tailHeight: number;
  gearHeight: number;
}

export interface AircraftFlightConfig {
  mass: number;
  maxThrust: number;
  maxSpeedMs: number;
  cl0: number;
  cd0: number;
  stallAngleDeg: number;
  pitchAuthority: number;
  rollAuthority: number;
  yawAuthority: number;
}

export interface AircraftNodeBindings {
  propeller?: string | string[];
  aileronLeft?: string | string[];
  aileronRight?: string | string[];
  flapLeft?: string | string[];
  flapRight?: string | string[];
  elevator?: string | string[];
  rudder?: string | string[];
  afterburner?: string | string[];
  liveryAccentMaterial?: string | string[];
}

export interface ProceduralAircraftVisual {
  type: 'procedural';
}

export interface GltfAircraftVisual {
  type: 'gltf';
  modelUrl: string;
  scale?: number | Vec3;
  offset?: Vec3;
  rotationDeg?: Vec3;
  nodes?: AircraftNodeBindings;
}

export type AircraftVisualConfig = ProceduralAircraftVisual | GltfAircraftVisual;

export interface AircraftAttachments {
  cockpitEyeOffset?: Vec3;
  wingtipLeft?: Vec3;
  wingtipRight?: Vec3;
}

export interface AircraftDesign {
  id: string;
  name: string;
  builtIn?: boolean;
  colors: AircraftColors;
  airframe: AircraftAirframe;
  flight: AircraftFlightConfig;
  customParts: CustomAircraftPart[];
  visual?: AircraftVisualConfig;
  attachments?: AircraftAttachments;
}

export type IslandBiome = 'hub' | 'volcano' | 'lighthouse' | 'atoll';

export interface RunwayDefinition {
  /** World-space center of runway surface */
  center: Vec3;
  /** Length along heading direction (meters) */
  length: number;
  /** Width across runway (meters) */
  width: number;
  /** Heading in radians (0 = north / -Z, PI/2 = east / +X) */
  headingRad: number;
  /** Top surface elevation above sea level (meters) */
  elevation: number;
  surface: 'paved' | 'dirt';
}

export type WorldColliderMode = 'named_collider' | 'visual_mesh' | 'none';

export interface ProceduralIslandVisual {
  type: 'procedural';
}

export interface GltfIslandVisual {
  type: 'gltf';
  modelUrl: string;
  scale?: number | Vec3;
  offset?: Vec3;
  rotationDeg?: Vec3;
  colliderMode?: WorldColliderMode;
}

export type IslandVisualConfig = ProceduralIslandVisual | GltfIslandVisual;

export interface TreeClearZone {
  id: string;
  /** World-space center (X/Z used for horizontal circular exclusion) */
  center: Vec3;
  /** Exclusion radius in meters */
  radius: number;
}

export interface IslandDefinition {
  id: string;
  name: string;
  biome: IslandBiome;
  position: Vec3;
  radius: number;
  peakHeight: number;
  seed: number;
  color: string;
  runway?: RunwayDefinition;
  visual?: IslandVisualConfig;
  /** When false, skips auto-generated procedural trees and biome details (default true) */
  proceduralDetails?: boolean;
  /** Multiplier for procedural tree count on this island (0 = none, 1 = default, up to 4) */
  treeDensity?: number;
  /** Circular zones on this island where procedural trees will not spawn */
  treeClearZones?: TreeClearZone[];
}

export interface IslandColliderData {
  id: string;
  position: Vec3;
  vertices: Float32Array;
  indices: Uint32Array;
  runway?: RunwayDefinition;
}

export type CameraMode = 'chase' | 'cockpit' | 'orbit';

export interface ClientTransformPayload {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  avx: number;
  avy: number;
  avz: number;
  throttle: number;
  aileron: number;
  elevator: number;
  rudder: number;
  flaps: number;
  propRpm: number;
  isGrounded: boolean;
  isCrashed: boolean;
  seq: number;
  clientTime: number;
}

export interface RemotePlayerInfo {
  sessionId: string;
  nickname: string;
  color: string;
  aircraftId: string;
  dockedSlot: number;
  isGrounded: boolean;
  isCrashed: boolean;
  nearestIsland: string;
  worldPos: Vec3;
  inAoi: boolean;
}

export interface RadioMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  channel: 'global' | 'system';
  text: string;
  timestamp: number;
}

export interface SpawnAtPayload {
  position: Vec3;
  quaternion: Quat;
  linearVelocity: Vec3;
  throttle: number;
  reason: 'join_friend' | 'hub_runway' | 'air_start' | 'mothership_approach' | 'mothership_launch';
  targetNickname?: string;
}

export interface MothershipDockPayload {
  preferredSlot?: number;
}

export interface MothershipSlotAssignedPayload {
  slot: number;
}

export type MultiplayerStatus = 'disconnected' | 'connecting' | 'connected' | 'offline';

export interface AoiEnterPayload {
  sessionId: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  avx: number;
  avy: number;
  avz: number;
  throttle: number;
  aileron: number;
  elevator: number;
  rudder: number;
  flaps: number;
  propRpm: number;
  isGrounded: boolean;
  isCrashed: boolean;
  serverTime: number;
}

export interface AoiLeavePayload {
  sessionId: string;
}
