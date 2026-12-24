import { INTERPOLATION_DELAY_MS, MAX_EXTRAPOLATION_MS } from '@sky/shared';
import type { ControlSurfaceState, PlayerTransformState, Quat, Vec3 } from '@sky/shared';

export interface RemoteTransformSnapshot {
  position: Vec3;
  quaternion: Quat;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
  throttle: number;
  surfaces: ControlSurfaceState;
  serverTimeMs: number;
  receivedAtMs: number;
}

const MAX_BUFFER_SIZE = 12;
const TELEPORT_SNAP_DISTANCE_M = 150;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t),
  };
}

function hermite(p0: number, v0: number, p1: number, v1: number, t: number, dt: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return h00 * p0 + h10 * (v0 * dt) + h01 * p1 + h11 * (v1 * dt);
}

function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len < 1e-8) return { x: 0, y: 0, z: 0, w: 1 };
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;

  let dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  if (dot > 0.9995) {
    return normalizeQuat({
      x: lerp(a.x, bx, t),
      y: lerp(a.y, by, t),
      z: lerp(a.z, bz, t),
      w: lerp(a.w, bw, t),
    });
  }

  const theta0 = Math.acos(Math.min(1, Math.max(-1, dot)));
  const theta = theta0 * t;
  const sinTheta = Math.sin(theta);
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.cos(theta) - (dot * sinTheta) / sinTheta0;
  const s1 = sinTheta / sinTheta0;

  return normalizeQuat({
    x: s0 * a.x + s1 * bx,
    y: s0 * a.y + s1 * by,
    z: s0 * a.z + s1 * bz,
    w: s0 * a.w + s1 * bw,
  });
}

function integrateQuat(q: Quat, angVel: Vec3, dt: number): Quat {
  const speed = Math.hypot(angVel.x, angVel.y, angVel.z);
  if (speed < 1e-6 || dt <= 0) return q;
  const halfAngle = speed * dt * 0.5;
  const s = Math.sin(halfAngle) / speed;
  const dq: Quat = {
    x: angVel.x * s,
    y: angVel.y * s,
    z: angVel.z * s,
    w: Math.cos(halfAngle),
  };
  // World-space angular velocity: dq * q
  return normalizeQuat({
    x: dq.w * q.x + dq.x * q.w + dq.y * q.z - dq.z * q.y,
    y: dq.w * q.y - dq.x * q.z + dq.y * q.w + dq.z * q.x,
    z: dq.w * q.z + dq.x * q.y - dq.y * q.x + dq.z * q.w,
    w: dq.w * q.w - dq.x * q.x - dq.y * q.y - dq.z * q.z,
  });
}

/**
 * Snapshot buffer with Hermite/linear interpolation and bounded velocity/angular extrapolation
 * for remote multiplayer aircraft.
 */
export class RemoteInterpolator {
  private buffer: RemoteTransformSnapshot[] = [];
  private clockOffsetMs: number | null = null;
  private readonly interpolationDelayMs: number;
  private readonly maxExtrapolationMs: number;

  constructor(
    interpolationDelayMs: number = INTERPOLATION_DELAY_MS,
    maxExtrapolationMs: number = MAX_EXTRAPOLATION_MS
  ) {
    this.interpolationDelayMs = interpolationDelayMs;
    this.maxExtrapolationMs = maxExtrapolationMs;
  }

  public push(snapshot: RemoteTransformSnapshot): void {
    const sampleOffset = snapshot.receivedAtMs - snapshot.serverTimeMs;
    if (this.clockOffsetMs === null) {
      this.clockOffsetMs = sampleOffset;
    } else {
      this.clockOffsetMs = this.clockOffsetMs * 0.95 + sampleOffset * 0.05;
    }

    const latest = this.buffer[this.buffer.length - 1];
    if (latest) {
      const dist = Math.hypot(
        snapshot.position.x - latest.position.x,
        snapshot.position.y - latest.position.y,
        snapshot.position.z - latest.position.z
      );
      // Reset buffer on teleport / respawn so the aircraft snaps cleanly
      if (dist > TELEPORT_SNAP_DISTANCE_M) {
        this.buffer = [snapshot];
        return;
      }
      // Drop strictly older out-of-order snapshots
      if (snapshot.serverTimeMs <= latest.serverTimeMs) {
        return;
      }
    }

    this.buffer.push(snapshot);
    if (this.buffer.length > MAX_BUFFER_SIZE) {
      this.buffer.shift();
    }
  }

  public sample(localNowMs: number): PlayerTransformState | null {
    if (this.buffer.length === 0 || this.clockOffsetMs === null) return null;
    if (this.buffer.length === 1) {
      const s = this.buffer[0];
      return {
        position: { ...s.position },
        quaternion: { ...s.quaternion },
        linearVelocity: { ...s.linearVelocity },
        angularVelocity: { ...s.angularVelocity },
        throttle: s.throttle,
        surfaces: { ...s.surfaces },
      };
    }

    const renderTimeMs = localNowMs - this.clockOffsetMs - this.interpolationDelayMs;
    const first = this.buffer[0];
    const last = this.buffer[this.buffer.length - 1];

    // Before oldest buffered snapshot: return oldest
    if (renderTimeMs <= first.serverTimeMs) {
      return {
        position: { ...first.position },
        quaternion: { ...first.quaternion },
        linearVelocity: { ...first.linearVelocity },
        angularVelocity: { ...first.angularVelocity },
        throttle: first.throttle,
        surfaces: { ...first.surfaces },
      };
    }

    // Extrapolate past newest snapshot (bounded & damped)
    if (renderTimeMs >= last.serverTimeMs) {
      const rawDt = Math.min(this.maxExtrapolationMs / 1000, (renderTimeMs - last.serverTimeMs) / 1000);
      const effDt = rawDt <= 0.15 ? rawDt : 0.15 + (rawDt - 0.15) * 0.5;
      return {
        position: {
          x: last.position.x + last.linearVelocity.x * effDt,
          y: last.position.y + last.linearVelocity.y * effDt,
          z: last.position.z + last.linearVelocity.z * effDt,
        },
        quaternion: integrateQuat(last.quaternion, last.angularVelocity, effDt),
        linearVelocity: { ...last.linearVelocity },
        angularVelocity: { ...last.angularVelocity },
        throttle: last.throttle,
        surfaces: { ...last.surfaces },
      };
    }

    // Find bracketing pair [s0, s1]
    let idx = 0;
    while (idx < this.buffer.length - 2 && this.buffer[idx + 1].serverTimeMs < renderTimeMs) {
      idx++;
    }
    const s0 = this.buffer[idx];
    const s1 = this.buffer[idx + 1];
    const spanMs = s1.serverTimeMs - s0.serverTimeMs;
    const dt = spanMs / 1000;
    const t = spanMs > 0 ? Math.max(0, Math.min(1, (renderTimeMs - s0.serverTimeMs) / spanMs)) : 0;

    const position: Vec3 =
      dt > 0.001 && dt <= 0.6
        ? {
            x: hermite(s0.position.x, s0.linearVelocity.x, s1.position.x, s1.linearVelocity.x, t, dt),
            y: hermite(s0.position.y, s0.linearVelocity.y, s1.position.y, s1.linearVelocity.y, t, dt),
            z: hermite(s0.position.z, s0.linearVelocity.z, s1.position.z, s1.linearVelocity.z, t, dt),
          }
        : lerpVec3(s0.position, s1.position, t);

    return {
      position,
      quaternion: slerpQuat(s0.quaternion, s1.quaternion, t),
      linearVelocity: lerpVec3(s0.linearVelocity, s1.linearVelocity, t),
      angularVelocity: lerpVec3(s0.angularVelocity, s1.angularVelocity, t),
      throttle: lerp(s0.throttle, s1.throttle, t),
      surfaces: {
        aileron: lerp(s0.surfaces.aileron, s1.surfaces.aileron, t),
        elevator: lerp(s0.surfaces.elevator, s1.surfaces.elevator, t),
        rudder: lerp(s0.surfaces.rudder, s1.surfaces.rudder, t),
        flaps: lerp(s0.surfaces.flaps, s1.surfaces.flaps, t),
        propRpm: lerp(s0.surfaces.propRpm, s1.surfaces.propRpm, t),
      },
    };
  }

  public getLatestPosition(): Vec3 | null {
    const latest = this.buffer[this.buffer.length - 1];
    return latest ? { ...latest.position } : null;
  }

  public clear(): void {
    this.buffer = [];
    this.clockOffsetMs = null;
  }
}
