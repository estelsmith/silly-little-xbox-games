import { afterEach, describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../src/shared/debug.ts";
import { DebugPanel } from "../src/shared/debugPanel.ts";

class FakeElement {
  readonly tagName: string;
  id = "";
  type = "";
  textContent: string | null = "";
  value = "";
  min = "";
  max = "";
  step = "";
  checked = false;
  readonly style: Record<string, string> = {};
  readonly dataset: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  parent: FakeElement | null = null;
  readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  appendChild<T extends FakeElement>(child: T): T {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children.length = 0;
    for (const node of nodes) {
      this.appendChild(node);
    }
  }

  remove(): void {
    if (this.parent) {
      const idx = this.parent.children.indexOf(this);
      if (idx >= 0) {
        this.parent.children.splice(idx, 1);
      }
      this.parent = null;
    }
  }

  contains(target: unknown): boolean {
    if (target === this) return true;
    return this.children.some((child) => child.contains(target));
  }

  addEventListener(type: string, cb: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(cb);
    this.listeners.set(type, set);
  }

  dispatch(type: string, event: unknown = { stopPropagation: vi.fn() }): void {
    for (const cb of this.listeners.get(type) ?? []) {
      cb(event);
    }
  }

  querySelector(selector: string): FakeElement | null {
    const match = /\[data-debug-control-id="([^"]+)"\]/.exec(selector);
    const wantedId = match?.[1];
    if (!wantedId) return null;
    const visit = (el: FakeElement): FakeElement | null => {
      if (el.dataset["debugControlId"] === wantedId) return el;
      for (const child of el.children) {
        const found = visit(child);
        if (found) return found;
      }
      return null;
    };
    return visit(this);
  }

  findAllByTag(tag: string): FakeElement[] {
    const results: FakeElement[] = [];
    const visit = (el: FakeElement): void => {
      if (el.tagName === tag) results.push(el);
      for (const child of el.children) visit(child);
    };
    visit(this);
    return results;
  }
}

describe("DebugPanel", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalNode = globalThis.Node;

  afterEach(() => {
    Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
    Object.defineProperty(globalThis, "document", { configurable: true, value: originalDocument });
    Object.defineProperty(globalThis, "Node", { configurable: true, value: originalNode });
  });

  it("toggles via Backquote, renders toggle/action/number controls, contains its targets, and disposes cleanly", () => {
    const body = new FakeElement("body");
    const windowListeners = new Map<string, Set<(event: unknown) => void>>();
    const intervalCallbacks: (() => void)[] = [];
    const clearIntervalSpy = vi.fn();

    Object.defineProperty(globalThis, "Node", { configurable: true, value: FakeElement });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        body,
        activeElement: null,
        createElement: (tag: string) => new FakeElement(tag),
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        addEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
          const set = windowListeners.get(type) ?? new Set();
          set.add(cb);
          windowListeners.set(type, set);
        }),
        removeEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
          windowListeners.get(type)?.delete(cb);
        }),
        setInterval: vi.fn((cb: () => void) => {
          intervalCallbacks.push(cb);
          return intervalCallbacks.length;
        }),
        clearInterval: clearIntervalSpy,
      },
    });

    const registry = new DebugRegistry();
    const panel = new DebugPanel(registry);

    expect(panel.isOpen()).toBe(false);

    // Backquote opens panel in Launcher mode
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    for (const cb of windowListeners.get("keydown") ?? []) {
      cb({ code: "Backquote", preventDefault, stopPropagation });
    }
    expect(panel.isOpen()).toBe(true);
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(body.children).toHaveLength(1);

    const panelEl = body.children[0];
    expect(panelEl).toBeDefined();
    expect(panel.containsTarget(panelEl as unknown as EventTarget)).toBe(true);
    expect(panel.containsTarget(new FakeElement("canvas") as unknown as EventTarget)).toBe(false);

    // Registering a game handle dynamically renders its toggle, action, and number+preset controls
    let flag = false;
    let level = 2;
    const actionSpy = vi.fn();
    registry.register({
      gameId: "demo",
      title: "Demo Game",
      getState: () => ({ flag, level }),
      controls: [
        {
          kind: "toggle",
          id: "flag",
          label: "Flag",
          get: () => flag,
          set: (v) => {
            flag = v;
          },
        },
        {
          kind: "action",
          id: "ping",
          label: "Ping",
          run: actionSpy,
        },
        {
          kind: "number",
          id: "level",
          label: "Level",
          min: 1,
          max: 10,
          presets: [1, 5],
          get: () => level,
          set: (v) => {
            level = v;
          },
        },
      ],
    });

    const toggleEl = panelEl?.querySelector('[data-debug-control-id="flag"]');
    expect(toggleEl).not.toBeNull();
    if (toggleEl) {
      toggleEl.checked = true;
      toggleEl.dispatch("change");
    }
    expect(flag).toBe(true);

    const actionEl = panelEl?.querySelector('[data-debug-control-id="ping"]');
    actionEl?.dispatch("click");
    expect(actionSpy).toHaveBeenCalledOnce();

    const numEl = panelEl?.querySelector('[data-debug-control-id="level"]');
    if (numEl) {
      numEl.value = "99";
      numEl.dispatch("change");
    }
    expect(level).toBe(10);

    // Preset button sets exact value
    const preset5 = panelEl?.findAllByTag("button").find((b) => b.textContent === "5");
    preset5?.dispatch("click");
    expect(level).toBe(5);

    // Refresh interval syncs state cleanly
    intervalCallbacks[0]?.();

    // Disposing closes timer, unsubscribes listener, and removes DOM node
    panel.dispose();
    expect(panel.isOpen()).toBe(false);
    expect(clearIntervalSpy).toHaveBeenCalledOnce();
    expect(body.children).toHaveLength(0);
  });
});
