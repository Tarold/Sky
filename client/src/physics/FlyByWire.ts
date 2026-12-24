import type { AircraftSpec, ControlInput, Quat } from '@sky/shared';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getPitchRollFromQuat(q: Quat): { pitchRad: number; rollRad: number } {
  // Forward vector is (0, 0, -1), Right is (1, 0, 0), Up is (0, 1, 0)
  // Rotate forward by q
  const fx = 2 * (q.x * q.z + q.w * q.y);
  const fy = 2 * (q.y * q.z - q.w * q.x);
  const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  const fwdY = -fy;
  const pitchRad = Math.asin(clamp(fwdY, -1, 1));

  // Rotate right by q
  const ry = 2 * (q.x * q.y + q.w * q.z);
  // Rotate up by q
  const uy = 1 - 2 * (q.x * q.x + q.z * q.z);
  // Right-hand roll right = positive angle when right wing is down (ry < 0)
  const rollRad = Math.atan2(-ry, uy);

  // Suppress unused warning
  void fx;
  void fz;

  return { pitchRad, rollRad };
}

export interface FbwContext {
  quaternion: Quat;
  aoaRad: number;
  isGrounded: boolean;
  airspeedMs: number;
  spec: AircraftSpec;
  dt: number;
}

/**
 * Fly-by-Wire flight stabilization assistant for comfortable keyboard & gamepad flying.
 * Smooths control inputs, gently levels wings when bank input is neutral, mixes coordinated
 * rudder during turns, and softens pitch-up near critical stall AoA.
 */
export class FlyByWireController {
  private smoothPitch = 0;
  private smoothRoll = 0;
  private smoothYaw = 0;
  public enabled = true;

  public reset(): void {
    this.smoothPitch = 0;
    this.smoothRoll = 0;
    this.smoothYaw = 0;
  }

  public filter(raw: ControlInput, ctx: FbwContext): ControlInput {
    const rate = this.enabled ? 11 : 20;
    const alpha = clamp(rate * ctx.dt, 0, 1);

    this.smoothPitch += (raw.pitch - this.smoothPitch) * alpha;
    this.smoothRoll += (raw.roll - this.smoothRoll) * alpha;
    this.smoothYaw += (raw.yaw - this.smoothYaw) * alpha;

    if (!this.enabled) {
      return {
        ...raw,
        pitch: this.smoothPitch,
        roll: this.smoothRoll,
        yaw: this.smoothYaw,
      };
    }

    let pitch = this.smoothPitch;
    let roll = this.smoothRoll;
    let yaw = this.smoothYaw;

    if (!ctx.isGrounded && ctx.airspeedMs > 18) {
      const { pitchRad, rollRad } = getPitchRollFromQuat(ctx.quaternion);

      // Gentle wing-leveler when roll input is released & bank angle < 65 deg
      if (Math.abs(raw.roll) < 0.05 && Math.abs(rollRad) < 1.13) {
        roll = clamp(-rollRad * 1.15, -0.55, 0.55);
      }

      // Soft pitch-rate hold toward mild level flight when pitch input is neutral
      if (Math.abs(raw.pitch) < 0.05 && Math.abs(pitchRad) < 0.75) {
        pitch = clamp(-pitchRad * 0.65, -0.35, 0.35);
      }

      // Coordinated turn rudder mix when rolling without manual yaw
      if (Math.abs(raw.yaw) < 0.05) {
        yaw = clamp(Math.sin(rollRad) * 0.28 + raw.roll * 0.18, -0.45, 0.45);
      }

      // AoA limiter softens excessive pull-up near stall angle
      const aoaLimit = ctx.spec.stallAngleRad * 0.88;
      if (ctx.aoaRad > aoaLimit && pitch > 0) {
        const excess = clamp((ctx.aoaRad - aoaLimit) / 0.12, 0, 1);
        pitch = pitch * (1 - excess) - 0.15 * excess;
      }
    }

    return {
      ...raw,
      pitch: clamp(pitch, -1, 1),
      roll: clamp(roll, -1, 1),
      yaw: clamp(yaw, -1, 1),
    };
  }
}
