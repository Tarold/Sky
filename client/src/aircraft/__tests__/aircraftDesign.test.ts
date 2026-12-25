import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  BUILTIN_AIRCRAFT_DESIGNS,
  FIXED_TIMESTEP,
  HUB_ISLAND,
  MAX_AIRCRAFT_DESIGN_JSON_LENGTH,
  MAX_CUSTOM_PARTS,
  aircraftDesignToSpec,
  computeAutoBalancedFlight,
  estimateFlightMetrics,
  parseAircraftDesignJson,
  sanitizeAircraftDesign,
  serializeAircraftDesign,
} from '@sky/shared';
import { FlightPhysicsWorld } from '../../physics/FlightPhysicsWorld';

describe('AircraftDesign helpers', () => {
  it('converts all built-in presets into valid AircraftSpec values', () => {
    for (const design of BUILTIN_AIRCRAFT_DESIGNS) {
      const spec = aircraftDesignToSpec(design);
      expect(spec.mass).toBeGreaterThan(0);
      expect(Number.isFinite(spec.mass)).toBe(true);
      expect(spec.wingArea).toBeGreaterThan(0);
      expect(spec.aspectRatio).toBeGreaterThan(0);
      expect(spec.inertia.x).toBeGreaterThan(0);
      expect(spec.inertia.y).toBeGreaterThan(0);
      expect(spec.inertia.z).toBeGreaterThan(0);
      expect(spec.gearSpecs).toHaveLength(3);
      expect(spec.fuselageLength).toBeCloseTo(design.airframe.fuselageLength, 4);
      expect(spec.fuselageRadius).toBeGreaterThan(0);

      const metrics = estimateFlightMetrics(design);
      expect(metrics.stallSpeedKts).toBeGreaterThan(15);
      expect(metrics.maxSpeedKts).toBeGreaterThan(metrics.cruiseSpeedKts);
    }
  });

  it('sanitizes extreme/invalid values and caps custom parts', () => {
    const tooManyParts = Array.from({ length: MAX_CUSTOM_PARTS + 8 }, (_, i) => ({
      id: `p-${i}`,
      name: `Part ${i}`,
      shape: i % 2 === 0 ? 'invalid_shape' : 'sphere',
      position: { x: 999, y: Number.NaN, z: -999 },
      rotationDeg: { x: 500, y: -500, z: 0 },
      scale: { x: 0, y: 100, z: Number.POSITIVE_INFINITY },
      colorSlot: 'invalid_slot',
      mirrorX: true,
    }));

    const clean = sanitizeAircraftDesign({
      id: 'test-dirty',
      name: '  Super\u0007Plane  ',
      colors: {
        body: 'bad-color',
        accent: '#ABCDEF',
        secondary: '#123456',
        glass: 'nope',
      },
      airframe: {
        wingLayout: 'ufo',
        tailLayout: 'rocket',
        engineType: 'warp',
        fuselageLength: 999,
        wingspan: -5,
        wingSweepDeg: 120,
      },
      flight: {
        mass: 99999,
        maxThrust: -50,
        maxSpeedMs: 999,
        cl0: 5,
        cd0: 0,
      },
      customParts: tooManyParts,
    });

    expect(clean.name).toBe('SuperPlane');
    expect(clean.colors.accent).toBe('#abcdef');
    expect(clean.colors.body).toBe(BUILTIN_AIRCRAFT_DESIGNS[0].colors.body);
    expect(clean.airframe.wingLayout).toBe('high');
    expect(clean.airframe.tailLayout).toBe('conventional');
    expect(clean.airframe.engineType).toBe('prop_nose');
    expect(clean.airframe.fuselageLength).toBe(14);
    expect(clean.airframe.wingspan).toBe(6);
    expect(clean.airframe.wingSweepDeg).toBe(45);
    expect(clean.flight.mass).toBe(6000);
    expect(clean.flight.maxThrust).toBe(2500);
    expect(clean.flight.maxSpeedMs).toBe(260);
    expect(clean.flight.cl0).toBe(0.65);
    expect(clean.flight.cd0).toBe(0.014);
    expect(clean.customParts).toHaveLength(MAX_CUSTOM_PARTS);
    expect(clean.customParts[0].shape).toBe('box');
    expect(clean.customParts[0].colorSlot).toBe('accent');
    expect(clean.customParts[0].position.x).toBe(15);
    expect(clean.customParts[0].position.z).toBe(-15);
    expect(clean.customParts[0].scale.x).toBe(0.05);
    expect(clean.customParts[0].scale.y).toBe(12);
  });

  it('round-trips valid JSON and rejects malformed or oversized JSON', () => {
    const jet = BUILTIN_AIRCRAFT_DESIGNS[1];
    const json = serializeAircraftDesign(jet);
    const parsed = parseAircraftDesignJson(json);
    expect(parsed).not.toBeNull();
    expect(parsed!.name).toBe(jet.name);
    expect(parsed!.airframe.engineType).toBe('jet_single');

    expect(parseAircraftDesignJson('{not valid json')).toBeNull();
    expect(parseAircraftDesignJson('[]')).toBeNull();
    expect(parseAircraftDesignJson('')).toBeNull();
    expect(parseAircraftDesignJson('x'.repeat(MAX_AIRCRAFT_DESIGN_JSON_LENGTH + 1))).toBeNull();
  });

  it('auto-balances flight stats for jet vs prop airframes', () => {
    const jetFlight = computeAutoBalancedFlight(BUILTIN_AIRCRAFT_DESIGNS[1].airframe);
    const biplaneFlight = computeAutoBalancedFlight(BUILTIN_AIRCRAFT_DESIGNS[2].airframe);
    expect(jetFlight.maxSpeedMs).toBeGreaterThan(biplaneFlight.maxSpeedMs);
    expect(jetFlight.maxThrust).toBeGreaterThan(biplaneFlight.maxThrust);
  });
});

describe('FlightPhysicsWorld.setAircraftSpec', () => {
  it('hot-swaps aircraft colliders and mass properties cleanly without NaN', async () => {
    await RAPIER.init();
    const physics = new FlightPhysicsWorld(
      aircraftDesignToSpec(BUILTIN_AIRCRAFT_DESIGNS[0]),
      () => 0
    );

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
        id: 'hub-swap-test',
        position: { x: 0, y: 0, z: 0 },
        vertices: rwVerts,
        indices: rwIndices,
        runway: rw,
      },
      { x: 0, y: 0, z: 0 }
    );

    physics.resetToRunway();

    // Switch to Sky Viper Jet and step
    physics.setAircraftSpec(aircraftDesignToSpec(BUILTIN_AIRCRAFT_DESIGNS[1]), true);
    for (let i = 0; i < 60; i++) {
      physics.step(
        { pitch: 0, roll: 0, yaw: 0, throttle: 0.4, brakes: 0, flaps: 0 },
        FIXED_TIMESTEP,
        { x: 0, y: 0, z: 0 }
      );
    }
    let tel = physics.getTelemetry();
    expect(tel.isCrashed).toBe(false);
    expect(Number.isFinite(tel.altitudeMsl)).toBe(true);
    expect(Number.isFinite(tel.airspeedMs)).toBe(true);

    // Switch to Pacific Twin and step
    physics.setAircraftSpec(aircraftDesignToSpec(BUILTIN_AIRCRAFT_DESIGNS[3]), true);
    for (let i = 0; i < 60; i++) {
      physics.step(
        { pitch: 0, roll: 0, yaw: 0, throttle: 0.5, brakes: 0, flaps: 0 },
        FIXED_TIMESTEP,
        { x: 0, y: 0, z: 0 }
      );
    }
    tel = physics.getTelemetry();
    physics.dispose();

    expect(tel.isCrashed).toBe(false);
    expect(Number.isFinite(tel.altitudeMsl)).toBe(true);
    expect(Number.isFinite(tel.airspeedMs)).toBe(true);
  });
});
