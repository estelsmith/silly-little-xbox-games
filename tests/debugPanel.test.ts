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
  tabIndex = 0;
  readonly blur = vi.fn();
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
    const controlMatch = /\[data-debug-control-id="([^"]+)"\]/.exec(selector);
    const countMatch = /\[data-debug-checklist-count="([^"]+)"\]/.exec(selector);
    const wantedControl = controlMatch?.[1];
    const wantedCount = countMatch?.[1];
    if (!wantedControl && !wantedCount) return null;
    const visit = (el: FakeElement): FakeElement | null => {
      if (wantedControl && el.dataset["debugControlId"] === wantedControl) return el;
      if (wantedCount && el.dataset["debugChecklistCount"] === wantedCount) return el;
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

    // Registering a game handle dynamically renders toggle, action, checklist, and number+preset controls
    let flag = false;
    let level = 2;
    const enabledPerks = new Set<string>();
    const actionSpy = vi.fn();
    const panelOpenSpy = vi.fn();
    registry.register({
      gameId: "demo",
      title: "Demo Game",
      onPanelOpenChange: panelOpenSpy,
      getState: () => ({ flag, level, perks: Array.from(enabledPerks) }),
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
          kind: "checklist",
          id: "perks",
          label: "Perks",
          selectAllLabel: "Give All Perks",
          clearAllLabel: "Clear",
          selectAll: () => {
            enabledPerks.add("alpha");
            enabledPerks.add("beta");
          },
          clearAll: () => {
            enabledPerks.clear();
          },
          items: [
            {
              id: "perk:alpha",
              label: "Alpha",
              get: () => enabledPerks.has("alpha"),
              set: (v) => {
                if (v) enabledPerks.add("alpha");
                else enabledPerks.delete("alpha");
              },
            },
            {
              id: "perk:beta",
              label: "Beta",
              get: () => enabledPerks.has("beta"),
              set: (v) => {
                if (v) enabledPerks.add("beta");
                else enabledPerks.delete("beta");
              },
            },
          ],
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

    // Panel was already open when handle registered, so it is notified immediately
    expect(panelOpenSpy).toHaveBeenCalledTimes(1);
    expect(panelOpenSpy).toHaveBeenLastCalledWith(true);

    const toggleEl = panelEl?.querySelector('[data-debug-control-id="flag"]');
    expect(toggleEl).not.toBeNull();
    expect(toggleEl?.tabIndex).toBe(-1);
    if (toggleEl) {
      toggleEl.dispatch("focus");
      expect(toggleEl.blur).toHaveBeenCalled();
      toggleEl.checked = true;
      toggleEl.dispatch("change");
    }
    expect(flag).toBe(true);

    // Panel mousedown prevents focus theft on checkboxes/buttons, while allowing number input editing
    const checkboxMouseDown = {
      target: toggleEl,
      stopPropagation: vi.fn(),
      preventDefault: vi.fn(),
    };
    panelEl?.dispatch("mousedown", checkboxMouseDown);
    expect(checkboxMouseDown.preventDefault).toHaveBeenCalledOnce();

    const actionEl = panelEl?.querySelector('[data-debug-control-id="ping"]');
    expect(actionEl?.tabIndex).toBe(-1);
    actionEl?.dispatch("click");
    expect(actionSpy).toHaveBeenCalledOnce();
    expect(actionEl?.blur).toHaveBeenCalled();

    // Checklist supports individual toggles, Give All Perks, Clear, and registry.invoke
    const perkAlphaEl = panelEl?.querySelector('[data-debug-control-id="perk:alpha"]');
    const perkAllBtn = panelEl?.querySelector('[data-debug-control-id="perks:all"]');
    const perkClearBtn = panelEl?.querySelector('[data-debug-control-id="perks:clear"]');
    const perkCountEl = panelEl?.querySelector('[data-debug-checklist-count="perks"]');
    expect(perkCountEl?.textContent).toBe("Perks (0/2)");
    if (perkAlphaEl) {
      perkAlphaEl.checked = true;
      perkAlphaEl.dispatch("change");
    }
    expect(enabledPerks.has("alpha")).toBe(true);
    expect(perkCountEl?.textContent).toBe("Perks (1/2)");

    perkAllBtn?.dispatch("click");
    expect(enabledPerks.size).toBe(2);
    expect(perkCountEl?.textContent).toBe("Perks (2/2)");

    perkClearBtn?.dispatch("click");
    expect(enabledPerks.size).toBe(0);
    expect(perkCountEl?.textContent).toBe("Perks (0/2)");

    expect(registry.invoke("perk:beta", true)).toBe(true);
    expect(enabledPerks.has("beta")).toBe(true);
    expect(registry.invoke("perks", true)).toBe(true);
    expect(enabledPerks.size).toBe(2);
    expect(registry.invoke("perks", false)).toBe(true);
    expect(enabledPerks.size).toBe(0);

    const numEl = panelEl?.querySelector('[data-debug-control-id="level"]');
    const numMouseDown = {
      target: numEl,
      stopPropagation: vi.fn(),
      preventDefault: vi.fn(),
    };
    panelEl?.dispatch("mousedown", numMouseDown);
    expect(numMouseDown.preventDefault).not.toHaveBeenCalled();
    if (numEl) {
      const enterEvent = { key: "Enter", stopPropagation: vi.fn() };
      numEl.dispatch("keydown", enterEvent);
      expect(enterEvent.stopPropagation).toHaveBeenCalledOnce();
      expect(numEl.blur).toHaveBeenCalled();
      numEl.value = "99";
      numEl.dispatch("change");
    }
    expect(level).toBe(10);

    // C25: Empty / whitespace-only number input restores previous value instead of coercing to 0
    if (numEl) {
      numEl.value = "   ";
      numEl.dispatch("change");
      expect(level).toBe(10);
      expect(numEl.value).toBe("10");
    }

    // Preset button sets exact value and never keeps focus
    const preset5 = panelEl?.findAllByTag("button").find((b) => b.textContent === "5");
    expect(preset5?.tabIndex).toBe(-1);
    preset5?.dispatch("click");
    expect(level).toBe(5);
    expect(preset5?.blur).toHaveBeenCalled();

    // P11: Refresh interval syncs state cleanly using direct element refs without querySelector polling
    const controlsHost = panelEl?.children[1];
    const querySpy = controlsHost ? vi.spyOn(controlsHost, "querySelector") : null;
    level = 7;
    intervalCallbacks[0]?.();
    expect(numEl?.value).toBe("7");
    expect(querySpy).not.toHaveBeenCalled();

    // Closing the panel blurs any focused input still inside the panel and notifies the active handle
    if (numEl) {
      numEl.blur.mockClear();
      Object.defineProperty(document, "activeElement", { configurable: true, value: numEl });
    }
    panel.setOpen(false);
    expect(numEl?.blur).toHaveBeenCalledOnce();
    expect(panelOpenSpy).toHaveBeenLastCalledWith(false);
    panel.setOpen(true);
    expect(panelOpenSpy).toHaveBeenLastCalledWith(true);

    // Unregistering while open notifies the outgoing handle with false
    registry.unregister("demo");
    expect(panelOpenSpy).toHaveBeenLastCalledWith(false);

    // Re-registering notifies again while open, then dispose closes and notifies false
    const panelOpenSpy2 = vi.fn();
    registry.register({
      gameId: "demo2",
      title: "Demo Game 2",
      onPanelOpenChange: panelOpenSpy2,
      getState: () => ({}),
      controls: [],
    });
    expect(panelOpenSpy2).toHaveBeenCalledWith(true);

    panel.dispose();
    expect(panelOpenSpy2).toHaveBeenLastCalledWith(false);
    expect(panel.isOpen()).toBe(false);
    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(body.children).toHaveLength(0);
  });
});
