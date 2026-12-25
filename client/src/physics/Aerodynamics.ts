import { SEA_LEVEL_DENSITY } from '@sky/shared';
import type { AircraftSpec, ControlInput, Quat, Vec3 } from '@sky/shared';

export interface AeroState {
  worldPos: Vec3;
  quaternion: Quat;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
  timeSec: number;
}

export interface AeroResult {
  worldForce: Vec3;
  worldTorque: Vec3;
  airspeedMs: number;
  aoaRad: number;
  aoaDeg: number;
  sideslipRad: number;
  sideslipDeg: number;
  isStalling: boolean;
  liftForceN: number;
  dragForceN: number;
  thrustForceN: number;
  gLoad: number;
  dynamicPressure: number;
}

function quatRotateVec(q: Quat, v: Vec3): Vec3 {
  const x = v.x;
  const y = v.y;
  const z = v.z;
  const qx = q.x;
  const qy = q.y;
  const qz = q.z;
  const qw = q.w;

  const ix = qw * x + qy * z - qz * y;
  const iy = qw * y + qz * x - qx * z;
  const iz = qw * z + qx * y - qy * x;
  const iw = -qx * x - qy * y - qz * z;

  return {
    x: ix * qw + iw * -qx + iy * -qz - iz * -qy,
    y: iy * qw + iw * -qy + iz * -qx - ix * -qz,
    z: iz * qw + iw * -qz + ix * -qy - iy * -qx,
  };
}

function quatInvRotateVec(q: Quat, v: Vec3): Vec3 {
  return quatRotateVec({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Exponential ISA approximation for air density (kg/m^3) vs altitude (m MSL).
 */
export function computeAirDensity(altitudeM: number): number {
  const h = Math.max(0, altitudeM);
  return SEA_LEVEL_DENSITY * Math.exp(-h / 8500);
}

/**
 * Smooth prevailing ocean breeze + gentle low-frequency turbulence.
 */
export function computeWindVelocity(worldPos: Vec3, timeSec: number): Vec3 {
  const altitudeFactor = clamp((worldPos.y - 5) / 120, 0.15, 1.0);
  // Prevailing light breeze roughly from the west-northwest (~280 deg)
  const baseX = 3.2;
  const baseZ = 1.1;

  // Low-frequency spatial/temporal gusts
  const gustX =
    Math.sin(timeSec * 0.23 + worldPos.x * 0.0012 + worldPos.z * 0.0007) * 1.4 +
    Math.sin(timeSec * 0.67 + worldPos.y * 0.015) * 0.45;
  const gustZ =
    Math.cos(timeSec * 0.19 + worldPos.z * 0.0011 - worldPos.x * 0.0008) * 1.2 +
    Math.sin(timeSec * 0.59 + worldPos.x * 0.003) * 0.35;
  const thermalY =
    Math.sin(timeSec * 0.31 + worldPos.x * 0.002 + worldPos.z * 0.002) * 0.35;

  return {
    x: (baseX + gustX) * altitudeFactor,
    y: thermalY * altitudeFactor,
    z: (baseZ + gustZ) * altitudeFactor,
  };
}

/**
 * Computes lift and drag coefficients including stall curve, flaps, and ground effect.
 */
export function computeLiftDragCoefficients(
  aoaRad: number,
  flaps: number,
  spec: AircraftSpec,
  heightAgl: number
): { cl: number; cd: number; isStalling: boolean } {
  const clampedFlaps = clamp(flaps, 0, 1);
  const absAoa = Math.abs(aoaRad);
  const stallAngle = spec.stallAngleRad - clampedFlaps * 0.035; // flaps stall slightly earlier
  const isStalling = absAoa > stallAngle;

  // Ground effect when within 1 wingspan of the surface
  const geRatio = clamp(1 - Math.max(0, heightAgl) / spec.wingspan, 0, 1);
  const geLiftMult = 1 + 0.12 * geRatio * geRatio;
  const geInducedDragMult = 1 - 0.45 * geRatio * geRatio;

  const baseCl = spec.cl0 + clampedFlaps * spec.flapClBonus;
  let cl: number;

  if (!isStalling) {
    cl = baseCl + spec.clAlpha * aoaRad;
  } else {
    // Post-stall smooth drop-off into flat-plate sin(2 * aoa) behavior
    const sign = Math.sign(aoaRad) || 1;
    const peakCl = baseCl + spec.clAlpha * stallAngle * sign;
    const flatPlateCl = 1.15 * Math.sin(2 * aoaRad);
    const blendT = clamp((absAoa - stallAngle) / (0.28), 0, 1);
    const smoothT = blendT * blendT * (3 - 2 * blendT);
    cl = peakCl * (1 - smoothT) + flatPlateCl * smoothT;
  }

  cl *= geLiftMult;

  // Parasitic + flap + induced + stall separation drag
  const kInduced = 1 / (Math.PI * spec.aspectRatio * spec.oswaldEfficiency);
  const inducedDrag = kInduced * cl * cl * geInducedDragMult;
  let cd = spec.cd0 + clampedFlaps * spec.flapCdBonus + inducedDrag;
  if (isStalling) {
    const sinA = Math.sin(absAoa);
    const flatPlateCd = 0.08 + 1.55 * sinA * sinA + clampedFlaps * spec.flapCdBonus;
    const blendT = clamp((absAoa - stallAngle) / 0.22, 0, 1);
    const smoothT = blendT * blendT * (3 - 2 * blendT);
    cd = cd * (1 - smoothT) + flatPlateCd * smoothT;
  }

  return { cl, cd, isStalling };
}

/**
 * Full 6-DOF aerodynamic forces & torques in world space.
 * Right-handed local frame: forward = -Z, right = +X, up = +Y.
 * Pitch up = +X torque, Roll right = -Z torque, Yaw right = -Y torque.
 */
export function computeAeroForcesAndTorques(
  state: AeroState,
  input: ControlInput,
  spec: AircraftSpec,
  wind: Vec3,
  heightAgl: number
): AeroResult {
  const rho = computeAirDensity(state.worldPos.y);
  const densityRatio = rho / SEA_LEVEL_DENSITY;

  // Air-relative velocity in world frame and body-local frame
  const vAirWorld: Vec3 = {
    x: state.linearVelocity.x - wind.x,
    y: state.linearVelocity.y - wind.y,
    z: state.linearVelocity.z - wind.z,
  };
  const vLocal = quatInvRotateVec(state.quaternion, vAirWorld);
  const omegaLocal = quatInvRotateVec(state.quaternion, state.angularVelocity);

  const airspeedSq = vLocal.x * vLocal.x + vLocal.y * vLocal.y + vLocal.z * vLocal.z;
  const airspeedMs = Math.sqrt(airspeedSq);
  const forwardSpeed = Math.max(0.1, -vLocal.z);

  const aoaRad = Math.atan2(-vLocal.y, forwardSpeed);
  const sideslipRad = Math.atan2(vLocal.x, forwardSpeed);

  const q = 0.5 * rho * airspeedSq;
  const { cl, cd, isStalling } = computeLiftDragCoefficients(aoaRad, input.flaps, spec, heightAgl);

  const liftMag = q * spec.wingArea * cl;
  const dragMag = q * spec.wingArea * cd;

  // Airflow direction in local frame
  let fx = 0;
  let fy = 0;
  let fz = 0;

  if (airspeedMs > 0.25) {
    const invV = 1 / airspeedMs;
    const dx = vLocal.x * invV;
    const dy = vLocal.y * invV;
    const dz = vLocal.z * invV;

    // Drag opposes relative air velocity
    fx -= dx * dragMag;
    fy -= dy * dragMag;
    fz -= dz * dragMag;

    // Lift direction = cross(right=(1,0,0), vDir) = (0, -dz, dy)
    let lx = 0;
    let ly = -dz;
    let lz = dy;
    const lLen = Math.hypot(ly, lz);
    if (lLen > 1e-4) {
      ly /= lLen;
      lz /= lLen;
    } else {
      ly = 1;
      lz = 0;
    }
    fx += lx * liftMag;
    fy += ly * liftMag;
    fz += lz * liftMag;

    // Lateral fuselage / vertical stabilizer side force opposing sideslip
    const sideForce = -q * spec.wingArea * 0.42 * sideslipRad;
    fx += sideForce;
  }

  // Propeller thrust along local -Z with mild airspeed falloff & density scaling
  const throttle = clamp(input.throttle, 0, 1);
  const speedFalloff = clamp(1 - Math.max(0, airspeedMs) / (spec.maxSpeedMs * 1.45), 0.22, 1.0);
  const thrustMag = throttle * spec.maxThrust * densityRatio * speedFalloff;
  fz -= thrustMag;

  // Local aerodynamic control torques (scale with dynamic pressure + propwash floor)
  const effectiveQ = Math.min(q, 3800);
  const propwash = 110 + throttle * 320;
  const authorityFactor = clamp((effectiveQ + propwash) / 1400, 0.08, 2.2);

  const pitchInput = clamp(input.pitch, -1, 1);
  const rollInput = clamp(input.roll, -1, 1);
  const yawInput = clamp(input.yaw, -1, 1);

  // Right-hand axes: pitch up = +X, roll right = -Z, yaw right = -Y
  let tx = pitchInput * spec.controlAuthority.pitch * authorityFactor;
  let ty = -yawInput * spec.controlAuthority.yaw * authorityFactor;
  let tz = -rollInput * spec.controlAuthority.roll * authorityFactor;

  // Inertia ratios relative to baseline trainer (1.0 for DEFAULT_AIRCRAFT_SPEC)
  const ixRatio = clamp(spec.inertia.x / 1650, 0.4, 4.0);
  const iyRatio = clamp(spec.inertia.y / 2650, 0.4, 4.0);
  const izRatio = clamp(spec.inertia.z / 1400, 0.4, 4.0);

  // Static aerodynamic stability (gentle restoring moments)
  const stabFactor = clamp(q / 1400, 0, 2.2);
  const cruiseTrimAlpha = 0.015; // slight nose-up trim for smooth level flight at cruise
  tx += -2100 * ixRatio * (aoaRad - cruiseTrimAlpha) * stabFactor; // Pitch static stability
  ty += -2400 * iyRatio * sideslipRad * stabFactor; // Weathercock yaw stability
  tz += 1550 * izRatio * sideslipRad * stabFactor; // Dihedral roll stability

  // Stall wing-drop & incipient spin tendency
  if (isStalling && airspeedMs > 12) {
    const stallExcess = clamp((Math.abs(aoaRad) - spec.stallAngleRad) / 0.25, 0, 1);
    // Natural nose-drop pitching moment helps recovery
    tx += -2400 * ixRatio * stallExcess * Math.sign(aoaRad) * stabFactor;
    // Asymmetric wing drop aggravated by sideslip or yaw/roll input
    const spinTrigger = sideslipRad * 3.0 + rollInput * 0.45 + yawInput * 0.35;
    tz += -1600 * izRatio * stallExcess * (spinTrigger || 0.28) * stabFactor;
    ty += -750 * iyRatio * stallExcess * spinTrigger * stabFactor;
  }

  // Rotational aerodynamic damping (opposes local angular velocity)
  const dampScale = clamp((q + 220) / 1100, 0.2, 2.6);
  tx += -omegaLocal.x * 4200 * ixRatio * dampScale;
  ty += -omegaLocal.y * 3800 * iyRatio * dampScale;
  tz += -omegaLocal.z * 3000 * izRatio * dampScale;

  // Rotate local forces & torques into world space
  const worldForce = quatRotateVec(state.quaternion, { x: fx, y: fy, z: fz });
  const worldTorque = quatRotateVec(state.quaternion, { x: tx, y: ty, z: tz });

  const gLoad = fy / (spec.mass * 9.81);

  return {
    worldForce,
    worldTorque,
    airspeedMs,
    aoaRad,
    aoaDeg: (aoaRad * 180) / Math.PI,
    sideslipRad,
    sideslipDeg: (sideslipRad * 180) / Math.PI,
    isStalling,
    liftForceN: liftMag,
    dragForceN: dragMag,
    thrustForceN: thrustMag,
    gLoad,
    dynamicPressure: q,
  };
}
