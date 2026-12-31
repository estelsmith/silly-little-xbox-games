interface DebugToggleControl {
  readonly kind: "toggle";
  readonly id: string;
  readonly label: string;
  get(): boolean;
  set(value: boolean): void;
}

interface DebugActionControl {
  readonly kind: "action";
  readonly id: string;
  readonly label: string;
  run(): void;
}

interface DebugNumberControl {
  readonly kind: "number";
  readonly id: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly presets?: readonly number[];
  get(): number;
  set(value: number): void;
}

interface DebugChecklistItem {
  readonly id: string;
  readonly label: string;
  get(): boolean;
  set(value: boolean): void;
}

interface DebugChecklistControl {
  readonly kind: "checklist";
  readonly id: string;
  readonly label: string;
  readonly items: readonly DebugChecklistItem[];
  readonly selectAllLabel?: string;
  readonly clearAllLabel?: string;
  selectAll?(): void;
  clearAll?(): void;
}

export type DebugControl =
  DebugToggleControl | DebugActionControl | DebugNumberControl | DebugChecklistControl;

export interface GameDebugHandle {
  readonly gameId: string;
  readonly title: string;
  readonly controls: readonly DebugControl[];
  readonly actions?: Readonly<Record<string, (...args: unknown[]) => unknown>>;
  onPanelOpenChange?(open: boolean): void;
  getState(): Record<string, unknown>;
}

export class DebugRegistry {
  private activeHandle: GameDebugHandle | null = null;
  private currentScene: string | null = null;
  private readonly listeners = new Set<() => void>();

  setScene(sceneKey: string): void {
    if (this.currentScene !== sceneKey) {
      this.currentScene = sceneKey;
      this.notify();
    }
  }

  getScene(): string | null {
    return this.currentScene;
  }

  register(handle: GameDebugHandle): void {
    this.activeHandle = handle;
    this.notify();
  }

  unregister(gameId: string): void {
    if (this.activeHandle?.gameId === gameId) {
      this.activeHandle = null;
      this.notify();
    }
  }

  getActive(): GameDebugHandle | null {
    return this.activeHandle;
  }

  getState(): Record<string, unknown> | null {
    return this.activeHandle ? this.activeHandle.getState() : null;
  }

  invoke(controlId: string, value?: unknown): boolean {
    const handle = this.activeHandle;
    if (!handle) {
      return false;
    }

    const control = handle.controls.find((c) => c.id === controlId);
    if (!control) {
      for (const candidate of handle.controls) {
        if (candidate.kind !== "checklist") continue;
        const item = candidate.items.find((entry) => entry.id === controlId);
        if (item) {
          const next = typeof value === "boolean" ? value : !item.get();
          item.set(next);
          return true;
        }
      }
      return false;
    }

    switch (control.kind) {
      case "action":
        control.run();
        return true;
      case "toggle": {
        const next = typeof value === "boolean" ? value : !control.get();
        control.set(next);
        return true;
      }
      case "number": {
        if (typeof value !== "number" || Number.isNaN(value)) {
          return false;
        }
        const clamped = Math.max(control.min, Math.min(control.max, value));
        control.set(clamped);
        return true;
      }
      case "checklist": {
        if (value === false) {
          if (control.clearAll) {
            control.clearAll();
          } else {
            for (const item of control.items) {
              item.set(false);
            }
          }
          return true;
        }
        if (control.selectAll) {
          control.selectAll();
        } else {
          for (const item of control.items) {
            item.set(true);
          }
        }
        return true;
      }
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function isDebugEnabled(
  env: { readonly DEV?: boolean; readonly VITE_ENABLE_DEBUG?: string } = import.meta.env,
  search: string = typeof window !== "undefined" ? window.location.search : "",
): boolean {
  if (env.DEV === true || env.VITE_ENABLE_DEBUG === "true") {
    return true;
  }
  return new URLSearchParams(search).get("debug") === "1";
}

interface WindowDebugBridge {
  getScene(): string | null;
  getActive(): GameDebugHandle | null;
  getState(): Record<string, unknown> | null;
  invoke(controlId: string, value?: unknown): boolean;
  isPanelOpen(): boolean;
  setPanelOpen(open: boolean): void;
  togglePanel(): void;
  launchBabylonSmokeTest?(): Promise<void>;
  launchPerfSuite?(options?: { readonly fastMode?: boolean }): Promise<void>;
}

declare global {
  interface Window {
    __GAME_DEBUG__?: WindowDebugBridge;
  }
}
