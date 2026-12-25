import type { ControlInput } from '@sky/shared';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function applyDeadzone(value: number, dz = 0.08): number {
  if (Math.abs(value) < dz) return 0;
  return (value - Math.sign(value) * dz) / (1 - dz);
}

function isTextEntryElement(el: EventTarget | Element | null): boolean {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    return true;
  }
  if (el instanceof HTMLInputElement) {
    const t = el.type.toLowerCase();
    return t !== 'range' && t !== 'color' && t !== 'checkbox' && t !== 'button';
  }
  return false;
}

export interface InputCallbacks {
  onToggleFbw: () => void;
  onCycleCamera: () => void;
  onResetRunway: () => void;
  onResetAirStart: () => void;
  onCycleHudMode: () => void;
  onToggleMenu: () => void;
  onToggleLookDev?: () => void;
  onOpenChat?: () => void;
  isBlocked?: () => boolean;
  isDocked?: () => boolean;
  onLaunchFromMothership?: () => void;
}

/**
 * Keyboard + Mouse Wheel + HTML5 Gamepad API input manager.
 */
export class InputManager {
  private readonly keys = new Set<string>();
  public throttle = 0;
  public flaps = 0;
  public invertPitch = false;
  private readonly callbacks: InputCallbacks;

  constructor(callbacks: InputCallbacks) {
    this.callbacks = callbacks;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('blur', this.onBlur);
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;

    // F8 toggles the LookDev drawer even when an input inside it has focus
    if (code === 'F8' && !e.repeat && this.callbacks.onToggleLookDev) {
      e.preventDefault();
      this.callbacks.onToggleLookDev();
      return;
    }

    if (isTextEntryElement(e.target)) {
      return;
    }

    // Escape toggles pause menu even while flight controls are blocked by the open menu
    if (code === 'Escape' && !e.repeat) {
      e.preventDefault();
      this.keys.clear();
      this.callbacks.onToggleMenu();
      return;
    }

    if (this.callbacks.isBlocked?.()) {
      return;
    }

    if (code === 'Enter' && !e.repeat && this.callbacks.onOpenChat) {
      e.preventDefault();
      this.keys.clear();
      this.callbacks.onOpenChat();
      return;
    }

    if (code === 'Space' && !e.repeat && this.callbacks.isDocked?.()) {
      e.preventDefault();
      this.keys.clear();
      this.callbacks.onLaunchFromMothership?.();
      return;
    }

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Tab'
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (code === 'KeyF') {
        this.flaps = this.flaps >= 0.99 ? 0 : Math.min(1, +(this.flaps + 0.5).toFixed(1));
      } else if (code === 'Tab') {
        this.callbacks.onToggleFbw();
      } else if (code === 'KeyC') {
        this.callbacks.onCycleCamera();
      } else if (code === 'KeyR') {
        this.callbacks.onResetRunway();
      } else if (code === 'KeyT') {
        this.callbacks.onResetAirStart();
      } else if (code === 'KeyH') {
        this.callbacks.onCycleHudMode();
      }
    }

    this.keys.add(code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (this.callbacks.isBlocked?.()) return;
    if (e.target instanceof Element && e.target.closest('[data-ui-panel]') !== null) {
      return;
    }
    this.throttle = clamp(this.throttle - Math.sign(e.deltaY) * 0.05, 0, 1);
  };

  private readonly onBlur = () => {
    this.keys.clear();
  };

  public sample(dt: number): ControlInput {
    if (this.callbacks.isDocked?.()) {
      this.keys.clear();
      return {
        pitch: 0,
        roll: 0,
        yaw: 0,
        throttle: 0,
        brakes: 1,
        flaps: 0,
      };
    }

    const active = document.activeElement;
    if (this.callbacks.isBlocked?.() || isTextEntryElement(active)) {
      this.keys.clear();
      return {
        pitch: 0,
        roll: 0,
        yaw: 0,
        throttle: this.throttle,
        brakes: 0,
        flaps: this.flaps,
      };
    }

    let pitch = 0;
    let roll = 0;
    let yaw = 0;
    let brakes = 0;

    // Default arcade-friendly: W/Up = nose down OR nose up? Standard sim: S/Down pulls nose up, W/Up pushes nose down
    // Users can toggle invertPitch in HUD anytime.
    const pitchUpKey = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const pitchDownKey = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    if (pitchUpKey) pitch += this.invertPitch ? -1 : 1;
    if (pitchDownKey) pitch += this.invertPitch ? 1 : -1;

    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) roll -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) roll += 1;

    if (this.keys.has('KeyQ')) yaw -= 1;
    if (this.keys.has('KeyE')) yaw += 1;

    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('Equal')) {
      this.throttle = clamp(this.throttle + dt * 0.55, 0, 1);
    }
    if (this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('Minus')) {
      this.throttle = clamp(this.throttle - dt * 0.55, 0, 1);
    }

    if (this.keys.has('Space') || this.keys.has('KeyB')) {
      brakes = 1;
    }

    // HTML5 Gamepad overlay (if connected)
    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = gamepads[0];
    if (gp) {
      const gpRoll = applyDeadzone(gp.axes[0] ?? 0);
      const gpPitch = applyDeadzone(gp.axes[1] ?? 0);
      const gpYaw = applyDeadzone(gp.axes[2] ?? 0);
      if (Math.abs(gpRoll) > 0) roll = gpRoll;
      if (Math.abs(gpPitch) > 0) pitch = this.invertPitch ? -gpPitch : gpPitch;
      if (Math.abs(gpYaw) > 0) yaw = gpYaw;
      if (gp.buttons[7]?.value > 0.05) {
        this.throttle = clamp(this.throttle + gp.buttons[7].value * dt * 0.8, 0, 1);
      }
      if (gp.buttons[6]?.value > 0.05) {
        this.throttle = clamp(this.throttle - gp.buttons[6].value * dt * 0.8, 0, 1);
      }
      if (gp.buttons[0]?.pressed) brakes = 1;
    }

    return {
      pitch: clamp(pitch, -1, 1),
      roll: clamp(roll, -1, 1),
      yaw: clamp(yaw, -1, 1),
      throttle: this.throttle,
      brakes,
      flaps: this.flaps,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('blur', this.onBlur);
  }
}
