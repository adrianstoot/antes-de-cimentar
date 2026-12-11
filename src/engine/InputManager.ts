/**
 * Gestor unificado de entradas: Teclado (WASD, Shift, E, R, Tab, Q, F, V, Esc),
 * Ratón (Pointer Lock estilo GTA O arrastre con botón derecho sin bloquear cursor)
 * y soporte completo de Mando (Gamepad API).
 */
export interface InputActions {
  moveForward: number; // -1..+1
  moveRight: number;   // -1..+1
  sprint: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  interactPressed: boolean;
  radioPressed: boolean;
  tabletPressed: boolean;
  shoulderPressed: boolean;
  photoPressed: boolean;
  overviewPressed: boolean;
  pausePressed: boolean;
}

export class InputManager {
  private keys = new Set<string>();
  private lookDx = 0;
  private lookDy = 0;
  private draggingMouse = false;
  private pointerLocked = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  private pending = {
    interact: false,
    radio: false,
    tablet: false,
    shoulder: false,
    photo: false,
    overview: false,
    pause: false,
  };

  private prevGamepadButtons: boolean[] = [];
  private canvas: HTMLCanvasElement;
  public uiBlocksGameplay = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        if (!e.repeat) this.pending.tablet = true;
        return;
      }
      if (e.code === 'Escape') {
        if (!e.repeat) this.pending.pause = true;
        return;
      }
      this.keys.add(e.code);
      if (e.repeat) return;

      if (e.code === 'KeyE' && !this.uiBlocksGameplay) this.pending.interact = true;
      if (e.code === 'KeyR' && !this.uiBlocksGameplay) this.pending.radio = true;
      if (e.code === 'KeyQ' && !this.uiBlocksGameplay) this.pending.shoulder = true;
      if (e.code === 'KeyF' && !this.uiBlocksGameplay) this.pending.photo = true;
      if (e.code === 'KeyV' && !this.uiBlocksGameplay) this.pending.overview = true;
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.draggingMouse = false;
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.uiBlocksGameplay) return;
      if (e.button === 0 && !this.pointerLocked) {
        // Click izquierdo activa cámara libre GTA (Pointer Lock); botón derecho permite girar sin bloquear
        this.draggingMouse = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      } else if (e.button === 2) {
        this.draggingMouse = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      }
    });

    this.canvas.addEventListener('dblclick', () => {
      if (!this.uiBlocksGameplay && !this.pointerLocked) {
        this.canvas.requestPointerLock?.();
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mouseup', () => {
      this.draggingMouse = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.uiBlocksGameplay) return;
      if (this.pointerLocked) {
        this.lookDx += e.movementX;
        this.lookDy += e.movementY;
      } else if (this.draggingMouse) {
        this.lookDx += (e.clientX - this.lastMouseX) * 1.35;
        this.lookDy += (e.clientY - this.lastMouseY) * 1.35;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      }
    });
  }

  public releasePointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  public poll(): InputActions {
    let moveForward = 0;
    let moveRight = 0;
    let sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    if (!this.uiBlocksGameplay) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveForward += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveForward -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveRight += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveRight -= 1;
    }

    let lookDeltaX = this.lookDx;
    let lookDeltaY = this.lookDy;
    this.lookDx = 0;
    this.lookDy = 0;

    // Soporte completo de Mando (Gamepad API estándar)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[0];
    if (gp) {
      const dz = (v: number) => (Math.abs(v) > 0.16 ? v : 0);
      if (!this.uiBlocksGameplay) {
        moveRight += dz(gp.axes[0] ?? 0);
        moveForward -= dz(gp.axes[1] ?? 0);
        lookDeltaX += dz(gp.axes[2] ?? 0) * 14;
        lookDeltaY += dz(gp.axes[3] ?? 0) * 11;
        if (gp.buttons[10]?.pressed || gp.buttons[7]?.pressed) sprint = true;
      }
      const edge = (idx: number) => {
        const now = !!gp.buttons[idx]?.pressed;
        const was = !!this.prevGamepadButtons[idx];
        return now && !was;
      };
      if (edge(0)) this.pending.interact = true; // A
      if (edge(2)) this.pending.radio = true;    // X
      if (edge(3)) this.pending.tablet = true;   // Y
      if (edge(4)) this.pending.shoulder = true; // LB
      if (edge(5)) this.pending.overview = true; // RB
      if (edge(9)) this.pending.pause = true;    // Start
      this.prevGamepadButtons = gp.buttons.map((b) => b.pressed);
    }

    const out: InputActions = {
      moveForward: Math.max(-1, Math.min(1, moveForward)),
      moveRight: Math.max(-1, Math.min(1, moveRight)),
      sprint,
      lookDeltaX,
      lookDeltaY,
      interactPressed: this.pending.interact,
      radioPressed: this.pending.radio,
      tabletPressed: this.pending.tablet,
      shoulderPressed: this.pending.shoulder,
      photoPressed: this.pending.photo,
      overviewPressed: this.pending.overview,
      pausePressed: this.pending.pause,
    };

    this.pending.interact = false;
    this.pending.radio = false;
    this.pending.tablet = false;
    this.pending.shoulder = false;
    this.pending.photo = false;
    this.pending.overview = false;
    this.pending.pause = false;

    return out;
  }
}
