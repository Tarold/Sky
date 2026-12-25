import * as THREE from 'three';
import type { AircraftAirframe, CameraMode } from '@sky/shared';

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
  private readonly currentUp = new THREE.Vector3(0, 1, 0);
  private initialized = false;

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

  public setAircraftDimensions(airframe: AircraftAirframe): void {
    const scale = clamp(airframe.wingspan / 11.0, 0.85, 1.85);
    this.chaseScale = scale;
    this.orbitDist = 17 * scale;
    this.cockpitEyeOffset.set(
      0,
      Math.max(0.55, airframe.fuselageHeight * 0.68),
      -airframe.fuselageLength * 0.09
    );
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
    this.update(targetPos, targetQuat, 0, 1);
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
    const desiredPos = targetPos.clone().add(rotatedOffset.applyQuaternion(camQuat));
    desiredPos.y = Math.max(2.2, desiredPos.y);

    const desiredLook = targetPos.clone().addScaledVector(fwd, 9).add(new THREE.Vector3(0, 0.8, 0));
    const desiredUp = new THREE.Vector3(0, 1, 0).lerp(up, 0.25).normalize();

    if (!this.initialized) {
      this.currentPos.copy(desiredPos);
      this.currentLook.copy(desiredLook);
      this.currentUp.copy(desiredUp);
      this.initialized = true;
    } else {
      const posAlpha = 1 - Math.exp(-dt * 8.5);
      const lookAlpha = 1 - Math.exp(-dt * 12.0);
      this.currentPos.lerp(desiredPos, posAlpha);
      this.currentLook.lerp(desiredLook, lookAlpha);
      this.currentUp.lerp(desiredUp, posAlpha * 0.7).normalize();
    }

    this.camera.position.copy(this.currentPos);
    this.camera.up.copy(this.currentUp);
    this.camera.lookAt(this.currentLook);

    const targetFov = 58 + clamp(airspeedMs / 95, 0, 1) * 14;
    this.camera.fov += (targetFov - this.camera.fov) * clamp(dt * 5, 0, 1);
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
  }
}
