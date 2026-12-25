import * as THREE from 'three';
import { computeCockpitEyeOffset, type AircraftDesign, type CameraMode } from '@sky/shared';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Multi-mode flight camera:
 * - chase: smooth spring-damped third-person follow with speed-reactive FOV & mouse look
 * - cockpit: crisp over-cowling forward view
 * - orbit: free mouse-drag orbit around the aircraft
 */
export class FlightCamera {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'chase';

  private readonly currentPos = new THREE.Vector3(0, 20, 200);
  private readonly currentLook = new THREE.Vector3(0, 12, 180);
  private readonly currentOffset = new THREE.Vector3(0, 3.6, 13.5);
  private readonly currentLookOffset = new THREE.Vector3(0, 0.8, -9);
  private readonly currentUp = new THREE.Vector3(0, 1, 0);
  private readonly hangarLocalPos = new THREE.Vector3();
  private readonly hangarLocalLook = new THREE.Vector3();
  private initialized = false;
  private hangarInitialized = false;

  private orbitYaw = 0;
  private orbitPitch = 0.22;
  private orbitDist = 17;
  private cockpitEyeOffset = new THREE.Vector3(0, 0.78, -0.65);
  private chaseScale = 1.0;
  private isDragging = false;
  private lastX = 0;
  private lastY = 0;
  private readonly domElement: HTMLElement;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.bindEvents();
  }

  private readonly handlePointerDown = (e: PointerEvent) => {
    if (e.button === 0 || e.button === 2) {
      this.isDragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  };

  private readonly handlePointerMove = (e: PointerEvent) => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.orbitYaw -= dx * 0.0055;
    this.orbitPitch = clamp(this.orbitPitch + dy * 0.0045, -0.35, 1.25);
  };

  private readonly handlePointerUp = () => {
    this.isDragging = false;
  };

  private bindEvents(): void {
    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
  }

  public setAircraftDesign(design: AircraftDesign): void {
    const scale = clamp(design.airframe.wingspan / 11.0, 0.85, 1.85);
    this.chaseScale = scale;
    this.orbitDist = 17 * scale;
    const eye = computeCockpitEyeOffset(design);
    this.cockpitEyeOffset.set(eye.x, eye.y, eye.z);
  }

  public shiftOrigin(dx: number, dz: number): void {
    this.currentPos.x -= dx;
    this.currentPos.z -= dz;
    this.currentLook.x -= dx;
    this.currentLook.z -= dz;
    this.camera.position.x -= dx;
    this.camera.position.z -= dz;
  }

  public snapToTarget(targetPos: THREE.Vector3, targetQuat: THREE.Quaternion): void {
    this.initialized = false;
    this.hangarInitialized = false;
    this.update(targetPos, targetQuat, 0, 1);
  }

  public snapHangarView(
    aircraftLocalPos: THREE.Vector3,
    mothershipLocalPos: THREE.Vector3,
    mothershipQuat: THREE.Quaternion
  ): void {
    this.initialized = false;
    this.hangarInitialized = false;
    this.updateHangarView(aircraftLocalPos, mothershipLocalPos, mothershipQuat, 1);
  }

  public cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'cockpit', 'orbit'];
    const idx = order.indexOf(this.mode);
    this.mode = order[(idx + 1) % order.length];
    return this.mode;
  }

  public update(
    targetPos: THREE.Vector3,
    targetQuat: THREE.Quaternion,
    airspeedMs: number,
    dt: number
  ): void {
    this.hangarInitialized = false;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(targetQuat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(targetQuat);

    if (this.mode === 'cockpit') {
      const eyeOffset = this.cockpitEyeOffset.clone().applyQuaternion(targetQuat);
      const lookOffset = new THREE.Vector3(0, this.cockpitEyeOffset.y * 0.7, -28).applyQuaternion(targetQuat);
      this.camera.position.copy(targetPos).add(eyeOffset);
      this.camera.up.copy(up);
      this.camera.lookAt(targetPos.clone().add(lookOffset));
      const targetFov = 68 + clamp(airspeedMs / 100, 0, 1) * 10;
      this.camera.fov += (targetFov - this.camera.fov) * clamp(dt * 8, 0, 1);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.mode === 'orbit') {
      const offset = new THREE.Vector3(
        Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist,
        Math.sin(this.orbitPitch) * this.orbitDist + 1.5,
        Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist
      );
      this.camera.position.copy(targetPos).add(offset);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(targetPos);
      return;
    }

    // Smooth auto-recenter for mouse look in chase mode when not dragging
    if (!this.isDragging) {
      const recenter = clamp(dt * 2.2, 0, 1);
      this.orbitYaw += (0 - this.orbitYaw) * recenter;
      this.orbitPitch += (0.20 - this.orbitPitch) * recenter;
    }

    const baseOffset = new THREE.Vector3(0, 3.6 * this.chaseScale, 13.5 * this.chaseScale);
    const rotatedOffset = baseOffset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.orbitYaw);
    rotatedOffset.y = (3.2 + Math.sin(this.orbitPitch) * 6.5) * this.chaseScale;

    // Flatten target forward vector slightly so camera banks gently & stays comfortable
    const horizonFwd = new THREE.Vector3(fwd.x, fwd.y * 0.45, fwd.z).normalize();
    const camQuat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, -1),
      horizonFwd
    );
    const desiredOffset = rotatedOffset.applyQuaternion(camQuat);
    const desiredLookOffset = fwd.clone().multiplyScalar(9).add(new THREE.Vector3(0, 0.8, 0));
    const desiredUp = new THREE.Vector3(0, 1, 0).lerp(up, 0.25).normalize();

    // Smooth relative offsets (not world positions) to eliminate velocity-dependent dt jitter
    if (!this.initialized) {
      this.currentOffset.copy(desiredOffset);
      this.currentLookOffset.copy(desiredLookOffset);
      this.currentUp.copy(desiredUp);
      this.initialized = true;
    } else {
      const posAlpha = 1 - Math.exp(-dt * 8.5);
      const lookAlpha = 1 - Math.exp(-dt * 12.0);
      this.currentOffset.lerp(desiredOffset, posAlpha);
      this.currentLookOffset.lerp(desiredLookOffset, lookAlpha);
      this.currentUp.lerp(desiredUp, posAlpha * 0.7).normalize();
    }

    this.currentPos.copy(targetPos).add(this.currentOffset);
    this.currentPos.y = Math.max(2.2, this.currentPos.y);
    this.currentLook.copy(targetPos).add(this.currentLookOffset);

    this.camera.position.copy(this.currentPos);
    this.camera.up.copy(this.currentUp);
    this.camera.lookAt(this.currentLook);

    const targetFov = 58 + clamp(airspeedMs / 95, 0, 1) * 14;
    this.camera.fov += (targetFov - this.camera.fov) * clamp(dt * 5, 0, 1);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Smooth interior hangar orbit camera locked inside The Zanbani's hollow rear bay.
   * Smoothes and clamps strictly in mothership-local space so motion is rock-steady.
   */
  public updateHangarView(
    aircraftLocalPos: THREE.Vector3,
    mothershipLocalPos: THREE.Vector3,
    mothershipQuat: THREE.Quaternion,
    dt: number
  ): void {
    const invShipQuat = mothershipQuat.clone().invert();
    const shipSpaceAircraft = aircraftLocalPos
      .clone()
      .sub(mothershipLocalPos)
      .applyQuaternion(invShipQuat);

    // Default angle looks diagonally across the parked aircraft toward the open rear bay (+Z)
    const yaw = this.orbitYaw + 0.42;
    const pitch = clamp(this.orbitPitch, -0.08, 0.52);
    const dist = clamp(9.5 * this.chaseScale, 7.5, 13.5);

    const desiredShipCam = new THREE.Vector3(
      shipSpaceAircraft.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      shipSpaceAircraft.y + 1.8 + Math.sin(pitch) * dist * 0.65,
      shipSpaceAircraft.z + Math.cos(yaw) * Math.cos(pitch) * dist
    );

    // Clamp strictly inside the hollow hangar interior (x: ±13, y: -5.5..+5.5, z: 16..62)
    desiredShipCam.x = clamp(desiredShipCam.x, -11.2, 11.2);
    desiredShipCam.y = clamp(desiredShipCam.y, -4.0, 4.2);
    desiredShipCam.z = clamp(desiredShipCam.z, 18.0, 60.0);

    const desiredShipLook = shipSpaceAircraft.clone().add(new THREE.Vector3(0, 0.6, 0));

    if (!this.hangarInitialized) {
      if (this.initialized) {
        // Blend smoothly from the incoming chase camera position in ship-local space
        this.hangarLocalPos
          .copy(this.camera.position)
          .sub(mothershipLocalPos)
          .applyQuaternion(invShipQuat);
        this.hangarLocalPos.x = clamp(this.hangarLocalPos.x, -11.2, 11.2);
        this.hangarLocalPos.y = clamp(this.hangarLocalPos.y, -4.0, 4.2);
        this.hangarLocalPos.z = clamp(this.hangarLocalPos.z, 18.0, 74.0);
        this.hangarLocalLook.copy(desiredShipLook);
      } else {
        this.hangarLocalPos.copy(desiredShipCam);
        this.hangarLocalLook.copy(desiredShipLook);
      }
      this.hangarInitialized = true;
      this.initialized = true;
    } else {
      const posAlpha = 1 - Math.exp(-dt * 8.0);
      const lookAlpha = 1 - Math.exp(-dt * 10.0);
      this.hangarLocalPos.lerp(desiredShipCam, posAlpha);
      this.hangarLocalLook.lerp(desiredShipLook, lookAlpha);
    }

    this.currentPos
      .copy(this.hangarLocalPos)
      .applyQuaternion(mothershipQuat)
      .add(mothershipLocalPos);
    this.currentLook
      .copy(this.hangarLocalLook)
      .applyQuaternion(mothershipQuat)
      .add(mothershipLocalPos);
    this.currentUp.set(0, 1, 0);

    // Keep chase offsets synchronized so launching blends cleanly back into flight camera
    this.currentOffset.copy(this.currentPos).sub(aircraftLocalPos);
    this.currentLookOffset.copy(this.currentLook).sub(aircraftLocalPos);

    this.camera.position.copy(this.currentPos);
    this.camera.up.copy(this.currentUp);
    this.camera.lookAt(this.currentLook);

    const targetFov = 62;
    this.camera.fov += (targetFov - this.camera.fov) * clamp(dt * 6, 0, 1);
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
  }
}
