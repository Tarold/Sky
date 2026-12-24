import { describe, expect, it } from 'vitest';
import { RemoteInterpolator, type RemoteTransformSnapshot } from '../RemoteInterpolator';

function makeSnap(
  serverTimeMs: number,
  x: number,
  y: number,
  z: number,
  vx = 0,
  vz = 0,
  qx = 0,
  qy = 0,
  qz = 0,
  qw = 1,
  avy = 0
): RemoteTransformSnapshot {
  return {
    position: { x, y, z },
    quaternion: { x: qx, y: qy, z: qz, w: qw },
    linearVelocity: { x: vx, y: 0, z: vz },
    angularVelocity: { x: 0, y: avy, z: 0 },
    throttle: 0.5,
    surfaces: { aileron: 0, elevator: 0, rudder: 0, flaps: 0, propRpm: 1800 },
    serverTimeMs,
    receivedAtMs: serverTimeMs, // zero clock offset
  };
}

describe('RemoteInterpolator', () => {
  it('interpolates position smoothly between buffered snapshots', () => {
    const interp = new RemoteInterpolator(100, 250);
    interp.push(makeSnap(1000, 0, 100, 0, 100, 0));
    interp.push(makeSnap(1100, 10, 100, 0, 100, 0));
    // renderTime = 1150 - 100 = 1050 (midpoint)
    const sample = interp.sample(1150);
    expect(sample).not.toBeNull();
    expect(sample!.position.x).toBeCloseTo(5, 3);
    expect(sample!.position.y).toBeCloseTo(100, 3);
  });

  it('uses shortest-path quaternion slerp across antipodal signs', () => {
    const interp = new RemoteInterpolator(100, 250);
    interp.push(makeSnap(1000, 0, 100, 0, 0, 0, 0, 0, 0, 1));
    // Same rotation negated (-qw)
    interp.push(makeSnap(1100, 0, 100, 0, 0, 0, 0, 0, 0, -1));
    const sample = interp.sample(1150)!;
    expect(Math.abs(sample.quaternion.w)).toBeCloseTo(1, 5);
    expect(Math.abs(sample.quaternion.y)).toBeCloseTo(0, 5);
  });

  it('extrapolates forward linearly and rotationally within max bound', () => {
    const interp = new RemoteInterpolator(100, 250);
    interp.push(makeSnap(1000, 0, 100, 0, 0, -60));
    interp.push(makeSnap(1100, 0, 100, -6, 0, -60, 0, 0, 0, 1, 0.5));
    // renderTime = 1300 - 100 = 1200 -> 0.1s past latest
    const sample = interp.sample(1300)!;
    expect(sample.position.z).toBeCloseTo(-12, 2);
    expect(sample.quaternion.y).toBeGreaterThan(0.02);

    // Very late: damped & clamped at 250ms -> effDt = 0.15 + 0.10*0.5 = 0.20s
    const late = interp.sample(2000)!;
    expect(late.position.z).toBeCloseTo(-6 - 60 * 0.2, 2);
  });

  it('resets buffer and snaps on large teleport jump', () => {
    const interp = new RemoteInterpolator(100, 250);
    interp.push(makeSnap(1000, 0, 100, 0));
    interp.push(makeSnap(1100, 5, 100, 0));
    interp.push(makeSnap(1200, 2500, 220, -1000));
    const sample = interp.sample(1300)!;
    expect(sample.position.x).toBeCloseTo(2500, 3);
    expect(sample.position.z).toBeCloseTo(-1000, 3);
  });
});
