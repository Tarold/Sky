import { FLOATING_ORIGIN_THRESHOLD } from '@sky/shared';
import type { Vec3 } from '@sky/shared';

export type OriginShiftListener = (dx: number, dz: number, totalOffset: Vec3) => void;

/**
 * Tracks accumulated world offset and shifts local coordinates back near origin
 * whenever horizontal distance exceeds FLOATING_ORIGIN_THRESHOLD (2000m).
 * Only X and Z are shifted so Y=0 always represents sea level.
 */
export class FloatingOrigin {
  public readonly offset: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly threshold: number;
  private readonly listeners: OriginShiftListener[] = [];

  constructor(threshold: number = FLOATING_ORIGIN_THRESHOLD) {
    this.threshold = threshold;
  }

  public onShift(listener: OriginShiftListener): void {
    this.listeners.push(listener);
  }

  public checkAndShift(localPos: Vec3): { shifted: boolean; dx: number; dz: number } {
    if (Math.abs(localPos.x) < this.threshold && Math.abs(localPos.z) < this.threshold) {
      return { shifted: false, dx: 0, dz: 0 };
    }

    const dx = Math.round(localPos.x);
    const dz = Math.round(localPos.z);

    this.offset.x += dx;
    this.offset.z += dz;

    for (const listener of this.listeners) {
      listener(dx, dz, this.offset);
    }

    return { shifted: true, dx, dz };
  }

  public reset(): { dx: number; dz: number } {
    const dx = -this.offset.x;
    const dz = -this.offset.z;
    this.offset.x = 0;
    this.offset.z = 0;
    return { dx, dz };
  }

  public toWorldPos(localPos: Vec3): Vec3 {
    return {
      x: localPos.x + this.offset.x,
      y: localPos.y + this.offset.y,
      z: localPos.z + this.offset.z,
    };
  }

  public toLocalPos(worldPos: Vec3): Vec3 {
    return {
      x: worldPos.x - this.offset.x,
      y: worldPos.y - this.offset.y,
      z: worldPos.z - this.offset.z,
    };
  }
}
