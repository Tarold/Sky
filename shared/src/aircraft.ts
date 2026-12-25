import { GRAVITY, SEA_LEVEL_DENSITY } from './constants';
import type {
  AircraftAirframe,
  AircraftDesign,
  AircraftFlightConfig,
  AircraftSpec,
  CustomAircraftPart,
  EngineType,
  GearSpec,
  PartColorSlot,
  PartShape,
  TailLayout,
  WingLayout,
} from './types';

export const MAX_CUSTOM_PARTS = 24;
export const MAX_AIRCRAFT_NAME_LENGTH = 28;
export const MAX_AIRCRAFT_DESIGN_JSON_LENGTH = 6144;

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const VALID_WING_LAYOUTS: readonly WingLayout[] = ['high', 'mid', 'low', 'biplane', 'delta'];
const VALID_TAIL_LAYOUTS: readonly TailLayout[] = ['conventional', 't-tail', 'v-tail', 'twin'];
const VALID_ENGINE_TYPES: readonly EngineType[] = ['prop_nose', 'twin_prop', 'jet_single', 'jet_twin'];
const VALID_PART_SHAPES: readonly PartShape[] = ['box', 'cylinder', 'cone', 'sphere'];
const VALID_COLOR_SLOTS: readonly PartColorSlot[] = [
  'body',
  'accent',
  'secondary',
  'glass',
  'dark',
  'custom',
];

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function clampNum(raw: unknown, fallback: number, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, raw));
}

function sanitizeHex(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && HEX_COLOR_REGEX.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return fallback;
}

function sanitizeText(raw: unknown, fallback: string, maxLen: number): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(CONTROL_CHAR_REGEX, '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

export const BUILTIN_AIRCRAFT_DESIGNS: AircraftDesign[] = [
  {
    id: 'horizon-bush',
    name: 'Horizon Bush',
    builtIn: true,
    colors: {
      body: '#f8fafc',
      accent: '#f97316',
      secondary: '#1e3a5f',
      glass: '#7dd3fc',
    },
    airframe: {
      wingLayout: 'high',
      tailLayout: 'conventional',
      engineType: 'prop_nose',
      fuselageLength: 7.6,
      fuselageWidth: 1.18,
      fuselageHeight: 1.12,
      wingspan: 11.0,
      wingChord: 1.48,
      wingSweepDeg: 0,
      wingDihedralDeg: 1,
      tailSpan: 3.5,
      tailHeight: 1.45,
      gearHeight: 0.95,
    },
    flight: {
      mass: 1100,
      maxThrust: 6400,
      maxSpeedMs: 115,
      cl0: 0.28,
      cd0: 0.028,
      stallAngleDeg: 16,
      pitchAuthority: 3400,
      rollAuthority: 3400,
      yawAuthority: 1900,
    },
    customParts: [],
  },
  {
    id: 'sky-viper',
    name: 'Sky Viper Jet',
    builtIn: true,
    colors: {
      body: '#e2e8f0',
      accent: '#38bdf8',
      secondary: '#0f172a',
      glass: '#bae6fd',
    },
    airframe: {
      wingLayout: 'low',
      tailLayout: 'twin',
      engineType: 'jet_single',
      fuselageLength: 10.6,
      fuselageWidth: 1.15,
      fuselageHeight: 1.0,
      wingspan: 9.4,
      wingChord: 2.1,
      wingSweepDeg: 28,
      wingDihedralDeg: -1,
      tailSpan: 4.1,
      tailHeight: 1.75,
      gearHeight: 0.92,
    },
    flight: {
      mass: 2400,
      maxThrust: 24000,
      maxSpeedMs: 215,
      cl0: 0.18,
      cd0: 0.019,
      stallAngleDeg: 19,
      pitchAuthority: 6800,
      rollAuthority: 8200,
      yawAuthority: 3400,
    },
    customParts: [],
  },
  {
    id: 'crimson-biplane',
    name: 'Crimson Biplane',
    builtIn: true,
    colors: {
      body: '#fef3c7',
      accent: '#ef4444',
      secondary: '#7f1d1d',
      glass: '#7dd3fc',
    },
    airframe: {
      wingLayout: 'biplane',
      tailLayout: 'conventional',
      engineType: 'prop_nose',
      fuselageLength: 6.4,
      fuselageWidth: 1.02,
      fuselageHeight: 1.02,
      wingspan: 8.8,
      wingChord: 1.25,
      wingSweepDeg: 2,
      wingDihedralDeg: 3,
      tailSpan: 3.1,
      tailHeight: 1.35,
      gearHeight: 0.95,
    },
    flight: {
      mass: 780,
      maxThrust: 5400,
      maxSpeedMs: 92,
      cl0: 0.36,
      cd0: 0.036,
      stallAngleDeg: 18,
      pitchAuthority: 3600,
      rollAuthority: 4600,
      yawAuthority: 2400,
    },
    customParts: [],
  },
  {
    id: 'pacific-twin',
    name: 'Pacific Twin',
    builtIn: true,
    colors: {
      body: '#f8fafc',
      accent: '#14b8a6',
      secondary: '#115e59',
      glass: '#99f6e4',
    },
    airframe: {
      wingLayout: 'high',
      tailLayout: 't-tail',
      engineType: 'twin_prop',
      fuselageLength: 10.2,
      fuselageWidth: 1.65,
      fuselageHeight: 1.55,
      wingspan: 15.8,
      wingChord: 1.85,
      wingSweepDeg: 2,
      wingDihedralDeg: 2,
      tailSpan: 4.8,
      tailHeight: 2.1,
      gearHeight: 1.15,
    },
    flight: {
      mass: 2950,
      maxThrust: 13800,
      maxSpeedMs: 128,
      cl0: 0.32,
      cd0: 0.032,
      stallAngleDeg: 15,
      pitchAuthority: 5400,
      rollAuthority: 4800,
      yawAuthority: 3400,
    },
    customParts: [],
  },
];

export const DEFAULT_AIRCRAFT_DESIGN: AircraftDesign = BUILTIN_AIRCRAFT_DESIGNS[0];

export function cloneAircraftDesign(design: AircraftDesign): AircraftDesign {
  return {
    ...design,
    colors: { ...design.colors },
    airframe: { ...design.airframe },
    flight: { ...design.flight },
    customParts: design.customParts.map((p) => ({
      ...p,
      position: { ...p.position },
      rotationDeg: { ...p.rotationDeg },
      scale: { ...p.scale },
    })),
  };
}

function sanitizeCustomPart(raw: unknown, index: number): CustomAircraftPart | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const shape = VALID_PART_SHAPES.includes(p.shape as PartShape)
    ? (p.shape as PartShape)
    : 'box';
  const colorSlot = VALID_COLOR_SLOTS.includes(p.colorSlot as PartColorSlot)
    ? (p.colorSlot as PartColorSlot)
    : 'accent';
  const pos = (p.position ?? {}) as Record<string, unknown>;
  const rot = (p.rotationDeg ?? {}) as Record<string, unknown>;
  const scl = (p.scale ?? {}) as Record<string, unknown>;

  const part: CustomAircraftPart = {
    id: sanitizeText(p.id, `part-${index + 1}`, 32),
    name: sanitizeText(p.name, `Part ${index + 1}`, 24),
    shape,
    position: {
      x: clampNum(pos.x, 0, -15, 15),
      y: clampNum(pos.y, 0, -15, 15),
      z: clampNum(pos.z, 0, -15, 15),
    },
    rotationDeg: {
      x: clampNum(rot.x, 0, -180, 180),
      y: clampNum(rot.y, 0, -180, 180),
      z: clampNum(rot.z, 0, -180, 180),
    },
    scale: {
      x: clampNum(scl.x, 0.6, 0.05, 12),
      y: clampNum(scl.y, 0.6, 0.05, 12),
      z: clampNum(scl.z, 1.0, 0.05, 12),
    },
    colorSlot,
    mirrorX: Boolean(p.mirrorX),
  };

  if (colorSlot === 'custom' || typeof p.customColor === 'string') {
    part.customColor = sanitizeHex(p.customColor, '#f59e0b');
  }
  return part;
}

export function sanitizeAircraftDesign(
  raw: unknown,
  fallback: AircraftDesign = DEFAULT_AIRCRAFT_DESIGN
): AircraftDesign {
  const base = cloneAircraftDesign(fallback);
  if (!raw || typeof raw !== 'object') return base;

  const r = raw as Record<string, unknown>;
  const colors = (r.colors ?? {}) as Record<string, unknown>;
  const airframe = (r.airframe ?? {}) as Record<string, unknown>;
  const flight = (r.flight ?? {}) as Record<string, unknown>;
  const rawParts = Array.isArray(r.customParts) ? r.customParts : [];

  const customParts: CustomAircraftPart[] = [];
  for (let i = 0; i < Math.min(rawParts.length, MAX_CUSTOM_PARTS); i++) {
    const clean = sanitizeCustomPart(rawParts[i], i);
    if (clean) customParts.push(clean);
  }

  return {
    id: sanitizeText(r.id, base.id, 40),
    name: sanitizeText(r.name, base.name, MAX_AIRCRAFT_NAME_LENGTH),
    ...(r.builtIn === true ? { builtIn: true } : {}),
    colors: {
      body: sanitizeHex(colors.body, base.colors.body),
      accent: sanitizeHex(colors.accent, base.colors.accent),
      secondary: sanitizeHex(colors.secondary, base.colors.secondary),
      glass: sanitizeHex(colors.glass, base.colors.glass),
    },
    airframe: {
      wingLayout: VALID_WING_LAYOUTS.includes(airframe.wingLayout as WingLayout)
        ? (airframe.wingLayout as WingLayout)
        : base.airframe.wingLayout,
      tailLayout: VALID_TAIL_LAYOUTS.includes(airframe.tailLayout as TailLayout)
        ? (airframe.tailLayout as TailLayout)
        : base.airframe.tailLayout,
      engineType: VALID_ENGINE_TYPES.includes(airframe.engineType as EngineType)
        ? (airframe.engineType as EngineType)
        : base.airframe.engineType,
      fuselageLength: clampNum(airframe.fuselageLength, base.airframe.fuselageLength, 4.5, 14),
      fuselageWidth: clampNum(airframe.fuselageWidth, base.airframe.fuselageWidth, 0.7, 2.4),
      fuselageHeight: clampNum(airframe.fuselageHeight, base.airframe.fuselageHeight, 0.7, 2.2),
      wingspan: clampNum(airframe.wingspan, base.airframe.wingspan, 6, 22),
      wingChord: clampNum(airframe.wingChord, base.airframe.wingChord, 1, 3.8),
      wingSweepDeg: clampNum(airframe.wingSweepDeg, base.airframe.wingSweepDeg, -10, 45),
      wingDihedralDeg: clampNum(airframe.wingDihedralDeg, base.airframe.wingDihedralDeg, -8, 12),
      tailSpan: clampNum(airframe.tailSpan, base.airframe.tailSpan, 2, 7),
      tailHeight: clampNum(airframe.tailHeight, base.airframe.tailHeight, 0.8, 3.2),
      gearHeight: clampNum(airframe.gearHeight, base.airframe.gearHeight, 0.6, 2.0),
    },
    flight: {
      mass: clampNum(flight.mass, base.flight.mass, 450, 6000),
      maxThrust: clampNum(flight.maxThrust, base.flight.maxThrust, 2500, 45000),
      maxSpeedMs: clampNum(flight.maxSpeedMs, base.flight.maxSpeedMs, 65, 260),
      cl0: clampNum(flight.cl0, base.flight.cl0, 0.15, 0.65),
      cd0: clampNum(flight.cd0, base.flight.cd0, 0.014, 0.065),
      stallAngleDeg: clampNum(flight.stallAngleDeg, base.flight.stallAngleDeg, 11, 24),
      pitchAuthority: clampNum(flight.pitchAuthority, base.flight.pitchAuthority, 800, 14000),
      rollAuthority: clampNum(flight.rollAuthority, base.flight.rollAuthority, 800, 14000),
      yawAuthority: clampNum(flight.yawAuthority, base.flight.yawAuthority, 800, 14000),
    },
    customParts,
  };
}

export function serializeAircraftDesign(design: AircraftDesign): string {
  const clean = sanitizeAircraftDesign(design);
  return JSON.stringify(clean);
}

export function parseAircraftDesignJson(raw: unknown): AircraftDesign | null {
  if (typeof raw !== 'string') return null;
  if (raw.length === 0 || raw.length > MAX_AIRCRAFT_DESIGN_JSON_LENGTH) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return sanitizeAircraftDesign(parsed);
  } catch {
    return null;
  }
}

export function computeWingArea(airframe: AircraftAirframe): number {
  const layoutFactor =
    airframe.wingLayout === 'biplane' ? 1.55 : airframe.wingLayout === 'delta' ? 1.35 : 1.0;
  return airframe.wingspan * airframe.wingChord * layoutFactor;
}

export function computeGearSpecs(airframe: AircraftAirframe, mass: number): GearSpec[] {
  const halfLen = airframe.fuselageLength * 0.5;
  const attachY = -airframe.fuselageHeight * 0.46;
  const noseZ = -halfLen * 0.54;
  const mainZ = Math.max(0.22, halfLen * 0.06);
  const mainX = clamp(
    Math.max(airframe.fuselageWidth * 0.85, airframe.wingspan * 0.123),
    0.95,
    3.2
  );
  const restLen = airframe.gearHeight + 0.11;
  const mainRestLen = Math.max(0.55, airframe.gearHeight - 0.01);
  const massScale = clamp(mass / 1100, 0.45, 5.5);

  return [
    {
      id: 'nose',
      localAttach: { x: 0, y: attachY, z: noseZ },
      restLength: restLen,
      stiffness: Math.round(24000 * massScale),
      damping: Math.round(4200 * massScale),
      maxForce: Math.round(32000 * massScale),
      wheelRadius: clamp(0.2 + airframe.gearHeight * 0.04, 0.18, 0.36),
      steerable: true,
      braked: false,
    },
    {
      id: 'left',
      localAttach: { x: -mainX, y: attachY, z: mainZ },
      restLength: mainRestLen,
      stiffness: Math.round(34000 * massScale),
      damping: Math.round(5200 * massScale),
      maxForce: Math.round(40000 * massScale),
      wheelRadius: clamp(0.24 + airframe.gearHeight * 0.06, 0.22, 0.44),
      steerable: false,
      braked: true,
    },
    {
      id: 'right',
      localAttach: { x: mainX, y: attachY, z: mainZ },
      restLength: mainRestLen,
      stiffness: Math.round(34000 * massScale),
      damping: Math.round(5200 * massScale),
      maxForce: Math.round(40000 * massScale),
      wheelRadius: clamp(0.24 + airframe.gearHeight * 0.06, 0.22, 0.44),
      steerable: false,
      braked: true,
    },
  ];
}

export function aircraftDesignToSpec(design: AircraftDesign): AircraftSpec {
  const clean = sanitizeAircraftDesign(design);
  const { airframe, flight } = clean;

  const wingArea = computeWingArea(airframe);
  const aspectRatio = (airframe.wingspan * airframe.wingspan) / Math.max(1, wingArea);

  const massRatio = flight.mass / 1100;
  const lenRatio = airframe.fuselageLength / 7.6;
  const spanRatio = airframe.wingspan / 11.0;

  const ix = Math.round(clamp(1650 * massRatio * lenRatio * lenRatio, 500, 18000));
  const iy = Math.round(clamp(2650 * massRatio * ((lenRatio * lenRatio + spanRatio * spanRatio) * 0.5), 800, 26000));
  const iz = Math.round(clamp(1400 * massRatio * spanRatio * spanRatio, 450, 16000));

  const clAlpha = airframe.wingLayout === 'delta' ? 3.9 : airframe.wingLayout === 'biplane' ? 4.4 : 4.8;
  const oswaldEfficiency =
    airframe.wingLayout === 'biplane' ? 0.72 : airframe.wingLayout === 'delta' ? 0.76 : 0.82;

  return {
    mass: flight.mass,
    wingArea,
    wingspan: airframe.wingspan,
    aspectRatio,
    maxThrust: flight.maxThrust,
    cl0: flight.cl0,
    clAlpha,
    stallAngleRad: (flight.stallAngleDeg * Math.PI) / 180,
    cd0: flight.cd0,
    oswaldEfficiency,
    flapClBonus: airframe.wingLayout === 'delta' ? 0.25 : 0.45,
    flapCdBonus: 0.045,
    maxSpeedMs: flight.maxSpeedMs,
    inertia: { x: ix, y: iy, z: iz },
    controlAuthority: {
      pitch: flight.pitchAuthority,
      roll: flight.rollAuthority,
      yaw: flight.yawAuthority,
    },
    gearSpecs: computeGearSpecs(airframe, flight.mass),
    fuselageLength: airframe.fuselageLength,
    fuselageRadius: Math.max(airframe.fuselageWidth, airframe.fuselageHeight) * 0.48,
  };
}

export function computeAutoBalancedFlight(airframe: AircraftAirframe): AircraftFlightConfig {
  const volume = airframe.fuselageLength * airframe.fuselageWidth * airframe.fuselageHeight;
  const wingArea = computeWingArea(airframe);
  const isJet = airframe.engineType === 'jet_single' || airframe.engineType === 'jet_twin';
  const isTwin = airframe.engineType === 'twin_prop' || airframe.engineType === 'jet_twin';

  const densityFactor = isJet ? 135 : 72;
  const mass = Math.round(
    clamp(volume * densityFactor + wingArea * 22 + (isTwin ? 260 : 0), 450, 6000) / 10
  ) * 10;

  let twr = 0.58;
  if (airframe.engineType === 'twin_prop') twr = 0.5;
  if (airframe.engineType === 'jet_single') twr = 0.96;
  if (airframe.engineType === 'jet_twin') twr = 1.12;
  const maxThrust = Math.round(clamp(mass * GRAVITY * twr, 2500, 45000) / 100) * 100;

  const baseSpeed =
    airframe.engineType === 'jet_twin'
      ? 230
      : airframe.engineType === 'jet_single'
      ? 205
      : airframe.engineType === 'twin_prop'
      ? 125
      : airframe.wingLayout === 'biplane'
      ? 92
      : 112;
  const sweepBonus = Math.max(0, airframe.wingSweepDeg) * 0.65;
  const maxSpeedMs = Math.round(clamp(baseSpeed + sweepBonus, 65, 260));

  const cl0 =
    airframe.wingLayout === 'biplane'
      ? 0.36
      : airframe.wingLayout === 'delta'
      ? 0.19
      : airframe.wingLayout === 'high'
      ? 0.3
      : isJet
      ? 0.2
      : 0.26;

  const cd0 =
    airframe.wingLayout === 'biplane'
      ? 0.036
      : isJet
      ? 0.02
      : airframe.engineType === 'twin_prop'
      ? 0.032
      : 0.028;

  const stallAngleDeg = airframe.wingLayout === 'delta' ? 21 : isJet ? 18 : 16;

  const massRatio = mass / 1100;
  const agility = airframe.wingLayout === 'biplane' ? 1.35 : isJet ? 1.25 : 1.0;
  const pitchAuthority = Math.round(clamp(3400 * massRatio * agility, 800, 14000) / 100) * 100;
  const rollAuthority = Math.round(clamp(3400 * massRatio * agility * (11 / airframe.wingspan), 800, 14000) / 100) * 100;
  const yawAuthority = Math.round(clamp(1900 * massRatio * (airframe.tailHeight / 1.45), 800, 14000) / 100) * 100;

  return {
    mass,
    maxThrust,
    maxSpeedMs,
    cl0: Number(cl0.toFixed(2)),
    cd0: Number(cd0.toFixed(3)),
    stallAngleDeg,
    pitchAuthority,
    rollAuthority,
    yawAuthority,
  };
}

export interface EstimatedFlightMetrics {
  wingAreaM2: number;
  wingLoadingKgM2: number;
  thrustToWeight: number;
  stallSpeedKts: number;
  cruiseSpeedKts: number;
  maxSpeedKts: number;
}

export function estimateFlightMetrics(design: AircraftDesign): EstimatedFlightMetrics {
  const spec = aircraftDesignToSpec(design);
  const weightN = spec.mass * GRAVITY;
  const clMax = spec.cl0 + spec.clAlpha * spec.stallAngleRad;
  const stallMs = Math.sqrt((2 * weightN) / Math.max(0.1, SEA_LEVEL_DENSITY * spec.wingArea * clMax));
  const cruiseMs = spec.maxSpeedMs * 0.62;
  const msToKts = 1.94384;

  return {
    wingAreaM2: spec.wingArea,
    wingLoadingKgM2: spec.mass / Math.max(0.1, spec.wingArea),
    thrustToWeight: spec.maxThrust / Math.max(1, weightN),
    stallSpeedKts: stallMs * msToKts,
    cruiseSpeedKts: cruiseMs * msToKts,
    maxSpeedKts: spec.maxSpeedMs * msToKts,
  };
}
