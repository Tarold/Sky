import * as THREE from 'three';
import {
  HANGAR_SLOTS,
  ZANBANI_CONFIG,
  computeHangarSlotWorldTransform,
  computeMothershipLaunchSpawn,
  evaluateHangarApproach,
  mothershipLocalToWorld,
  sampleMothershipPose,
  worldToMothershipLocal,
  type HangarApproachStatus,
  type MothershipDockPhase,
  type MothershipPose,
  type Quat,
  type SpawnAtPayload,
  type Vec3,
} from '@sky/shared';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

const AFT_LOCAL_QUAT = new THREE.Quaternion(0, 1, 0, 0); // faces +Z (out rear bay)

export interface ExternalControlOutput {
  worldPos: Vec3;
  quat: Quat;
  worldVel: Vec3;
  throttle: number;
  isGrounded: boolean;
  propRpm: number;
  releaseLaunch?: SpawnAtPayload;
}

/**
 * Manages synchronized circular orbit timing for The Zanbani and the client-side
 * docking / docked / launching state machine inside the hollow rear hangar bay.
 */
export class MothershipController {
  private worldTimeSec = 0;
  private serverTargetTimeSec: number | null = null;
  private pose: MothershipPose = sampleMothershipPose(0);

  private phase: MothershipDockPhase = 'flying';
  private slot = -1;
  private transitionTimer = 0;
  private launchCooldownSec = 0;

  private readonly startLocalPos = new THREE.Vector3();
  private readonly startLocalQuat = new THREE.Quaternion();
  private readonly tmpLocalPos = new THREE.Vector3();
  private readonly tmpLocalQuat = new THREE.Quaternion();
  private readonly tmpShipQuat = new THREE.Quaternion();
  private readonly tmpWorldQuat = new THREE.Quaternion();
  private readonly tmpFwd = new THREE.Vector3();

  private static readonly DOCKING_DURATION_SEC = 1.2;
  private static readonly LAUNCH_DURATION_SEC = 0.75;
  private static readonly LAUNCH_COOLDOWN_SEC = 4.0;

  public syncServerTime(serverWorldTimeSec: number): void {
    if (!Number.isFinite(serverWorldTimeSec)) return;
    if (
      this.serverTargetTimeSec === null ||
      Math.abs(serverWorldTimeSec - this.worldTimeSec) > 1.5
    ) {
      this.worldTimeSec = serverWorldTimeSec;
      this.serverTargetTimeSec = serverWorldTimeSec;
      this.pose = sampleMothershipPose(this.worldTimeSec);
      return;
    }
    // 80 ms deadband ignores normal network latency jitter
    if (Math.abs(serverWorldTimeSec - this.worldTimeSec) > 0.08) {
      this.serverTargetTimeSec = serverWorldTimeSec;
    }
  }

  public advanceTime(dt: number): MothershipPose {
    this.worldTimeSec += dt;
    if (this.serverTargetTimeSec !== null) {
      // Advance our target estimate along with local clock and gently slew to reduce jitter
      this.serverTargetTimeSec += dt;
      const err = this.serverTargetTimeSec - this.worldTimeSec;
      if (Math.abs(err) > 1.5) {
        this.worldTimeSec = this.serverTargetTimeSec;
      } else if (Math.abs(err) > 0.04) {
        this.worldTimeSec += err * Math.min(1, dt * 0.6);
      }
    }
    if (this.launchCooldownSec > 0) {
      this.launchCooldownSec = Math.max(0, this.launchCooldownSec - dt);
    }
    this.pose = sampleMothershipPose(this.worldTimeSec);
    return this.pose;
  }

  /**
   * Pure read-only pose query at continuous render time (worldTimeSec + remainderSec).
   * Does not mutate controller state.
   */
  public getRenderPose(remainderSec: number): MothershipPose {
    return sampleMothershipPose(this.worldTimeSec + Math.max(0, remainderSec));
  }

  /**
   * Pure read-only external aircraft transform at continuous render time so
   * mothershipMesh, player aircraft, hangar camera, and docked remote pilots
   * all render at the exact same instant.
   */
  public getRenderExternalTransform(
    remainderSec: number,
    gearRestHeight: number
  ): { pose: MothershipPose; worldPos: Vec3; quat: Quat } {
    const safeRem = Math.max(0, remainderSec);
    const pose = this.getRenderPose(safeRem);
    const slotIdx = Math.max(0, this.slot) % HANGAR_SLOTS.length;
    const slotDef = HANGAR_SLOTS[slotIdx];
    const padY = ZANBANI_CONFIG.hangar.deckY + gearRestHeight;

    this.tmpShipQuat.set(
      pose.quaternion.x,
      pose.quaternion.y,
      pose.quaternion.z,
      pose.quaternion.w
    );

    if (this.phase === 'docking') {
      const t = clamp(
        (this.transitionTimer + safeRem) / MothershipController.DOCKING_DURATION_SEC,
        0,
        1
      );
      const ease = smoothstep(t);
      this.tmpLocalPos.set(
        THREE.MathUtils.lerp(this.startLocalPos.x, slotDef.x, ease),
        THREE.MathUtils.lerp(this.startLocalPos.y, padY, ease),
        THREE.MathUtils.lerp(this.startLocalPos.z, slotDef.z, ease)
      );
      this.tmpLocalQuat.copy(this.startLocalQuat).slerp(AFT_LOCAL_QUAT, ease);
      this.tmpWorldQuat.copy(this.tmpShipQuat).multiply(this.tmpLocalQuat);
      return {
        pose,
        worldPos: mothershipLocalToWorld(
          { x: this.tmpLocalPos.x, y: this.tmpLocalPos.y, z: this.tmpLocalPos.z },
          pose
        ),
        quat: {
          x: this.tmpWorldQuat.x,
          y: this.tmpWorldQuat.y,
          z: this.tmpWorldQuat.z,
          w: this.tmpWorldQuat.w,
        },
      };
    }

    if (this.phase === 'launching') {
      const t = clamp(
        (this.transitionTimer + safeRem) / MothershipController.LAUNCH_DURATION_SEC,
        0,
        1
      );
      const easeIn = t * t;
      this.tmpLocalPos.set(
        THREE.MathUtils.lerp(slotDef.x, 0, easeIn),
        THREE.MathUtils.lerp(padY, padY + 0.5, easeIn),
        THREE.MathUtils.lerp(slotDef.z, ZANBANI_CONFIG.hangar.launchExitZ, easeIn)
      );
      this.tmpWorldQuat.copy(this.tmpShipQuat).multiply(AFT_LOCAL_QUAT);
      return {
        pose,
        worldPos: mothershipLocalToWorld(
          { x: this.tmpLocalPos.x, y: this.tmpLocalPos.y, z: this.tmpLocalPos.z },
          pose
        ),
        quat: {
          x: this.tmpWorldQuat.x,
          y: this.tmpWorldQuat.y,
          z: this.tmpWorldQuat.z,
          w: this.tmpWorldQuat.w,
        },
      };
    }

    const parked = computeHangarSlotWorldTransform(slotIdx, pose, gearRestHeight);
    return {
      pose,
      worldPos: parked.position,
      quat: parked.quaternion,
    };
  }

  public getPose(): MothershipPose {
    return this.pose;
  }

  public getPhase(): MothershipDockPhase {
    return this.phase;
  }

  public getSlot(): number {
    return this.slot;
  }

  public isExternallyControlled(): boolean {
    return this.phase !== 'flying';
  }

  public setAssignedSlot(slot: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot >= ZANBANI_CONFIG.slotCount) return;
    this.slot = slot;
  }

  public forceFlying(clearCooldown = false): void {
    this.phase = 'flying';
    this.slot = -1;
    this.transitionTimer = 0;
    if (clearCooldown) {
      this.launchCooldownSec = 0;
    }
  }

  public dockImmediately(slotIndex: number): void {
    const wrapped =
      ((Math.floor(slotIndex) % ZANBANI_CONFIG.slotCount) + ZANBANI_CONFIG.slotCount) %
      ZANBANI_CONFIG.slotCount;
    this.phase = 'docked';
    this.slot = wrapped;
    this.transitionTimer = 0;
    this.launchCooldownSec = 0;
  }

  public startDockingFromFlight(
    playerWorldPos: Vec3,
    playerQuat: Quat,
    preferredSlot = 0
  ): void {
    const localPos = worldToMothershipLocal(playerWorldPos, this.pose);
    this.startLocalPos.set(localPos.x, localPos.y, localPos.z);

    this.tmpShipQuat.set(
      this.pose.quaternion.x,
      this.pose.quaternion.y,
      this.pose.quaternion.z,
      this.pose.quaternion.w
    );
    this.tmpWorldQuat.set(playerQuat.x, playerQuat.y, playerQuat.z, playerQuat.w);
    this.startLocalQuat.copy(this.tmpShipQuat).invert().multiply(this.tmpWorldQuat);

    this.slot =
      ((Math.floor(preferredSlot) % ZANBANI_CONFIG.slotCount) + ZANBANI_CONFIG.slotCount) %
      ZANBANI_CONFIG.slotCount;
    this.phase = 'docking';
    this.transitionTimer = 0;
  }

  public startLaunch(): boolean {
    if (this.phase !== 'docked') return false;
    const slotDef = HANGAR_SLOTS[Math.max(0, this.slot) % HANGAR_SLOTS.length];
    this.startLocalPos.set(slotDef.x, ZANBANI_CONFIG.hangar.deckY, slotDef.z);
    this.startLocalQuat.copy(AFT_LOCAL_QUAT);
    this.phase = 'launching';
    this.transitionTimer = 0;
    return true;
  }

  public stepExternalControl(dt: number, gearRestHeight: number): ExternalControlOutput {
    const pose = this.pose;
    const slotIdx = Math.max(0, this.slot) % HANGAR_SLOTS.length;
    const slotDef = HANGAR_SLOTS[slotIdx];
    const padY = ZANBANI_CONFIG.hangar.deckY + gearRestHeight;

    this.tmpShipQuat.set(
      pose.quaternion.x,
      pose.quaternion.y,
      pose.quaternion.z,
      pose.quaternion.w
    );

    if (this.phase === 'docking') {
      this.transitionTimer += dt;
      const t = clamp(this.transitionTimer / MothershipController.DOCKING_DURATION_SEC, 0, 1);
      const ease = smoothstep(t);

      this.tmpLocalPos.set(
        THREE.MathUtils.lerp(this.startLocalPos.x, slotDef.x, ease),
        THREE.MathUtils.lerp(this.startLocalPos.y, padY, ease),
        THREE.MathUtils.lerp(this.startLocalPos.z, slotDef.z, ease)
      );
      this.tmpLocalQuat.copy(this.startLocalQuat).slerp(AFT_LOCAL_QUAT, ease);
      this.tmpWorldQuat.copy(this.tmpShipQuat).multiply(this.tmpLocalQuat);

      const worldPos = mothershipLocalToWorld(
        { x: this.tmpLocalPos.x, y: this.tmpLocalPos.y, z: this.tmpLocalPos.z },
        pose
      );

      if (t >= 1) {
        this.phase = 'docked';
        this.transitionTimer = 0;
      }

      return {
        worldPos,
        quat: {
          x: this.tmpWorldQuat.x,
          y: this.tmpWorldQuat.y,
          z: this.tmpWorldQuat.z,
          w: this.tmpWorldQuat.w,
        },
        worldVel: { ...pose.velocity },
        throttle: (1 - ease) * 0.35,
        isGrounded: t >= 0.92,
        propRpm: THREE.MathUtils.lerp(1300, 420, ease),
      };
    }

    if (this.phase === 'launching') {
      this.transitionTimer += dt;
      const t = clamp(this.transitionTimer / MothershipController.LAUNCH_DURATION_SEC, 0, 1);
      const easeIn = t * t;

      const targetX = 0;
      const targetY = padY + 0.5;
      const targetZ = ZANBANI_CONFIG.hangar.launchExitZ;

      this.tmpLocalPos.set(
        THREE.MathUtils.lerp(slotDef.x, targetX, easeIn),
        THREE.MathUtils.lerp(padY, targetY, easeIn),
        THREE.MathUtils.lerp(slotDef.z, targetZ, easeIn)
      );
      this.tmpWorldQuat.copy(this.tmpShipQuat).multiply(AFT_LOCAL_QUAT);

      const worldPos = mothershipLocalToWorld(
        { x: this.tmpLocalPos.x, y: this.tmpLocalPos.y, z: this.tmpLocalPos.z },
        pose
      );

      const launchSpeed = THREE.MathUtils.lerp(0, 62, easeIn);
      const worldVel: Vec3 = {
        x: pose.velocity.x - pose.forward.x * launchSpeed,
        y: pose.velocity.y - 2.0 * easeIn,
        z: pose.velocity.z - pose.forward.z * launchSpeed,
      };

      if (t >= 1) {
        const releaseLaunch = computeMothershipLaunchSpawn(pose);
        this.phase = 'flying';
        this.slot = -1;
        this.transitionTimer = 0;
        this.launchCooldownSec = MothershipController.LAUNCH_COOLDOWN_SEC;
        return {
          worldPos: releaseLaunch.position,
          quat: releaseLaunch.quaternion,
          worldVel: releaseLaunch.linearVelocity,
          throttle: releaseLaunch.throttle,
          isGrounded: false,
          propRpm: 2600,
          releaseLaunch,
        };
      }

      return {
        worldPos,
        quat: {
          x: this.tmpWorldQuat.x,
          y: this.tmpWorldQuat.y,
          z: this.tmpWorldQuat.z,
          w: this.tmpWorldQuat.w,
        },
        worldVel,
        throttle: THREE.MathUtils.lerp(0.15, 0.78, t),
        isGrounded: t < 0.65,
        propRpm: THREE.MathUtils.lerp(600, 2600, t),
      };
    }

    // phase === 'docked'
    const parked = computeHangarSlotWorldTransform(slotIdx, pose, gearRestHeight);
    return {
      worldPos: parked.position,
      quat: parked.quaternion,
      worldVel: parked.linearVelocity,
      throttle: 0,
      isGrounded: true,
      propRpm: 420,
    };
  }

  public evaluateFlightApproach(
    playerWorldPos: Vec3,
    playerQuat: Quat,
    playerWorldVel: Vec3,
    isCrashed: boolean
  ): HangarApproachStatus & { shouldCapture: boolean } {
    this.tmpWorldQuat.set(playerQuat.x, playerQuat.y, playerQuat.z, playerQuat.w);
    this.tmpFwd.set(0, 0, -1).applyQuaternion(this.tmpWorldQuat);

    const status = evaluateHangarApproach(
      playerWorldPos,
      { x: this.tmpFwd.x, y: this.tmpFwd.y, z: this.tmpFwd.z },
      playerWorldVel,
      this.pose
    );

    const shouldCapture = !isCrashed && this.launchCooldownSec <= 0 && status.canDockNow;
    return {
      ...status,
      shouldCapture,
    };
  }
}
