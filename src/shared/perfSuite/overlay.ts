import { createXboxGlyphElement } from "../xboxIcons.ts";
import { buildScorecardRows, round1 } from "./metrics.ts";
import type {
  DeviceCapabilities,
  PerfSuiteProgress,
  PerfSuiteReport,
  SuiteSectionStatus,
} from "./types.ts";

export type PerfSuiteOverlayPage = "summary" | "details" | "details2";

export interface PerfSuiteOverlayCallbacks {
  readonly onRerunFull: () => void;
  readonly onRunVramStress: () => void;
  readonly onTogglePage: () => void;
  readonly onExit: () => void;
}

const OVERLAY_STYLES = `
.perf-suite-root {
  position: absolute;
  inset: 0;
  z-index: 8;
  pointer-events: none;
  font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
  color: #f8fafc;
  user-select: none;
  box-sizing: border-box;
}
.perf-suite-root * {
  box-sizing: border-box;
}
.perf-suite-blur-probe {
  position: absolute;
  left: 4%;
  right: 4%;
  top: 72px;
  height: 150px;
  border-radius: 14px;
  background: rgba(15, 23, 42, 0.42);
  border: 1px solid rgba(148, 163, 184, 0.4);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  display: none;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #e2e8f0;
  z-index: 4;
}
.perf-suite-hud-bar {
  position: absolute;
  left: 24px;
  right: 24px;
  bottom: 22px;
  padding: 16px 22px;
  border-radius: 12px;
  background: rgba(10, 14, 22, 0.92);
  border: 2px solid rgba(46, 194, 79, 0.55);
  display: flex;
  flex-direction: column;
  gap: 10px;
  pointer-events: auto;
}
.perf-suite-hud-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 16px;
}
.perf-suite-hud-stage {
  font-size: 20px;
  font-weight: 800;
  color: #4ade80;
  letter-spacing: 0.04em;
}
.perf-suite-hud-step {
  font-size: 17px;
  font-weight: 600;
  color: #e2e8f0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.perf-suite-hud-track {
  width: 100%;
  height: 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}
.perf-suite-hud-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, #16a34a, #4ade80);
  transition: width 120ms linear;
}
.perf-suite-report {
  position: absolute;
  inset: 0;
  background: rgba(8, 11, 18, 0.96);
  padding: 20px 28px 18px 28px;
  display: none;
  flex-direction: column;
  gap: 12px;
  pointer-events: auto;
}
.perf-suite-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  border-bottom: 2px solid rgba(46, 194, 79, 0.45);
  padding-bottom: 10px;
  gap: 16px;
}
.perf-suite-title {
  margin: 0;
  font-size: 24px;
  font-weight: 900;
  letter-spacing: 0.05em;
  color: #f8fafc;
}
.perf-suite-subtitle {
  margin-top: 4px;
  font-size: 14px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: #cbd5e1;
}
.perf-suite-badges {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  max-width: 44%;
}
.perf-suite-badge {
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.04em;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(30, 41, 59, 0.85);
  color: #e2e8f0;
}
.perf-suite-badge[data-tone="ok"] {
  border-color: rgba(74, 222, 128, 0.65);
  background: rgba(20, 83, 45, 0.65);
  color: #bbf7d0;
}
.perf-suite-badge[data-tone="off"] {
  border-color: rgba(248, 113, 113, 0.45);
  background: rgba(69, 10, 10, 0.55);
  color: #fecaca;
}
.perf-suite-table-wrap {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.perf-suite-table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.perf-suite-table th {
  text-align: left;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #94a3b8;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.35);
}
.perf-suite-table td {
  padding: 9px 10px;
  border-bottom: 1px solid rgba(51, 65, 85, 0.55);
  font-size: 17px;
  line-height: 1.25;
}
.perf-suite-table.compact td {
  padding: 4px 8px;
  font-size: 13px;
}
.perf-suite-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.perf-suite-status {
  display: inline-block;
  min-width: 58px;
  text-align: center;
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.05em;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.perf-suite-status[data-status="pass"] {
  background: rgba(22, 163, 74, 0.25);
  border: 1px solid #4ade80;
  color: #86efac;
}
.perf-suite-status[data-status="warn"] {
  background: rgba(217, 119, 6, 0.25);
  border: 1px solid #fbbf24;
  color: #fde68a;
}
.perf-suite-status[data-status="fail"] {
  background: rgba(220, 38, 38, 0.25);
  border: 1px solid #f87171;
  color: #fecaca;
}
.perf-suite-status[data-status="info"],
.perf-suite-status[data-status="skipped"] {
  background: rgba(51, 65, 85, 0.45);
  border: 1px solid #94a3b8;
  color: #cbd5e1;
}
.perf-suite-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  border-top: 1px solid rgba(148, 163, 184, 0.3);
  padding-top: 10px;
}
.perf-suite-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.perf-suite-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.4);
  background: rgba(30, 41, 59, 0.85);
  color: #f8fafc;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.perf-suite-btn:hover {
  border-color: #4ade80;
  background: rgba(20, 83, 45, 0.55);
}
.perf-suite-meta {
  font-size: 13px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: #94a3b8;
}
`;

function statusLabel(status: SuiteSectionStatus): string {
  switch (status) {
    case "pass":
      return "PASS";
    case "warn":
      return "WARN";
    case "fail":
      return "LIMIT";
    case "skipped":
      return "SKIP";
    case "info":
      return "INFO";
  }
}

export class PerfSuiteOverlay {
  private readonly root: HTMLDivElement;
  private readonly blurProbeEl: HTMLDivElement;
  private readonly hudBarEl: HTMLDivElement;
  private readonly hudStageEl: HTMLDivElement;
  private readonly hudStepEl: HTMLDivElement;
  private readonly hudFillEl: HTMLDivElement;
  private readonly reportEl: HTMLDivElement;
  private readonly subtitleEl: HTMLDivElement;
  private readonly badgesEl: HTMLDivElement;
  private readonly tableWrapEl: HTMLDivElement;
  private readonly metaEl: HTMLDivElement;
  private readonly pageBtnLabelEl: HTMLSpanElement;

  private lastReport: PerfSuiteReport | null = null;
  private currentPage: PerfSuiteOverlayPage = "summary";

  constructor(container: HTMLElement, callbacks: PerfSuiteOverlayCallbacks) {
    const doc = container.ownerDocument;
    this.root = doc.createElement("div");
    this.root.className = "perf-suite-root";
    this.root.dataset["perfSuiteOverlay"] = "true";

    const styleEl = doc.createElement("style");
    styleEl.textContent = OVERLAY_STYLES;
    this.root.appendChild(styleEl);

    this.blurProbeEl = doc.createElement("div");
    this.blurProbeEl.className = "perf-suite-blur-probe";
    this.blurProbeEl.textContent = "CSS BACKDROP-FILTER: BLUR(12PX) COMPOSITOR PROBE";
    this.root.appendChild(this.blurProbeEl);

    this.hudBarEl = doc.createElement("div");
    this.hudBarEl.className = "perf-suite-hud-bar";

    const hudTop = doc.createElement("div");
    hudTop.className = "perf-suite-hud-top";

    this.hudStageEl = doc.createElement("div");
    this.hudStageEl.className = "perf-suite-hud-stage";
    this.hudStageEl.textContent = "Initializing Performance Suite...";

    this.hudStepEl = doc.createElement("div");
    this.hudStepEl.className = "perf-suite-hud-step";
    this.hudStepEl.textContent = "Press B / Esc to cancel";

    hudTop.appendChild(this.hudStageEl);
    hudTop.appendChild(this.hudStepEl);
    this.hudBarEl.appendChild(hudTop);

    const track = doc.createElement("div");
    track.className = "perf-suite-hud-track";
    this.hudFillEl = doc.createElement("div");
    this.hudFillEl.className = "perf-suite-hud-fill";
    track.appendChild(this.hudFillEl);
    this.hudBarEl.appendChild(track);
    this.root.appendChild(this.hudBarEl);

    this.reportEl = doc.createElement("div");
    this.reportEl.className = "perf-suite-report";
    this.reportEl.dataset["perfSuiteReport"] = "true";

    const header = doc.createElement("div");
    header.className = "perf-suite-header";

    const titleWrap = doc.createElement("div");
    const title = doc.createElement("h1");
    title.className = "perf-suite-title";
    title.textContent = "XBOX WEBVIEW2 PERFORMANCE SUITE";
    this.subtitleEl = doc.createElement("div");
    this.subtitleEl.className = "perf-suite-subtitle";
    titleWrap.appendChild(title);
    titleWrap.appendChild(this.subtitleEl);

    this.badgesEl = doc.createElement("div");
    this.badgesEl.className = "perf-suite-badges";

    header.appendChild(titleWrap);
    header.appendChild(this.badgesEl);
    this.reportEl.appendChild(header);

    this.tableWrapEl = doc.createElement("div");
    this.tableWrapEl.className = "perf-suite-table-wrap";
    this.reportEl.appendChild(this.tableWrapEl);

    const footer = doc.createElement("div");
    footer.className = "perf-suite-footer";

    const actions = doc.createElement("div");
    actions.className = "perf-suite-actions";

    const makeBtn = (
      glyph: "A" | "B" | "X" | "LB",
      labelText: string,
      onClick: () => void,
    ): { readonly btn: HTMLButtonElement; readonly labelEl: HTMLSpanElement } => {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "perf-suite-btn";
      btn.appendChild(createXboxGlyphElement(doc, glyph, { sizePx: 18, inline: true }));
      const labelEl = doc.createElement("span");
      labelEl.textContent = labelText;
      btn.appendChild(labelEl);
      btn.addEventListener("click", onClick);
      return { btn, labelEl };
    };

    const rerun = makeBtn("A", "Re-run Suite (Enter)", callbacks.onRerunFull);
    const vram = makeBtn("X", "VRAM Stress (R/X)", callbacks.onRunVramStress);
    const toggle = makeBtn("LB", "Details (Shift/F)", callbacks.onTogglePage);
    const exit = makeBtn("B", "Launcher (Esc)", callbacks.onExit);
    this.pageBtnLabelEl = toggle.labelEl;

    actions.appendChild(rerun.btn);
    actions.appendChild(vram.btn);
    actions.appendChild(toggle.btn);
    actions.appendChild(exit.btn);

    this.metaEl = doc.createElement("div");
    this.metaEl.className = "perf-suite-meta";

    footer.appendChild(actions);
    footer.appendChild(this.metaEl);
    this.reportEl.appendChild(footer);

    this.root.appendChild(this.reportEl);
    container.appendChild(this.root);
  }

  getPage(): PerfSuiteOverlayPage {
    return this.currentPage;
  }

  setPage(page: PerfSuiteOverlayPage): void {
    if (this.currentPage === page) {
      return;
    }
    this.currentPage = page;
    this.pageBtnLabelEl.textContent =
      page === "summary"
        ? "Details (LB/RB)"
        : page === "details"
          ? "More Steps (LB/RB)"
          : "Summary (LB/RB)";
    if (this.lastReport) {
      this.renderReportBody(this.lastReport);
    }
  }

  togglePage(): void {
    const totalSteps = this.lastReport?.sections.reduce((acc, s) => acc + s.steps.length, 0) ?? 0;
    if (this.currentPage === "summary") {
      this.setPage("details");
    } else if (this.currentPage === "details" && totalSteps > 16) {
      this.setPage("details2");
    } else {
      this.setPage("summary");
    }
  }

  setBlurTestVisible(visible: boolean): void {
    this.blurProbeEl.style.display = visible ? "flex" : "none";
  }

  showProgress(progress: PerfSuiteProgress): void {
    this.reportEl.style.display = "none";
    this.hudBarEl.style.display = "flex";
    const pct =
      progress.totalSteps > 0
        ? Math.max(
            2,
            Math.min(100, Math.round((progress.currentIndex / progress.totalSteps) * 100)),
          )
        : 0;
    this.hudStageEl.textContent = `[${String(progress.currentIndex)}/${String(progress.totalSteps)}] ${progress.stageTitle}`;
    const liveSuffix =
      progress.liveFps > 0
        ? ` · ${String(round1(progress.liveFps))} FPS · ${String(progress.liveCpuMs)} ms CPU`
        : "";
    this.hudStepEl.textContent = `${progress.stepLabel}${liveSuffix}  (B / Esc: Abort)`;
    this.hudFillEl.style.width = `${String(pct)}%`;
  }

  showReport(report: PerfSuiteReport): void {
    this.lastReport = report;
    this.hudBarEl.style.display = "none";
    this.blurProbeEl.style.display = "none";
    this.reportEl.style.display = "flex";
    this.renderHeader(report.capabilities, report);
    this.renderReportBody(report);
  }

  showError(message: string): void {
    this.reportEl.style.display = "none";
    this.blurProbeEl.style.display = "none";
    this.hudBarEl.style.display = "flex";
    this.hudStageEl.textContent = "Performance Suite Error";
    this.hudStepEl.textContent = `${message}  (A / Enter: Retry · B / Esc: Launcher)`;
    this.hudFillEl.style.width = "100%";
  }

  dispose(): void {
    this.root.remove();
  }

  private renderHeader(caps: DeviceCapabilities, report: PerfSuiteReport): void {
    const doc = this.root.ownerDocument;
    const hostTag = caps.isXboxHost ? "XBOX UWP" : "BROWSER";
    const uwpTag = caps.uwpVersion ? ` · UWP ${caps.uwpVersion}` : "";
    const memTag = caps.deviceMemoryGb !== null ? ` · ${String(caps.deviceMemoryGb)}GB` : "";
    const cleanRenderer = caps.renderer.replace(/^ANGLE \((.*)\)$/, "$1").slice(0, 74);

    this.subtitleEl.textContent = `${hostTag}${uwpTag} · ${cleanRenderer} · ${String(caps.backingWidth)}×${String(caps.backingHeight)} @ ${String(caps.detectedRefreshHz)}Hz (DPR ${String(caps.devicePixelRatio)}) · ${String(caps.hardwareConcurrency)}c${memTag}`;

    const badgeEntries: readonly [string, "ok" | "off" | "neutral"][] = [
      ["BC7", caps.compressedTextures.bptc ? "ok" : "off"],
      ["S3TC", caps.compressedTextures.s3tc ? "ok" : "off"],
      ["ETC", caps.compressedTextures.etc ? "ok" : "off"],
      ["ASTC", caps.compressedTextures.astc ? "ok" : "off"],
      ["GPU-T", caps.timerQueryAvailable ? "ok" : "off"],
      ["WebGPU", caps.webGpuAvailable ? "ok" : "off"],
      [`MAXTEX ${String(caps.maxTextureSize)}`, "neutral"],
      [`UBO ${String(caps.maxUniformBufferBindings)}`, "neutral"],
    ];

    this.badgesEl.replaceChildren();
    for (const [text, tone] of badgeEntries) {
      const span = doc.createElement("span");
      span.className = "perf-suite-badge";
      if (tone !== "neutral") {
        span.dataset["tone"] = tone;
      }
      span.textContent = text;
      this.badgesEl.appendChild(span);
    }

    const totalSteps = report.sections.reduce((acc, s) => acc + s.steps.length, 0);
    const totalPages = totalSteps > 16 ? 3 : 2;
    const pageNum = this.currentPage === "summary" ? 1 : this.currentPage === "details" ? 2 : 3;
    this.metaEl.textContent = `Web ${caps.webBuildHash} · ${String(report.totalDurationSec)}s · Page ${String(pageNum)}/${String(totalPages)}`;
  }

  private renderReportBody(report: PerfSuiteReport): void {
    const doc = this.root.ownerDocument;
    this.tableWrapEl.replaceChildren();
    const totalSteps = report.sections.reduce((acc, s) => acc + s.steps.length, 0);
    const totalPages = totalSteps > 16 ? 3 : 2;
    const pageNum = this.currentPage === "summary" ? 1 : this.currentPage === "details" ? 2 : 3;
    this.metaEl.textContent = `Web ${report.capabilities.webBuildHash} · ${String(report.totalDurationSec)}s · Page ${String(pageNum)}/${String(totalPages)}`;

    const table = doc.createElement("table");
    table.className =
      this.currentPage !== "summary" ? "perf-suite-table compact" : "perf-suite-table";

    if (this.currentPage === "summary") {
      const thead = doc.createElement("thead");
      const hrow = doc.createElement("tr");
      for (const heading of ["Benchmark", "Measured Limit / Result", "Timing & Notes", "Gate"]) {
        const th = doc.createElement("th");
        th.textContent = heading;
        hrow.appendChild(th);
      }
      thead.appendChild(hrow);
      table.appendChild(thead);

      const tbody = doc.createElement("tbody");
      const rows = buildScorecardRows(report);
      for (const row of rows) {
        const tr = doc.createElement("tr");
        const tdLabel = doc.createElement("td");
        tdLabel.style.fontWeight = "700";
        tdLabel.textContent = row.label;

        const tdResult = doc.createElement("td");
        tdResult.className = "perf-suite-mono";
        tdResult.style.fontWeight = "800";
        tdResult.style.color = "#f8fafc";
        tdResult.textContent = row.result;

        const tdTiming = doc.createElement("td");
        tdTiming.className = "perf-suite-mono";
        tdTiming.style.color = "#cbd5e1";
        tdTiming.style.fontSize = "15px";
        tdTiming.textContent = row.timing;

        const tdStatus = doc.createElement("td");
        const pill = doc.createElement("span");
        pill.className = "perf-suite-status";
        pill.dataset["status"] = row.status;
        pill.textContent = statusLabel(row.status);
        tdStatus.appendChild(pill);

        tr.appendChild(tdLabel);
        tr.appendChild(tdResult);
        tr.appendChild(tdTiming);
        tr.appendChild(tdStatus);
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
    } else {
      const thead = doc.createElement("thead");
      const hrow = doc.createElement("tr");
      for (const heading of [
        "Stage / Step",
        "FPS",
        "p50 rAF",
        "p95 rAF",
        "p95 CPU",
        "GPU p50",
        "Compile",
        "60f",
      ]) {
        const th = doc.createElement("th");
        th.textContent = heading;
        hrow.appendChild(th);
      }
      thead.appendChild(hrow);
      table.appendChild(thead);

      const tbody = doc.createElement("tbody");
      const allSteps = report.sections.flatMap((section) =>
        section.steps.map((step) => ({ sectionTitle: section.title, step })),
      );
      const pageSize = 16;
      const startIdx = this.currentPage === "details2" ? pageSize : 0;
      const shown = allSteps.slice(startIdx, startIdx + pageSize);
      for (const { sectionTitle, step } of shown) {
        const tr = doc.createElement("tr");
        const cells = [
          `${sectionTitle}: ${step.label}`,
          String(step.fps),
          `${String(step.p50RafMs)} ms`,
          `${String(step.p95RafMs)} ms`,
          `${String(step.p95CpuMs)} ms`,
          step.p50GpuMs !== null ? `${String(step.p50GpuMs)} ms` : "-",
          step.compileMs !== null ? `${String(step.compileMs)} ms` : "-",
          step.passed60Fps ? "OK" : "MISS",
        ];
        for (let i = 0; i < cells.length; i += 1) {
          const td = doc.createElement("td");
          td.className = i > 0 ? "perf-suite-mono" : "";
          td.textContent = cells[i] ?? "";
          if (i === cells.length - 1) {
            td.style.color = step.passed60Fps ? "#86efac" : "#fca5a5";
            td.style.fontWeight = "800";
          }
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
    }

    this.tableWrapEl.appendChild(table);
  }
}
