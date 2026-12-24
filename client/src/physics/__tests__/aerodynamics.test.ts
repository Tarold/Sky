import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { DEFAULT_AIRCRAFT_SPEC, FIXED_TIMESTEP, HUB_ISLAND } from '@sky/shared';
import {
  computeAeroForcesAndTorques,
  computeAirDensity,
  computeLiftDragCoefficients,
} from '../Aerodynamics';
import { FloatingOrigin } from '../../world/FloatingOrigin';
import { FlightPhysicsWorld } from '../FlightPhysicsWorld';

describe('6-DOF Aerodynamics', () => {
  it('decreases air density with altitude', () => {
    const seaLevel = computeAirDensity(0);
    const alt1000 = computeAirDensity(1000);
    const alt5000 = computeAirDensity(5000);

    expect(seaLevel).toBeCloseTo(1.225, 3);
    expect(alt1000).toBeLessThan(seaLevel);
    expect(alt5000).toBeLessThan(alt1000);
    expect(alt5000).toBeGreaterThan(0);
  });

  it('increases lift linearly with positive AoA and stalls past critical angle', () => {
    const low = computeLiftDragCoefficients(0.05, 0, DEFAULT_AIRCRAFT_SPEC, 100);
    const mid = computeLiftDragCoefficients(0.18, 0, DEFAULT_AIRCRAFT_SPEC, 100);
    const stalled = computeLiftDragCoefficients(0.45, 0, DEFAULT_AIRCRAFT_SPEC, 100);

    expect(low.isStalling).toBe(false);
    expect(mid.isStalling).toBe(false);
    expect(mid.cl).toBeGreaterThan(low.cl);

    expect(stalled.isStalling).toBe(true);
    expect(stalled.cl).toBeLessThan(mid.cl);
    expect(stalled.cd).toBeGreaterThan(mid.cd * 2);
  });

  it('applies ground effect (higher lift, lower drag) within one wingspan', () => {
    const far = computeLiftDragCoefficients(0.12, 0, DEFAULT_AIRCRAFT_SPEC, 100);
    const near = computeLiftDragCoefficients(0.12, 0, DEFAULT_AIRCRAFT_SPEC, 1.5);

    expect(near.cl).toBeGreaterThan(far.cl);
    expect(near.cd).toBeLessThan(far.cd);
  });

  it('generates right-handed control torques matching local frame (fwd=-Z, right=+X, up=+Y)', () => {
    const baseState = {
      worldPos: { x: 0, y: 200, z: 0 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      linearVelocity: { x: 0, y: 0, z: -50 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      timeSec: 0,
    };
    const noWind = { x: 0, y: 0, z: 0 };

    const pitchUp = computeAeroForcesAndTorques(
      baseState,
      { pitch: 1, roll: 0, yaw: 0, throttle: 0.5, brakes: 0, flaps: 0 },
      DEFAULT_AIRCRAFT_SPEC,
      noWind,
      200
    );
    expect(pitchUp.worldTorque.x).toBeGreaterThan(0);

    const rollRight = computeAeroForcesAndTorques(
      baseState,
      { pitch: 0, roll: 1, yaw: 0, throttle: 0.5, brakes: 0, flaps: 0 },
      DEFAULT_AIRCRAFT_SPEC,
      noWind,
      200
    );
    expect(rollRight.worldTorque.z).toBeLessThan(0);

    const yawRight = computeAeroForcesAndTorques(
      baseState,
      { pitch: 0, roll: 0, yaw: 1, throttle: 0.5, brakes: 0, flaps: 0 },
      DEFAULT_AIRCRAFT_SPEC,
      noWind,
      200
    );
    expect(yawRight.worldTorque.y).toBeLessThan(0);
  });
});

describe('FloatingOrigin', () => {
  it('preserves true world coordinates across origin shifts', () => {
    const origin = new FloatingOrigin(2000);
    const localPos = { x: 2345.5, y: 120, z: -2100.25 };
    const before = origin.toWorldPos(localPos);

    const { shifted, dx, dz } = origin.checkAndShift(localPos);
    expect(shifted).toBe(true);

    const shiftedLocal = { x: localPos.x - dx, y: localPos.y, z: localPos.z - dz };
    const after = origin.toWorldPos(shiftedLocal);

    expect(after.x).toBeCloseTo(before.x, 5);
    expect(after.y).toBeCloseTo(before.y, 5);
    expect(after.z).toBeCloseTo(before.z, 5);
    expect(Math.abs(shiftedLocal.x)).toBeLessThan(1);
    expect(Math.abs(shiftedLocal.z)).toBeLessThan(1);
  });
});

describe('Rapier.js Headless Takeoff Simulation', () => {
  it('accelerates down the Hub runway and lifts off cleanly under full throttle', async () => {
    await RAPIER.init();
    const physics = new FlightPhysicsWorld(DEFAULT_AIRCRAFT_SPEC, () => 0);

    // Add a flat Hub runway collider matching HUB_ISLAND
    const rw = HUB_ISLAND.runway!;
    const rwVerts = new Float32Array([
      -300, rw.elevation, -300,
      300, rw.elevation, -300,
      -300, rw.elevation, 300,
      300, rw.elevation, 300,
    ]);
    const rwIndices = new Uint32Array([0, 2, 1, 1, 2, 3]);
    physics.addIslandCollider(
      {
        id: 'hub-test',
        position: { x: 0, y: 0, z: 0 },
        vertices: rwVerts,
        indices: rwIndices,
        runway: rw,
      },
      { x: 0, y: 0, z: 0 }
    );

    physics.resetToRunway();
    physics.fbw.enabled = false;

    const totalSteps = Math.round(11 / FIXED_TIMESTEP); // 11 seconds at 120 Hz
    for (let i = 0; i < totalSteps; i++) {
      const t = i * FIXED_TIMESTEP;
      // Rotate smoothly at Vr (~28 m/s) then ease back to gentle climb
      const pitch = t > 5.5 && t < 7.8 ? 0.55 : 0.12;
      physics.step(
        { pitch, roll: 0, yaw: 0, throttle: 1.0, brakes: 0, flaps: 0.5 },
        FIXED_TIMESTEP,
        { x: 0, y: 0, z: 0 }
      );
    }

    const tel = physics.getTelemetry();
    physics.dispose();

    expect(tel.isCrashed).toBe(false);
    expect(tel.airspeedMs).toBeGreaterThan(28);
    expect(tel.altitudeAgl).toBeGreaterThan(5);
    expect(tel.isGrounded).toBe(false);
  });
});
