import type { DebugControl, DebugRegistry, GameDebugHandle } from "./debug.ts";

export class DebugPanel {
  private open = false;
  private container: HTMLDivElement | null = null;
  private statePre: HTMLPreElement | null = null;
  private controlsHost: HTMLDivElement | null = null;
  private titleEl: HTMLDivElement | null = null;
  private refreshTimerId: number | null = null;
  private notifiedHandle: GameDebugHandle | null = null;
  private readonly controlInputRefs = new Map<string, HTMLInputElement>();
  private readonly checklistCountRefs = new Map<string, HTMLSpanElement>();
  private readonly unsubscribeRegistry: () => void;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.code === "Backquote") {
      event.preventDefault();
      event.stopPropagation();
      this.toggle();
    }
  };

  constructor(private readonly registry: DebugRegistry) {
    this.unsubscribeRegistry = this.registry.subscribe(() => {
      this.syncHandleOpenState();
      if (this.open) {
        this.renderControls();
        this.refreshState();
      }
    });

    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.handleKeyDown, { capture: true });
    }
  }

  isOpen(): boolean {
    return this.open;
  }

  containsTarget(target: EventTarget | null): boolean {
    return (
      this.container !== null &&
      typeof Node !== "undefined" &&
      target instanceof Node &&
      this.container.contains(target)
    );
  }

  toggle(): void {
    this.setOpen(!this.open);
  }

  setOpen(open: boolean): void {
    if (this.open === open) {
      return;
    }
    this.open = open;
    this.syncHandleOpenState();

    if (typeof document === "undefined") {
      return;
    }

    if (open) {
      this.ensureDom();
      if (this.container) {
        this.container.style.display = "flex";
      }
      this.renderControls();
      this.refreshState();
      this.refreshTimerId = window.setInterval(() => {
        this.refreshState();
      }, 150);
    } else {
      if (this.refreshTimerId !== null) {
        window.clearInterval(this.refreshTimerId);
        this.refreshTimerId = null;
      }
      if (this.container) {
        const active = document.activeElement;
        if (active && this.containsTarget(active) && "blur" in active) {
          (active as HTMLElement).blur();
        }
        this.container.style.display = "none";
      }
    }
  }

  dispose(): void {
    this.setOpen(false);
    this.unsubscribeRegistry();
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.handleKeyDown, { capture: true });
    }
    if (this.container) {
      this.container.remove();
      this.container = null;
      this.statePre = null;
      this.controlsHost = null;
      this.titleEl = null;
    }
    this.controlInputRefs.clear();
    this.checklistCountRefs.clear();
  }

  private syncHandleOpenState(): void {
    const active = this.registry.getActive();
    if (this.notifiedHandle && this.notifiedHandle !== active) {
      this.notifiedHandle.onPanelOpenChange?.(false);
      this.notifiedHandle = null;
    }
    if (this.open && active) {
      if (this.notifiedHandle !== active) {
        this.notifiedHandle = active;
        active.onPanelOpenChange?.(true);
      }
    } else if (!this.open && this.notifiedHandle) {
      const prev = this.notifiedHandle;
      this.notifiedHandle = null;
      prev.onPanelOpenChange?.(false);
    }
  }

  private ensureDom(): void {
    if (this.container) {
      return;
    }

    const panel = document.createElement("div");
    panel.id = "game-debug-panel";
    panel.style.cssText = [
      "position: fixed",
      "top: 12px",
      "right: 12px",
      "width: 310px",
      "max-height: calc(100vh - 24px)",
      "overflow-y: auto",
      "background: rgba(12, 16, 24, 0.92)",
      "border: 1px solid #334155",
      "border-radius: 8px",
      "padding: 12px",
      "color: #e2e8f0",
      "font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      "font-size: 12px",
      "display: none",
      "flex-direction: column",
      "gap: 10px",
      "z-index: 9999",
      "box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55)",
      "cursor: default",
      "user-select: none",
    ].join(";");

    // Prevent clicks/keys inside the debug panel from bleeding into the game canvas
    const stopPropagation = (event: Event): void => {
      event.stopPropagation();
    };
    panel.addEventListener("pointerdown", stopPropagation);
    panel.addEventListener("pointerup", stopPropagation);
    panel.addEventListener("click", stopPropagation);
    panel.addEventListener("contextmenu", stopPropagation);
    // Never let clicking checkboxes, labels, or buttons steal keyboard focus from the game
    panel.addEventListener("mousedown", (event: Event) => {
      event.stopPropagation();
      const target = event.target as { tagName?: string; type?: string } | null;
      const isTextEntry =
        target?.tagName?.toUpperCase() === "INPUT" &&
        (target.type === "number" || target.type === "text");
      if (!isTextEntry) {
        event.preventDefault();
      }
    });

    const header = document.createElement("div");
    header.style.cssText =
      "display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #334155; padding-bottom: 6px;";

    const title = document.createElement("div");
    title.style.cssText = "font-weight: 700; color: #4ade80; font-size: 13px;";
    title.textContent = "Debug Panel (~)";
    header.appendChild(title);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.style.cssText =
      "background: #1e293b; color: #cbd5e1; border: 1px solid #475569; border-radius: 4px; cursor: pointer; padding: 1px 7px; font-size: 14px;";
    this.preventFocusSteal(closeBtn);
    closeBtn.addEventListener("click", () => {
      closeBtn.blur();
      this.setOpen(false);
    });
    header.appendChild(closeBtn);
    panel.appendChild(header);

    const controlsHost = document.createElement("div");
    controlsHost.style.cssText = "display: flex; flex-direction: column; gap: 8px;";
    panel.appendChild(controlsHost);

    const statePre = document.createElement("pre");
    statePre.style.cssText =
      "margin: 0; padding: 8px; background: rgba(15, 23, 42, 0.9); border: 1px solid #1e293b; border-radius: 4px; font-size: 11px; color: #94a3b8; white-space: pre-wrap; word-break: break-word;";
    panel.appendChild(statePre);

    document.body.appendChild(panel);
    this.container = panel;
    this.titleEl = title;
    this.controlsHost = controlsHost;
    this.statePre = statePre;
  }

  private renderControls(): void {
    if (!this.controlsHost || !this.titleEl) {
      return;
    }

    const handle: GameDebugHandle | null = this.registry.getActive();
    this.controlInputRefs.clear();
    this.checklistCountRefs.clear();
    this.controlsHost.replaceChildren();

    if (!handle) {
      this.titleEl.textContent = "Debug (~) — Launcher";
      const empty = document.createElement("div");
      empty.style.color = "#94a3b8";
      empty.textContent = "Launch a game to inspect and control its simulation state.";
      this.controlsHost.appendChild(empty);
      return;
    }

    this.titleEl.textContent = `Debug (~) — ${handle.title}`;

    for (const control of handle.controls) {
      this.controlsHost.appendChild(this.buildControlRow(control));
    }
  }

  private preventFocusSteal(el: HTMLElement): void {
    el.tabIndex = -1;
    el.addEventListener("focus", () => {
      el.blur();
    });
  }

  private buildControlRow(control: DebugControl): HTMLElement {
    const row = document.createElement("div");
    row.style.cssText = "display: flex; flex-direction: column; gap: 4px;";

    if (control.kind === "toggle") {
      const label = document.createElement("label");
      label.style.cssText =
        "display: flex; align-items: center; justify-content: space-between; cursor: pointer; padding: 4px 6px; background: #1e293b; border-radius: 4px;";
      const span = document.createElement("span");
      span.textContent = control.label;
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = control.get();
      checkbox.dataset["debugControlId"] = control.id;
      this.controlInputRefs.set(control.id, checkbox);
      this.preventFocusSteal(checkbox);
      checkbox.addEventListener("change", () => {
        control.set(checkbox.checked);
        checkbox.blur();
        this.refreshState();
      });
      label.appendChild(span);
      label.appendChild(checkbox);
      row.appendChild(label);
      return row;
    }

    if (control.kind === "action") {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = control.label;
      button.dataset["debugControlId"] = control.id;
      button.style.cssText =
        "background: #1e293b; color: #f8fafc; border: 1px solid #475569; border-radius: 4px; padding: 5px 8px; cursor: pointer; text-align: left; font-family: inherit; font-size: 12px;";
      this.preventFocusSteal(button);
      button.addEventListener("click", () => {
        control.run();
        button.blur();
        this.refreshState();
      });
      row.appendChild(button);
      return row;
    }

    if (control.kind === "checklist") {
      const box = document.createElement("div");
      box.style.cssText =
        "display: flex; flex-direction: column; gap: 6px; padding: 7px; background: rgba(15, 23, 42, 0.85); border: 1px solid #334155; border-radius: 6px;";

      const header = document.createElement("div");
      header.style.cssText = "display: flex; align-items: center; justify-content: space-between;";
      const title = document.createElement("span");
      title.style.cssText = "font-weight: 700; color: #fde047; font-size: 12px;";
      title.dataset["debugChecklistCount"] = control.id;
      this.checklistCountRefs.set(control.id, title);
      const selectedCount = control.items.filter((item) => item.get()).length;
      title.textContent = `${control.label} (${String(selectedCount)}/${String(control.items.length)})`;
      header.appendChild(title);
      box.appendChild(header);

      if (control.selectAll || control.clearAll) {
        const btnBar = document.createElement("div");
        btnBar.style.cssText = "display: flex; gap: 6px;";
        if (control.selectAll) {
          const allBtn = document.createElement("button");
          allBtn.type = "button";
          allBtn.textContent = control.selectAllLabel ?? "Select All";
          allBtn.dataset["debugControlId"] = `${control.id}:all`;
          allBtn.style.cssText =
            "flex: 1; background: #1e293b; color: #f8fafc; border: 1px solid #475569; border-radius: 4px; padding: 4px 6px; cursor: pointer; font-family: inherit; font-size: 11px;";
          this.preventFocusSteal(allBtn);
          allBtn.addEventListener("click", () => {
            control.selectAll?.();
            allBtn.blur();
            this.refreshState();
          });
          btnBar.appendChild(allBtn);
        }
        if (control.clearAll) {
          const clearBtn = document.createElement("button");
          clearBtn.type = "button";
          clearBtn.textContent = control.clearAllLabel ?? "Clear";
          clearBtn.dataset["debugControlId"] = `${control.id}:clear`;
          clearBtn.style.cssText =
            "background: #0f172a; color: #cbd5e1; border: 1px solid #334155; border-radius: 4px; padding: 4px 8px; cursor: pointer; font-family: inherit; font-size: 11px;";
          this.preventFocusSteal(clearBtn);
          clearBtn.addEventListener("click", () => {
            control.clearAll?.();
            clearBtn.blur();
            this.refreshState();
          });
          btnBar.appendChild(clearBtn);
        }
        box.appendChild(btnBar);
      }

      const list = document.createElement("div");
      list.style.cssText = "display: grid; grid-template-columns: 1fr; gap: 3px;";
      for (const item of control.items) {
        const itemLabel = document.createElement("label");
        itemLabel.style.cssText =
          "display: flex; align-items: center; justify-content: space-between; cursor: pointer; padding: 3px 6px; background: #1e293b; border-radius: 4px; font-size: 11px;";
        const span = document.createElement("span");
        span.textContent = item.label;
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = item.get();
        checkbox.dataset["debugControlId"] = item.id;
        this.controlInputRefs.set(item.id, checkbox);
        this.preventFocusSteal(checkbox);
        checkbox.addEventListener("change", () => {
          item.set(checkbox.checked);
          checkbox.blur();
          this.refreshState();
        });
        itemLabel.appendChild(span);
        itemLabel.appendChild(checkbox);
        list.appendChild(itemLabel);
      }
      box.appendChild(list);
      row.appendChild(box);
      return row;
    }

    // Number control with optional preset buttons
    const header = document.createElement("div");
    header.style.cssText = "display: flex; justify-content: space-between; align-items: center;";
    const lbl = document.createElement("span");
    lbl.textContent = control.label;
    const input = document.createElement("input");
    input.type = "number";
    input.min = String(control.min);
    input.max = String(control.max);
    input.step = String(control.step ?? 1);
    input.value = String(control.get());
    input.dataset["debugControlId"] = control.id;
    this.controlInputRefs.set(control.id, input);
    input.style.cssText =
      "width: 68px; background: #0f172a; color: #f8fafc; border: 1px solid #475569; border-radius: 4px; padding: 2px 5px; font-family: inherit; font-size: 12px;";
    input.addEventListener("keydown", (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.key === "Enter" || event.key === "Escape") {
        input.blur();
      }
    });
    input.addEventListener("change", () => {
      const trimmed = input.value.trim();
      const parsed = trimmed.length > 0 ? Number(trimmed) : Number.NaN;
      if (Number.isFinite(parsed)) {
        const clamped = Math.max(control.min, Math.min(control.max, parsed));
        control.set(clamped);
        input.value = String(control.get());
        this.refreshState();
      } else {
        input.value = String(control.get());
      }
      input.blur();
    });
    header.appendChild(lbl);
    header.appendChild(input);
    row.appendChild(header);

    if (control.presets && control.presets.length > 0) {
      const presetBar = document.createElement("div");
      presetBar.style.cssText = "display: flex; flex-wrap: wrap; gap: 4px;";
      for (const preset of control.presets) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = String(preset);
        btn.style.cssText =
          "background: #0f172a; color: #cbd5e1; border: 1px solid #334155; border-radius: 4px; padding: 2px 7px; cursor: pointer; font-family: inherit; font-size: 11px;";
        this.preventFocusSteal(btn);
        btn.addEventListener("click", () => {
          control.set(preset);
          input.value = String(control.get());
          btn.blur();
          this.refreshState();
        });
        presetBar.appendChild(btn);
      }
      row.appendChild(presetBar);
    }

    return row;
  }

  private syncControlInputs(): void {
    const handle = this.registry.getActive();
    if (!handle) {
      return;
    }
    for (const control of handle.controls) {
      if (control.kind === "checklist") {
        let selectedCount = 0;
        for (const item of control.items) {
          const checked = item.get();
          if (checked) selectedCount += 1;
          const el = this.controlInputRefs.get(item.id);
          if (el) {
            el.checked = checked;
          }
        }
        const countEl = this.checklistCountRefs.get(control.id);
        if (countEl) {
          countEl.textContent = `${control.label} (${String(selectedCount)}/${String(control.items.length)})`;
        }
        continue;
      }

      const el = this.controlInputRefs.get(control.id);
      if (!el) continue;
      if (control.kind === "toggle") {
        el.checked = control.get();
      } else if (control.kind === "number" && document.activeElement !== el) {
        el.value = String(control.get());
      }
    }
  }

  private refreshState(): void {
    if (!this.statePre) {
      return;
    }
    this.syncControlInputs();
    const state = this.registry.getState();
    this.statePre.textContent = state ? JSON.stringify(state, null, 2) : "No active game state";
  }
}
