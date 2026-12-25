import RAPIER from '@dimforge/rapier3d-compat';
import {
  DEFAULT_AIRCRAFT_SPEC,
  GRAVITY,
  HUB_ISLAND,
  sampleMothershipPose,
} from '@sky/shared';
import type {
  AircraftSpec,
  ControlInput,
  ControlSurfaceState,
  FlightTelemetry,
  IslandColliderData,
  PlayerTransformState,
  Quat,
  RunwayDefinition,
  SpawnAtPayload,
  Vec3,
} from '@sky/shared';
import { computeAeroForcesAndTorques, computeWindVelocity } from './Aerodynamics';
import { FlyByWireController } from './FlyByWire';

export type { IslandColliderData };

export interface OriginOffset {
  x: number;
  y: number;
  z: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function quatRotateVec(q: { x: number; y: number; z: number; w: number }, v: Vec3): Vec3 {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

function quatInvRotateVec(q: { x: number; y: number; z: number; w: number }, v: Vec3): Vec3 {
  return quatRotateVec({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v);
}

function computeEulerFromQuat(q: { x: number; y: number; z: number; w: number }): {
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
} {
  // Forward = (0, 0, -1)
  const fwd = quatRotateVec(q, { x: 0, y: 0, z: -1 });
  const right = quatRotateVec(q, { x: 1, y: 0, z: 0 });
  const up = quatRotateVec(q, { x: 0, y: 1, z: 0 });

  // Heading: 0 = North (-Z), 90 = East (+X)
  let headingDeg = (Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI;
  if (headingDeg < 0) headingDeg += 360;

  const pitchDeg = (Math.asin(clamp(fwd.y, -1, 1)) * 180) / Math.PI;
  // Positive roll = right wing down (right.y < 0)
  const rollDeg = (Math.atan2(-right.y, up.y) * 180) / Math.PI;

  return { headingDeg, pitchDeg, rollDeg };
}

/**
 * Wraps Rapier.js (WASM) rigid body simulation with 6-DOF aerodynamics,
 * 3-point raycast landing gear suspension, water interaction, and floating origin shifting.
 */
export class FlightPhysicsWorld {
  public readonly world: RAPIER.World;
  public spec: AircraftSpec;
  public readonly fbw = new FlyByWireController();
  public readonly aircraftBody: RAPIER.RigidBody;

  private fuselageCollider!: RAPIER.Collider;
  private wingCollider!: RAPIER.Collider;
  private readonly terrainBodies: RAPIER.RigidBody[] = [];
  private hubRunway: RunwayDefinition = HUB_ISLAND.runway!;
  private readonly mothershipBody: RAPIER.RigidBody;
  private readonly mothershipColliderHandles = new Set<number>();
  private mothershipVelocity: Vec3 = { x: 0, y: 0, z: 0 };
  private simTime = 0;
  private propAngle = 0;
  private lastSurfaces: ControlSurfaceState = {
    aileron: 0,
    elevator: 0,
    rudder: 0,
    flaps: 0,
    propRpm: 0,
  };
  private isGrounded = false;
  private isOnWater = false;
  private isCrashed = false;
  private lastTelemetry: FlightTelemetry;
  private readonly sampleWaveHeight: (worldX: number, worldZ: number, timeSec: number) => number;

  constructor(
    spec: AircraftSpec = DEFAULT_AIRCRAFT_SPEC,
    sampleWaveHeight: (worldX: number, worldZ: number, timeSec: number) => number = () => 0
  ) {
    this.spec = spec;
    this.sampleWaveHeight = sampleWaveHeight;
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });

    // Create aircraft dynamic rigid body
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 14, 0)
      .setLinearDamping(0.0)
      .setAngularDamping(0.0)
      .setCanSleep(false);

    this.aircraftBody = this.world.createRigidBody(bodyDesc);
    this.buildAircraftColliders(spec);

    // Kinematic position-based mothership hull & hollow rear hangar colliders
    const initialMs = sampleMothershipPose(0);
    this.mothershipVelocity = { ...initialMs.velocity };
    const msBodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(initialMs.position.x, initialMs.position.y, initialMs.position.z)
      .setRotation(initialMs.quaternion);
    this.mothershipBody = this.world.createRigidBody(msBodyDesc);
    this.buildMothershipColliders();

    this.lastTelemetry = this.createInitialTelemetry();
    this.resetToRunway();
  }

  private buildMothershipColliders(): void {
    const addBox = (
      hx: number,
      hy: number,
      hz: number,
      tx: number,
      ty: number,
      tz: number,
      friction = 0.65
    ) => {
      const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(tx, ty, tz)
        .setFriction(friction)
        .setRestitution(0.02);
      const col = this.world.createCollider(desc, this.mothershipBody);
      this.mothershipColliderHandles.add(col.handle);
    };

    // Solid forward fuselage hull (z = -72 .. +16)
    addBox(17, 10, 44, 0, 0, -28, 0.35);
    // Hollow rear hangar bay (interior x in [-13, +13], y in [-5.5, +5.5], z in [+16, +62])
    addBox(18, 2.0, 24, 0, -7.5, 40, 0.78); // floor deck (top at y = -5.5)
    addBox(18, 3.0, 23, 0, 8.5, 39, 0.35); // ceiling roof (bottom at y = +5.5)
    addBox(3.5, 6.0, 23, -16.5, 0, 39, 0.35); // left wall (inner at x = -13)
    addBox(3.5, 6.0, 23, 16.5, 0, 39, 0.35); // right wall (inner at x = +13)
  }

  private buildAircraftColliders(spec: AircraftSpec): void {
    const fuseLen = spec.fuselageLength ?? 7.6;
    const fuseRad = spec.fuselageRadius ?? 0.56;
    const halfLen = Math.max(0.8, (fuseLen - fuseRad * 2) * 0.42);
    const wingHalfSpan = Math.max(2.5, spec.wingspan * 0.49);

    // Main fuselage collider (explicit mass properties keep inertia realistic & stable)
    const fuselageDesc = RAPIER.ColliderDesc.capsule(halfLen, fuseRad)
      .setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 })
      .setTranslation(0, 0.05, 0)
      .setFriction(0.25)
      .setRestitution(0.05)
      .setDensity(0); // explicit mass properties set on body below
    this.fuselageCollider = this.world.createCollider(fuselageDesc, this.aircraftBody);

    // Wing collider (gives realistic wingtip impact envelope)
    const wingDesc = RAPIER.ColliderDesc.cuboid(wingHalfSpan, 0.14, 0.72)
      .setTranslation(0, 0.55, -0.15)
      .setFriction(0.35)
      .setRestitution(0.05)
      .setDensity(0);
    this.wingCollider = this.world.createCollider(wingDesc, this.aircraftBody);

    // Explicit mass & principal inertia tensor matching aircraft spec
    this.aircraftBody.setAdditionalMassProperties(
      spec.mass,
      { x: 0, y: 0.05, z: -0.1 },
      { x: spec.inertia.x, y: spec.inertia.y, z: spec.inertia.z },
      { x: 0, y: 0, z: 0, w: 1 },
      true
    );
  }

  public setAircraftSpec(spec: AircraftSpec, reseatIfGrounded = true): void {
    this.spec = spec;
    if (this.fuselageCollider) {
      this.world.removeCollider(this.fuselageCollider, false);
    }
    if (this.wingCollider) {
      this.world.removeCollider(this.wingCollider, false);
    }
    this.buildAircraftColliders(spec);

    if (reseatIfGrounded && this.isGrounded && !this.isCrashed) {
      const p = this.aircraftBody.translation();
      const ray = new RAPIER.Ray({ x: p.x, y: p.y + 4, z: p.z }, { x: 0, y: -1, z: 0 });
      const hit = this.world.castRay(
        ray,
        20,
        true,
        undefined,
        undefined,
        undefined,
        this.aircraftBody
      );
      if (hit) {
        const surfaceY = p.y + 4 - hit.timeOfImpact;
        const noseGear = spec.gearSpecs[0];
        const gearRestHeight =
          Math.abs(noseGear.localAttach.y) + noseGear.restLength + noseGear.wheelRadius;
        const targetY = surfaceY + gearRestHeight - 0.12;
        this.aircraftBody.setTranslation({ x: p.x, y: targetY, z: p.z }, true);
        const vel = this.aircraftBody.linvel();
        this.aircraftBody.setLinvel({ x: vel.x, y: 0, z: vel.z }, true);
      }
    }

    this.world.propagateModifiedBodyPositionsToColliders();
  }

  private createInitialTelemetry(): FlightTelemetry {
    return {
      airspeedMs: 0,
      groundSpeedMs: 0,
      altitudeMsl: 0,
      altitudeAgl: 0,
      verticalSpeedMs: 0,
      headingDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      aoaDeg: 0,
      sideslipDeg: 0,
      throttle: 0,
      flaps: 0,
      brakes: 0,
      gLoad: 1,
      isGrounded: true,
      isStalling: false,
      isOverspeed: false,
      isCrashed: false,
      isOnWater: false,
      fbwEnabled: this.fbw.enabled,
      windSpeedMs: 0,
      windHeadingDeg: 0,
      worldPos: { x: 0, y: 0, z: 0 },
    };
  }

  public setHubRunway(runway?: RunwayDefinition): void {
    this.hubRunway = runway ?? HUB_ISLAND.runway!;
  }

  public clearWorldColliders(): void {
    for (const body of this.terrainBodies) {
      this.world.removeRigidBody(body);
    }
    this.terrainBodies.length = 0;
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  public addIslandCollider(island: IslandColliderData, originOffset: OriginOffset): void {
    if (island.vertices.length >= 9 && island.indices.length >= 3) {
      const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
        island.position.x - originOffset.x,
        island.position.y - originOffset.y,
        island.position.z - originOffset.z
      );
      const body = this.world.createRigidBody(bodyDesc);
      const trimesh = RAPIER.ColliderDesc.trimesh(island.vertices, island.indices)
        .setFriction(0.6)
        .setRestitution(0.05);
      this.world.createCollider(trimesh, body);
      this.terrainBodies.push(body);
    }

    if (island.runway) {
      const rw = island.runway;
      const rwBodyDesc = RAPIER.RigidBodyDesc.fixed()
        .setTranslation(
          rw.center.x - originOffset.x,
          rw.elevation - 0.5 - originOffset.y,
          rw.center.z - originOffset.z
        )
        .setRotation({
          x: 0,
          y: Math.sin(-rw.headingRad / 2),
          z: 0,
          w: Math.cos(-rw.headingRad / 2),
        });
      const rwBody = this.world.createRigidBody(rwBodyDesc);
      const rwCollider = RAPIER.ColliderDesc.cuboid(rw.width / 2, 0.5, rw.length / 2)
        .setFriction(0.75)
        .setRestitution(0.0);
      this.world.createCollider(rwCollider, rwBody);
      this.terrainBodies.push(rwBody);
    }
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  public shiftOrigin(dx: number, dz: number): void {
    const p = this.aircraftBody.translation();
    this.aircraftBody.setTranslation({ x: p.x - dx, y: p.y, z: p.z - dz }, true);
    for (const body of this.terrainBodies) {
      const bp = body.translation();
      body.setTranslation({ x: bp.x - dx, y: bp.y, z: bp.z - dz }, false);
    }
    const mp = this.mothershipBody.translation();
    this.mothershipBody.setTranslation({ x: mp.x - dx, y: mp.y, z: mp.z - dz }, false);
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  public updateMothershipBody(
    localPos: Vec3,
    quat: Quat,
    worldVel: Vec3,
    teleport = false
  ): void {
    this.mothershipVelocity = worldVel;
    if (teleport) {
      this.mothershipBody.setTranslation(localPos, false);
      this.mothershipBody.setRotation(quat, false);
      this.world.propagateModifiedBodyPositionsToColliders();
    } else {
      this.mothershipBody.setNextKinematicTranslation(localPos);
      this.mothershipBody.setNextKinematicRotation(quat);
    }
  }

  public setDockControlActive(active: boolean): void {
    this.aircraftBody.setEnabled(!active);
  }

  public syncExternalTransform(
    localPos: Vec3,
    quat: Quat,
    worldVel: Vec3,
    originOffset: OriginOffset,
    throttle: number,
    isGrounded: boolean,
    propRpm: number,
    dt: number
  ): void {
    this.aircraftBody.setTranslation(localPos, false);
    this.aircraftBody.setRotation(quat, false);
    this.aircraftBody.setLinvel(worldVel, false);
    this.aircraftBody.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.world.propagateModifiedBodyPositionsToColliders();

    this.propAngle += (propRpm / 60) * Math.PI * 2 * dt;
    this.lastSurfaces = {
      aileron: 0,
      elevator: 0,
      rudder: 0,
      flaps: 0,
      propRpm,
    };
    this.isGrounded = isGrounded;
    this.isCrashed = false;
    this.isOnWater = false;

    const euler = computeEulerFromQuat(quat);
    const speed = Math.hypot(worldVel.x, worldVel.y, worldVel.z);
    const horizSpeed = Math.hypot(worldVel.x, worldVel.z);
    const worldPos: Vec3 = {
      x: localPos.x + originOffset.x,
      y: localPos.y + originOffset.y,
      z: localPos.z + originOffset.z,
    };

    this.lastTelemetry = {
      ...this.lastTelemetry,
      airspeedMs: speed,
      groundSpeedMs: horizSpeed,
      altitudeMsl: worldPos.y,
      altitudeAgl: isGrounded ? 0 : Math.max(0, worldPos.y),
      verticalSpeedMs: worldVel.y,
      headingDeg: euler.headingDeg,
      pitchDeg: euler.pitchDeg,
      rollDeg: euler.rollDeg,
      aoaDeg: 0,
      sideslipDeg: 0,
      throttle,
      flaps: 0,
      brakes: isGrounded ? 1 : 0,
      gLoad: 1,
      isGrounded,
      isStalling: false,
      isOverspeed: false,
      isCrashed: false,
      isOnWater: false,
      fbwEnabled: this.fbw.enabled,
      worldPos,
    };
  }

  public resetToRunway(originOffset: OriginOffset = { x: 0, y: 0, z: 0 }): void {
    this.aircraftBody.setEnabled(true);
    const rw = this.hubRunway;
    // Spawn near the south end of Hub runway facing north (-Z)
    const startWorldZ = rw.center.z + rw.length * 0.40;
    const gearRestHeight = Math.abs(this.spec.gearSpecs[0].localAttach.y) + this.spec.gearSpecs[0].restLength + this.spec.gearSpecs[0].wheelRadius;
    const startWorldY = rw.elevation + gearRestHeight - 0.12;

    this.aircraftBody.setTranslation(
      {
        x: rw.center.x - originOffset.x,
        y: startWorldY - originOffset.y,
        z: startWorldZ - originOffset.z,
      },
      true
    );
    this.aircraftBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.aircraftBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.aircraftBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.aircraftBody.resetForces(true);
    this.aircraftBody.resetTorques(true);
    this.world.propagateModifiedBodyPositionsToColliders();

    this.fbw.reset();
    this.isCrashed = false;
    this.isGrounded = true;
    this.isOnWater = false;
  }

  public resetToAirStart(originOffset: OriginOffset = { x: 0, y: 0, z: 0 }): void {
    this.aircraftBody.setEnabled(true);
    // Airborne south of Hub Island flying north at cruise speed (62 m/s)
    this.aircraftBody.setTranslation(
      {
        x: -originOffset.x,
        y: 210 - originOffset.y,
        z: 680 - originOffset.z,
      },
      true
    );
    this.aircraftBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.aircraftBody.setLinvel({ x: 0, y: 0, z: -62 }, true);
    this.aircraftBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.aircraftBody.resetForces(true);
    this.aircraftBody.resetTorques(true);
    this.world.propagateModifiedBodyPositionsToColliders();

    this.fbw.reset();
    this.isCrashed = false;
    this.isGrounded = false;
    this.isOnWater = false;
  }

  public spawnAt(payload: SpawnAtPayload, originOffset: OriginOffset = { x: 0, y: 0, z: 0 }): void {
    this.aircraftBody.setEnabled(true);
    this.aircraftBody.setTranslation(
      {
        x: payload.position.x - originOffset.x,
        y: payload.position.y - originOffset.y,
        z: payload.position.z - originOffset.z,
      },
      true
    );
    this.aircraftBody.setRotation(payload.quaternion, true);
    this.aircraftBody.setLinvel(payload.linearVelocity, true);
    this.aircraftBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.aircraftBody.resetForces(true);
    this.aircraftBody.resetTorques(true);
    this.world.propagateModifiedBodyPositionsToColliders();

    this.fbw.reset();
    this.isCrashed = false;
    this.isGrounded = false;
    this.isOnWater = false;

    const airspeedMs = Math.hypot(
      payload.linearVelocity.x,
      payload.linearVelocity.y,
      payload.linearVelocity.z
    );
    const euler = computeEulerFromQuat(payload.quaternion);
    this.lastTelemetry = {
      ...this.lastTelemetry,
      airspeedMs,
      groundSpeedMs: Math.hypot(payload.linearVelocity.x, payload.linearVelocity.z),
      altitudeMsl: payload.position.y,
      altitudeAgl: Math.max(0, payload.position.y),
      verticalSpeedMs: payload.linearVelocity.y,
      headingDeg: euler.headingDeg,
      pitchDeg: euler.pitchDeg,
      rollDeg: euler.rollDeg,
      throttle: payload.throttle,
      isGrounded: false,
      isCrashed: false,
      isOnWater: false,
      worldPos: { ...payload.position },
    };
  }

  public step(rawInput: ControlInput, dt: number, originOffset: OriginOffset): void {
    this.simTime += dt;
    this.world.timestep = dt;

    const pos = this.aircraftBody.translation();
    const rot = this.aircraftBody.rotation();
    const linVel = this.aircraftBody.linvel();
    const angVel = this.aircraftBody.angvel();

    const worldPos: Vec3 = {
      x: pos.x + originOffset.x,
      y: pos.y + originOffset.y,
      z: pos.z + originOffset.z,
    };

    if (this.isCrashed) {
      // Gently dampen wreckage after crash
      this.aircraftBody.setLinvel(
        { x: linVel.x * 0.94, y: linVel.y * 0.94, z: linVel.z * 0.94 },
        true
      );
      this.aircraftBody.setAngvel(
        { x: angVel.x * 0.9, y: angVel.y * 0.9, z: angVel.z * 0.9 },
        true
      );
      this.lastTelemetry = {
        ...this.lastTelemetry,
        isCrashed: true,
        throttle: 0,
        worldPos,
      };
      return;
    }

    // Raycast straight down from aircraft center to measure AGL
    const groundRay = new RAPIER.Ray({ x: pos.x, y: pos.y, z: pos.z }, { x: 0, y: -1, z: 0 });
    const groundHit = this.world.castRay(
      groundRay,
      500,
      true,
      undefined,
      undefined,
      undefined,
      this.aircraftBody
    );
    const waveY = this.sampleWaveHeight(worldPos.x, worldPos.z, this.simTime);
    const surfaceY = groundHit ? Math.max(waveY, pos.y - groundHit.timeOfImpact) : waveY;
    const altitudeAgl = Math.max(0, pos.y - surfaceY);

    // Compute wind and pre-estimate AoA for Fly-by-Wire AoA limiter
    const wind = computeWindVelocity(worldPos, this.simTime);
    const vAirLocal = quatInvRotateVec(rot, {
      x: linVel.x - wind.x,
      y: linVel.y - wind.y,
      z: linVel.z - wind.z,
    });
    const approxAoa = Math.atan2(-vAirLocal.y, Math.max(0.1, -vAirLocal.z));
    const approxAirspeed = Math.hypot(vAirLocal.x, vAirLocal.y, vAirLocal.z);

    // Apply Fly-by-Wire filtering
    const input = this.fbw.filter(rawInput, {
      quaternion: rot,
      aoaRad: approxAoa,
      isGrounded: this.isGrounded,
      airspeedMs: approxAirspeed,
      spec: this.spec,
      dt,
    });

    // Clear previous step's forces
    this.aircraftBody.resetForces(true);
    this.aircraftBody.resetTorques(true);

    // 6-DOF aerodynamic forces & torques
    const aero = computeAeroForcesAndTorques(
      {
        worldPos,
        quaternion: rot,
        linearVelocity: linVel,
        angularVelocity: angVel,
        timeSec: this.simTime,
      },
      input,
      this.spec,
      wind,
      altitudeAgl
    );

    this.aircraftBody.addForce(aero.worldForce, true);
    this.aircraftBody.addTorque(aero.worldTorque, true);

    // 3-point raycast landing gear suspension, friction, braking & nose-wheel steering
    let gearContacts = 0;
    const localUp = quatRotateVec(rot, { x: 0, y: 1, z: 0 });
    const rayDir = { x: -localUp.x, y: -localUp.y, z: -localUp.z };

    for (const gear of this.spec.gearSpecs) {
      const attachOffset = quatRotateVec(rot, gear.localAttach);
      const attachWorld = {
        x: pos.x + attachOffset.x,
        y: pos.y + attachOffset.y,
        z: pos.z + attachOffset.z,
      };
      const maxLen = gear.restLength + gear.wheelRadius;
      const ray = new RAPIER.Ray(attachWorld, rayDir);
      const hit = this.world.castRay(
        ray,
        maxLen,
        true,
        undefined,
        undefined,
        undefined,
        this.aircraftBody
      );

      if (hit && hit.timeOfImpact <= maxLen) {
        gearContacts++;
        const compression = clamp(maxLen - hit.timeOfImpact, 0, gear.restLength + 0.35);

        // Velocity at wheel contact point: v + w x r (relative to moving deck if on mothership)
        const isMothershipHit = this.mothershipColliderHandles.has(hit.collider.handle);
        const vPoint: Vec3 = {
          x:
            linVel.x +
            (angVel.y * attachOffset.z - angVel.z * attachOffset.y) -
            (isMothershipHit ? this.mothershipVelocity.x : 0),
          y:
            linVel.y +
            (angVel.z * attachOffset.x - angVel.x * attachOffset.z) -
            (isMothershipHit ? this.mothershipVelocity.y : 0),
          z:
            linVel.z +
            (angVel.x * attachOffset.y - angVel.y * attachOffset.x) -
            (isMothershipHit ? this.mothershipVelocity.z : 0),
        };
        const compVel = -(vPoint.x * localUp.x + vPoint.y * localUp.y + vPoint.z * localUp.z);
        const springForce = clamp(
          gear.stiffness * compression + gear.damping * compVel,
          0,
          gear.maxForce
        );

        // Apply suspension normal force at contact offset
        const fn: Vec3 = {
          x: localUp.x * springForce,
          y: localUp.y * springForce,
          z: localUp.z * springForce,
        };
        this.aircraftBody.addForceAtPoint(fn, attachWorld, true);

        // Rolling resistance, wheel braking, lateral tire grip
        const vLocalPt = quatInvRotateVec(rot, vPoint);
        const rollingCoeff = gear.braked ? 0.022 + input.brakes * 0.45 : 0.022;
        const fLong = -Math.sign(vLocalPt.z) * Math.min(Math.abs(vLocalPt.z) * 1800, rollingCoeff * springForce);
        const fLat = clamp(-vLocalPt.x * 2200, -springForce * 0.85, springForce * 0.85);

        const tireWorld = quatRotateVec(rot, { x: fLat, y: 0, z: fLong });
        this.aircraftBody.addForceAtPoint(tireWorld, attachWorld, true);

        // Nose-wheel steering on ground (yaw right = -Y torque)
        if (gear.steerable && Math.abs(vLocalPt.z) > 0.6) {
          const steerSpeedFactor = clamp(Math.abs(vLocalPt.z) / 8, 0, 1);
          const steerTorqueY = -input.yaw * 3200 * steerSpeedFactor;
          this.aircraftBody.addTorque({ x: 0, y: steerTorqueY, z: 0 }, true);
        }

        // Check hard landing impact
        if (compVel > 13.5 && springForce >= gear.maxForce * 0.98) {
          this.isCrashed = true;
        }
      }
    }

    // Water buoyancy / skimming & ocean impact detection
    const localWaveY = this.sampleWaveHeight(worldPos.x, worldPos.z, this.simTime);
    const immersion = localWaveY - (pos.y - 0.85);
    let onWater = false;
    if (immersion > 0) {
      onWater = true;
      const verticalSpeed = linVel.y;
      const speed = Math.hypot(linVel.x, linVel.y, linVel.z);
      // Steep or very fast water crash
      if (verticalSpeed < -14 && speed > 28) {
        this.isCrashed = true;
      } else {
        // Gentle buoyant cushion + hydrodynamic drag so seaplane/ditching feels plausible
        const buoyForce = clamp(immersion * 16500 - linVel.y * 5500, 0, 48000);
        this.aircraftBody.addForce({ x: 0, y: buoyForce, z: 0 }, true);
        const drag = 0.08 * immersion * 1500;
        this.aircraftBody.addForce(
          { x: -linVel.x * drag, y: -linVel.y * drag * 0.5, z: -linVel.z * drag },
          true
        );
      }
    }

    // Fuselage/wing terrain crash guard (high vertical drop or inverted on ground)
    if (altitudeAgl < 0.75 && !onWater) {
      const uprightDot = localUp.y;
      if (uprightDot < 0.25 && Math.hypot(linVel.x, linVel.y, linVel.z) > 10) {
        this.isCrashed = true;
      }
    }

    // Step Rapier simulation
    this.world.step();

    // Update control surface animation state
    const propRpm = 600 + input.throttle * 2100 + clamp(aero.airspeedMs * 5, 0, 350);
    this.propAngle += (propRpm / 60) * Math.PI * 2 * dt;
    this.lastSurfaces = {
      aileron: input.roll,
      elevator: input.pitch,
      rudder: input.yaw,
      flaps: input.flaps,
      propRpm,
    };

    this.isGrounded = gearContacts > 0;
    this.isOnWater = onWater;

    // Update telemetry snapshot
    const newPos = this.aircraftBody.translation();
    const newRot = this.aircraftBody.rotation();
    const newLinVel = this.aircraftBody.linvel();
    const euler = computeEulerFromQuat(newRot);
    const windSpeedMs = Math.hypot(wind.x, wind.z);
    let windHeadingDeg = (Math.atan2(wind.x, -wind.z) * 180) / Math.PI;
    if (windHeadingDeg < 0) windHeadingDeg += 360;

    this.lastTelemetry = {
      airspeedMs: aero.airspeedMs,
      groundSpeedMs: Math.hypot(newLinVel.x, newLinVel.z),
      altitudeMsl: newPos.y + originOffset.y,
      altitudeAgl,
      verticalSpeedMs: newLinVel.y,
      headingDeg: euler.headingDeg,
      pitchDeg: euler.pitchDeg,
      rollDeg: euler.rollDeg,
      aoaDeg: aero.aoaDeg,
      sideslipDeg: aero.sideslipDeg,
      throttle: input.throttle,
      flaps: input.flaps,
      brakes: input.brakes,
      gLoad: aero.gLoad,
      isGrounded: this.isGrounded,
      isStalling: aero.isStalling && !this.isGrounded,
      isOverspeed: aero.airspeedMs > this.spec.maxSpeedMs * 0.92,
      isCrashed: this.isCrashed,
      isOnWater: this.isOnWater,
      fbwEnabled: this.fbw.enabled,
      windSpeedMs,
      windHeadingDeg,
      worldPos: {
        x: newPos.x + originOffset.x,
        y: newPos.y + originOffset.y,
        z: newPos.z + originOffset.z,
      },
    };
  }

  public getTransformState(): PlayerTransformState {
    const p = this.aircraftBody.translation();
    const q = this.aircraftBody.rotation();
    const lv = this.aircraftBody.linvel();
    const av = this.aircraftBody.angvel();
    return {
      position: { x: p.x, y: p.y, z: p.z },
      quaternion: { x: q.x, y: q.y, z: q.z, w: q.w },
      linearVelocity: { x: lv.x, y: lv.y, z: lv.z },
      angularVelocity: { x: av.x, y: av.y, z: av.z },
      throttle: this.lastTelemetry.throttle,
      surfaces: this.lastSurfaces,
    };
  }

  public getTelemetry(): FlightTelemetry {
    return this.lastTelemetry;
  }

  public getPropAngle(): number {
    return this.propAngle;
  }

  public dispose(): void {
    this.world.free();
  }
}
