import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AIRCRAFT_SPEC,
  HANGAR_SLOTS,
  ZANBANI_CONFIG,
  computeGearRestHeight,
  computeHangarSlotWorldTransform,
  computeMothershipLaunchSpawn,
  evaluateHangarApproach,
  mothershipLocalToWorld,
  sampleMothershipPose,
  worldToMothershipLocal,
} from '@sky/shared';
import { MothershipController } from '../MothershipController';

describe('Zanbani Mothership math & hangar docking', () => {
  it('orbits at constant radius, altitude, speed, and tangent heading', () => {
    const t0 = sampleMothershipPose(0);
    expect(t0.position.x).toBeCloseTo(ZANBANI_CONFIG.orbitCenter.x, 4);
    expect(t0.position.y).toBeCloseTo(ZANBANI_CONFIG.orbitCenter.y, 4);
    expect(t0.position.z).toBeCloseTo(
      ZANBANI_CONFIG.orbitCenter.z - ZANBANI_CONFIG.orbitRadiusM,
      4
    );
    expect(t0.headingDeg).toBeCloseTo(90, 3); // Heading East (+X) at t=0

    for (const time of [0, 17, 45.5, 110, 202.3]) {
      const pose = sampleMothershipPose(time);
      const r = Math.hypot(
        pose.position.x - ZANBANI_CONFIG.orbitCenter.x,
        pose.position.z - ZANBANI_CONFIG.orbitCenter.z
      );
      expect(r).toBeCloseTo(ZANBANI_CONFIG.orbitRadiusM, 3);
      expect(pose.position.y).toBeCloseTo(ZANBANI_CONFIG.orbitCenter.y, 4);

      const speed = Math.hypot(pose.velocity.x, pose.velocity.y, pose.velocity.z);
      expect(speed).toBeCloseTo(ZANBANI_CONFIG.speedMs, 4);

      // Velocity must be perpendicular to radius vector
      const rx = pose.position.x - ZANBANI_CONFIG.orbitCenter.x;
      const rz = pose.position.z - ZANBANI_CONFIG.orbitCenter.z;
      const dot = rx * pose.velocity.x + rz * pose.velocity.z;
      expect(Math.abs(dot)).toBeLessThan(1e-3);

      // Heading matches forward vector
      const expectedHeading =
        ((Math.atan2(pose.forward.x, -pose.forward.z) * 180) / Math.PI + 360) % 360;
      expect(pose.headingDeg).toBeCloseTo(expectedHeading, 3);
    }
  });

  it('roundtrips worldToMothershipLocal and mothershipLocalToWorld accurately', () => {
    const sampleLocals = [
      { x: 0, y: 0, z: 0 },
      { x: -5.8, y: -4.0, z: 24 },
      { x: 11.2, y: 3.1, z: 58.5 },
      { x: -18, y: 12, z: -40 },
    ];
    for (const time of [0, 29, 73, 148]) {
      const pose = sampleMothershipPose(time);
      for (const local of sampleLocals) {
        const world = mothershipLocalToWorld(local, pose);
        const back = worldToMothershipLocal(world, pose);
        expect(back.x).toBeCloseTo(local.x, 4);
        expect(back.y).toBeCloseTo(local.y, 4);
        expect(back.z).toBeCloseTo(local.z, 4);
      }
    }
  });

  it('validates rear hangar approach direction, speed, and bounds', () => {
    const pose = sampleMothershipPose(35);
    const insideWorld = mothershipLocalToWorld({ x: 0, y: -1.5, z: 42 }, pose);

    // Flying in from front (opposite direction) must be rejected
    const frontEntry = evaluateHangarApproach(
      insideWorld,
      { x: -pose.forward.x, y: 0, z: -pose.forward.z },
      pose.velocity,
      pose
    );
    expect(frontEntry.aligned).toBe(false);
    expect(frontEntry.canDockNow).toBe(false);

    // Perpendicular crossing must be rejected
    const sideEntry = evaluateHangarApproach(
      insideWorld,
      pose.right,
      pose.velocity,
      pose
    );
    expect(sideEntry.aligned).toBe(false);
    expect(sideEntry.canDockNow).toBe(false);

    // Too fast relative speed must be rejected
    const fastVel = {
      x: pose.forward.x * (ZANBANI_CONFIG.speedMs + 60),
      y: 0,
      z: pose.forward.z * (ZANBANI_CONFIG.speedMs + 60),
    };
    const fastEntry = evaluateHangarApproach(insideWorld, pose.forward, fastVel, pose);
    expect(fastEntry.aligned).toBe(true);
    expect(fastEntry.tooFast).toBe(true);
    expect(fastEntry.canDockNow).toBe(false);

    // Properly aligned rear entry at matched speed succeeds
    const matchedVel = {
      x: pose.forward.x * (ZANBANI_CONFIG.speedMs + 14),
      y: 0,
      z: pose.forward.z * (ZANBANI_CONFIG.speedMs + 14),
    };
    const goodEntry = evaluateHangarApproach(insideWorld, pose.forward, matchedVel, pose);
    expect(goodEntry.aligned).toBe(true);
    expect(goodEntry.tooFast).toBe(false);
    expect(goodEntry.canDockNow).toBe(true);
  });

  it('places all 6 hangar slots inside the hollow bay facing aft with no overlap', () => {
    const pose = sampleMothershipPose(62);
    const gearRest = computeGearRestHeight(DEFAULT_AIRCRAFT_SPEC);
    const positions = HANGAR_SLOTS.map((slot) => {
      const tf = computeHangarSlotWorldTransform(slot.index, pose, gearRest);
      const local = worldToMothershipLocal(tf.position, pose);
      expect(Math.abs(local.x)).toBeLessThan(ZANBANI_CONFIG.hangar.widthM * 0.5 - 2);
      expect(local.z).toBeGreaterThan(ZANBANI_CONFIG.hangar.zMin + 2);
      expect(local.z).toBeLessThan(ZANBANI_CONFIG.hangar.zMax - 2);
      expect(local.y).toBeCloseTo(ZANBANI_CONFIG.hangar.deckY + gearRest, 4);

      // Verify aft-facing orientation: local forward (0,0,-1) rotated by tf.quaternion points along -pose.forward
      const q = tf.quaternion;
      const fwdX = -2 * (q.x * q.z + q.w * q.y);
      const fwdZ = -(1 - 2 * (q.x * q.x + q.y * q.y));
      const dotAft = fwdX * -pose.forward.x + fwdZ * -pose.forward.z;
      expect(dotAft).toBeCloseTo(1, 3);

      return local;
    });

    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        const dist = Math.hypot(
          positions[i].x - positions[j].x,
          positions[i].z - positions[j].z
        );
        expect(dist).toBeGreaterThan(10);
      }
    }
  });

  it('launches cleanly aft of the hangar opening with separating velocity', () => {
    const pose = sampleMothershipPose(88);
    const launch = computeMothershipLaunchSpawn(pose);
    const local = worldToMothershipLocal(launch.position, pose);
    expect(local.z).toBeGreaterThan(ZANBANI_CONFIG.hangar.zMax);

    // Relative velocity along +Z (away from ship forward) must be positive
    const relVx = launch.linearVelocity.x - pose.velocity.x;
    const relVz = launch.linearVelocity.z - pose.velocity.z;
    const sepSpeedAft = -(relVx * pose.forward.x + relVz * pose.forward.z);
    expect(sepSpeedAft).toBeGreaterThan(70);
    expect(launch.reason).toBe('mothership_launch');
  });

  it('provides continuous read-only render poses and ignores small server time jitter', () => {
    const controller = new MothershipController();
    controller.syncServerTime(10.0);
    const before = controller.getPose();
    const renderAhead = controller.getRenderPose(0.5);

    // getRenderPose must advance smoothly without mutating getPose()
    const moveDist = Math.hypot(
      renderAhead.position.x - before.position.x,
      renderAhead.position.z - before.position.z
    );
    expect(moveDist).toBeCloseTo(ZANBANI_CONFIG.speedMs * 0.5, 1);
    expect(controller.getPose().position.x).toBeCloseTo(before.position.x, 6);
    expect(controller.getPose().position.z).toBeCloseTo(before.position.z, 6);

    // Small stale/jitter server update inside 80 ms deadband must not step backward
    controller.advanceTime(0.05);
    const afterAdvance = controller.getPose();
    controller.syncServerTime(9.99);
    const afterJitter = controller.getPose();
    expect(afterJitter.position.x).toBeCloseTo(afterAdvance.position.x, 6);
    expect(afterJitter.position.z).toBeCloseTo(afterAdvance.position.z, 6);

    // Verify advancing stays strictly forward in orbit
    controller.advanceTime(0.05);
    const next = controller.getPose();
    const deltaForward =
      (next.position.x - afterJitter.position.x) * afterJitter.forward.x +
      (next.position.z - afterJitter.position.z) * afterJitter.forward.z;
    expect(deltaForward).toBeGreaterThan(ZANBANI_CONFIG.speedMs * 0.04);
  });
});
