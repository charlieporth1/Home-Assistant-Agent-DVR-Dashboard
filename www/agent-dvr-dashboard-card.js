/**
 * Agent DVR Camera Wall Dashboard Card for Home Assistant
 *
 * Custom Lovelace card: `custom:agent-dvr-wall-card`
 *
 * Features:
 *  - Auto-populates cameras from Home Assistant (`camera.*`), with source filtering
 *    (All Cameras, Agent DVR, Online Only) and search.
 *  - Configurable N×N video wall grid from 4×4 up to 13×13 (with pagination or full scroll).
 *  - Drag-and-drop tile reordering (+ touch-friendly move buttons) persisted in localStorage,
 *    plus automatic PTZ pan/tilt controls for supported cameras in the enlarged live modal.
 *  - Two viewing modes:
 *      1. Still Images at a user-selectable interval (1s–3600s) with dynamic interval-based
 *         NVR + Home Assistant CPU load warnings.
 *      2. Live Video with an explicit confirmation dialog and persistent banner warning about
 *         CPU usage on both the NVR and Home Assistant.
 *  - Click any camera tile (still or live) to open an enlarged live video modal with
 *    <ha-camera-stream> (and MJPEG fallback), Prev/Next navigation, and PTZ controls.
 *  - Anti-tab-freeze architecture: strict camera-only hass memoization, staggered snapshot
 *    loading (max 4 concurrent), automatic pause on hidden tab, and full stream teardown.
 *
 * Zero external dependencies.
 */

const CARD_VERSION = "1.2.0";
const MIN_GRID = 4;
const MAX_GRID = 13;
const DEFAULT_GRID = 4;
const DEFAULT_INTERVAL_SEC = 10;
const MAX_CONCURRENT_SNAPSHOTS = 4;
const PRESET_INTERVALS = [1, 2, 5, 10, 15, 30, 60, 120, 300];

const CAMERA_FEATURE_STREAM = 2;

const STYLES = `
  :host {
    display: block;
    --ad-bg: var(--ha-card-background, var(--card-background-color, #14171f));
    --ad-surface: rgba(127, 138, 168, 0.08);
    --ad-surface-strong: rgba(127, 138, 168, 0.16);
    --ad-border: var(--divider-color, rgba(127, 138, 168, 0.2));
    --ad-text: var(--primary-text-color, #eef1f7);
    --ad-muted: var(--secondary-text-color, #9aa4b8);
    --ad-accent: var(--primary-color, #38bdf8);
    --ad-green: #22c55e;
    --ad-amber: #f59e0b;
    --ad-red: #ef4444;
    --ad-radius: var(--ha-card-border-radius, 12px);
    box-sizing: border-box;
    font-family: var(--paper-font-body1_-_font-family, system-ui, -apple-system, sans-serif);
  }

  * {
    box-sizing: border-box;
  }

  ha-card {
    background: var(--ad-bg);
    color: var(--ad-text);
    border: 1px solid var(--ad-border);
    border-radius: var(--ad-radius);
    padding: 12px 14px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    overflow: hidden;
    position: relative;
  }

  /* Fullscreen & Kiosk Minimal Chrome Mode */
  :host(:fullscreen),
  :host(:-webkit-full-screen),
  :host(.ad-css-fullscreen) {
    width: 100vw;
    height: 100dvh;
    background: #090b10;
    overflow: auto;
  }

  :host(.ad-css-fullscreen) {
    position: fixed;
    inset: 0;
    z-index: 9998;
    padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px)
      env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  }

  :host(:fullscreen) ha-card,
  :host(:-webkit-full-screen) ha-card,
  :host(.ad-css-fullscreen) ha-card,
  ha-card.ad-kiosk-ui {
    min-height: 100dvh;
    border: none;
    border-radius: 0;
    background: #090b10;
  }

  ha-card.ad-kiosk-ui {
    padding: 4px;
    gap: 4px;
  }

  ha-card.ad-kiosk-ui .ad-toolbar,
  ha-card.ad-kiosk-ui .ad-footer {
    display: none;
  }

  ha-card.ad-kiosk-ui .ad-banner:not(.level-high) {
    display: none;
  }

  .ad-kiosk-fab {
    display: none;
    position: fixed;
    top: calc(8px + env(safe-area-inset-top, 0px));
    right: calc(8px + env(safe-area-inset-right, 0px));
    z-index: 9000;
    gap: 6px;
    align-items: center;
    padding: 5px 8px;
    border-radius: 999px;
    background: rgba(10, 13, 20, 0.72);
    border: 1px solid rgba(148, 163, 184, 0.3);
    backdrop-filter: blur(6px);
    opacity: 0.35;
    transition: opacity 0.2s ease, background 0.2s ease;
  }

  ha-card.ad-kiosk-ui .ad-kiosk-fab {
    display: inline-flex;
  }

  .ad-kiosk-fab:hover,
  .ad-kiosk-fab:focus-within {
    opacity: 1;
    background: rgba(15, 20, 30, 0.94);
  }

  @media (hover: none) {
    .ad-kiosk-fab {
      opacity: 0.85;
    }
  }

  .ad-mobile-toggle {
    display: none;
  }

  .ad-toolbar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  /* Toolbar */
  .ad-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .ad-title-group {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .ad-icon-badge {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    background: rgba(56, 189, 248, 0.15);
    color: var(--ad-accent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .ad-title {
    font-size: 16px;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
  }

  .ad-subtitle {
    font-size: 12px;
    color: var(--ad-muted);
  }

  .ad-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .ad-control-group {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: var(--ad-surface);
    border: 1px solid var(--ad-border);
    border-radius: 8px;
    padding: 3px 6px;
    font-size: 12px;
  }

  .ad-control-group label {
    color: var(--ad-muted);
    font-size: 11px;
    font-weight: 500;
    margin-right: 2px;
    white-space: nowrap;
  }

  .ad-btn {
    appearance: none;
    border: 1px solid var(--ad-border);
    background: var(--ad-surface);
    color: var(--ad-text);
    border-radius: 7px;
    padding: 5px 9px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: background 0.15s ease, border-color 0.15s ease;
    white-space: nowrap;
  }

  .ad-btn:hover:not(:disabled) {
    background: var(--ad-surface-strong);
    border-color: var(--ad-accent);
  }

  .ad-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .ad-btn.active {
    background: rgba(56, 189, 248, 0.22);
    border-color: var(--ad-accent);
    color: var(--ad-text);
  }

  .ad-btn.danger-active {
    background: rgba(239, 68, 68, 0.22);
    border-color: var(--ad-red);
    color: #fecaca;
  }

  .ad-btn.icon-only {
    padding: 4px 7px;
    min-width: 26px;
    justify-content: center;
  }

  .ad-select,
  .ad-input {
    background: transparent;
    color: var(--ad-text);
    border: 1px solid var(--ad-border);
    border-radius: 6px;
    padding: 4px 7px;
    font-size: 12px;
    outline: none;
  }

  .ad-select option {
    background: #1b202c;
    color: #eef1f7;
  }

  .ad-input:focus,
  .ad-select:focus {
    border-color: var(--ad-accent);
  }

  .ad-input.search {
    width: 140px;
    background: var(--ad-surface);
  }

  .ad-input.custom-interval {
    width: 58px;
    text-align: center;
  }

  /* Segmented mode switcher */
  .ad-segmented {
    display: inline-flex;
    background: var(--ad-surface);
    border: 1px solid var(--ad-border);
    border-radius: 8px;
    padding: 2px;
    gap: 2px;
  }

  .ad-segmented button {
    border: none;
    background: transparent;
    color: var(--ad-muted);
    padding: 5px 10px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: background 0.15s ease, color 0.15s ease;
  }

  .ad-segmented button.active {
    background: rgba(56, 189, 248, 0.22);
    color: var(--ad-text);
  }

  .ad-segmented button.live.active {
    background: rgba(239, 68, 68, 0.25);
    color: #fecaca;
  }

  /* CPU Warning Banner */
  .ad-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    border-radius: 9px;
    font-size: 12px;
    line-height: 1.4;
    border: 1px solid transparent;
  }

  .ad-banner.level-high {
    background: rgba(239, 68, 68, 0.14);
    border-color: rgba(239, 68, 68, 0.45);
    color: #fecaca;
  }

  .ad-banner.level-medium {
    background: rgba(245, 158, 11, 0.14);
    border-color: rgba(245, 158, 11, 0.42);
    color: #fde68a;
  }

  .ad-banner.level-low {
    background: rgba(34, 197, 94, 0.1);
    border-color: rgba(34, 197, 94, 0.32);
    color: #bbf7d0;
  }

  .ad-banner-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .ad-banner-badge {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 2px 6px;
    border-radius: 4px;
    flex-shrink: 0;
    background: rgba(0, 0, 0, 0.28);
  }

  /* Camera Grid */
  .ad-grid {
    display: grid;
    grid-template-columns: repeat(var(--ad-cols, 4), minmax(0, 1fr));
    gap: var(--ad-gap, 6px);
    width: 100%;
  }

  .ad-grid.dense {
    --ad-gap: 3px;
  }

  .ad-tile {
    position: relative;
    aspect-ratio: 16 / 9;
    background: #0b0d12;
    border-radius: 7px;
    overflow: hidden;
    border: 1px solid var(--ad-border);
    cursor: pointer;
    user-select: none;
    transition: border-color 0.15s ease, transform 0.12s ease, opacity 0.15s ease;
  }

  .ad-tile:hover {
    border-color: var(--ad-accent);
  }

  .ad-tile.dragging {
    opacity: 0.4;
    transform: scale(0.97);
    border-style: dashed;
    border-color: var(--ad-accent);
  }

  .ad-tile.drag-over {
    border-color: var(--ad-green);
    box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.55);
  }

  .ad-tile.unavailable {
    border-color: rgba(239, 68, 68, 0.35);
  }

  .ad-media {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #090b10;
    position: relative;
  }

  .ad-media img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    pointer-events: none;
  }

  .ad-media ha-camera-stream {
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
  }

  .ad-placeholder {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    color: var(--ad-muted);
    font-size: 11px;
    text-align: center;
    padding: 6px;
    background: radial-gradient(circle at center, rgba(56, 189, 248, 0.06), transparent 70%);
  }

  /* Tile Overlays */
  .ad-tile-top {
    position: absolute;
    top: 4px;
    left: 4px;
    right: 4px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    pointer-events: none;
    z-index: 2;
  }

  .ad-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    border-radius: 5px;
    background: rgba(9, 11, 16, 0.74);
    backdrop-filter: blur(4px);
    color: #eef1f7;
    font-size: 10px;
    font-weight: 600;
    line-height: 1.2;
  }

  .ad-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ad-green);
    flex-shrink: 0;
  }

  .ad-dot.live {
    background: var(--ad-red);
    box-shadow: 0 0 6px var(--ad-red);
  }

  .ad-dot.recording {
    background: var(--ad-red);
  }

  .ad-dot.unavailable {
    background: #64748b;
  }

  .ad-tile-actions {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    pointer-events: auto;
    opacity: 0;
    transition: opacity 0.15s ease;
  }

  .ad-tile:hover .ad-tile-actions,
  .ad-rearrange-active .ad-tile-actions {
    opacity: 1;
  }

  .ad-tile-btn {
    border: 1px solid rgba(255, 255, 255, 0.2);
    background: rgba(9, 11, 16, 0.8);
    color: #eef1f7;
    border-radius: 5px;
    padding: 2px 5px;
    font-size: 11px;
    cursor: pointer;
    line-height: 1.2;
  }

  .ad-tile-btn:hover {
    background: rgba(56, 189, 248, 0.35);
    border-color: var(--ad-accent);
  }

  .ad-drag-handle {
    cursor: grab;
  }

  .ad-drag-handle:active {
    cursor: grabbing;
  }

  .ad-tile-bottom {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 14px 7px 5px;
    background: linear-gradient(to top, rgba(6, 8, 12, 0.88), rgba(6, 8, 12, 0));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    pointer-events: none;
    z-index: 2;
  }

  .ad-cam-name {
    font-size: 11px;
    font-weight: 600;
    color: #f8fafc;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
  }

  .ad-grid.dense .ad-cam-name {
    font-size: 9px;
  }

  .ad-grid.dense .ad-pill {
    font-size: 8px;
    padding: 1px 4px;
  }

  .ad-grid.dense .ad-tile-bottom {
    padding: 8px 4px 3px;
  }

  .ad-empty-slot {
    aspect-ratio: 16 / 9;
    border-radius: 7px;
    border: 1px dashed rgba(127, 138, 168, 0.16);
    background: rgba(127, 138, 168, 0.03);
    display: flex;
    align-items: center;
    justify-content: center;
    color: rgba(154, 164, 184, 0.35);
    font-size: 10px;
  }

  /* Footer / Pagination */
  .ad-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--ad-muted);
    padding-top: 2px;
  }

  .ad-pagination {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  /* Modals (Enlarged Live Video & CPU Confirmation) */
  .ad-modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(4, 6, 10, 0.84);
    backdrop-filter: blur(5px);
    z-index: 9999;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }

  .ad-modal {
    background: #141822;
    color: var(--ad-text);
    border: 1px solid rgba(148, 163, 184, 0.25);
    border-radius: 14px;
    width: min(1100px, 96vw);
    max-height: 94vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
  }

  .ad-modal.confirm {
    width: min(500px, 94vw);
  }

  .ad-modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--ad-border);
    background: rgba(255, 255, 255, 0.02);
  }

  .ad-modal-title-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .ad-modal-title {
    font-size: 15px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ad-modal-entity {
    font-size: 11px;
    color: var(--ad-muted);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  .ad-modal-body {
    position: relative;
    background: #07090e;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 320px;
    max-height: 75vh;
    aspect-ratio: 16 / 9;
    width: 100%;
    overflow: hidden;
  }

  .ad-modal-body ha-camera-stream,
  .ad-modal-body img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }

  .ad-modal-confirm-body {
    padding: 18px 20px;
    font-size: 13px;
    line-height: 1.55;
    color: var(--ad-text);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ad-modal-confirm-warn {
    background: rgba(239, 68, 68, 0.14);
    border: 1px solid rgba(239, 68, 68, 0.4);
    border-radius: 8px;
    padding: 10px 12px;
    color: #fecaca;
    font-size: 12px;
  }

  .ad-modal-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 16px;
    border-top: 1px solid var(--ad-border);
    background: rgba(255, 255, 255, 0.02);
  }

  /* PTZ Pad inside enlarged modal */
  .ad-ptz-pad {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: var(--ad-surface);
    border: 1px solid var(--ad-border);
    border-radius: 8px;
    padding: 3px 6px;
  }

  .ad-ptz-label {
    font-size: 11px;
    color: var(--ad-muted);
    font-weight: 600;
    margin-right: 4px;
  }

  .ad-empty-state {
    padding: 36px 20px;
    text-align: center;
    color: var(--ad-muted);
    font-size: 13px;
    border: 1px dashed var(--ad-border);
    border-radius: 10px;
  }

  .ad-btn,
  .ad-segmented button,
  .ad-tile,
  .ad-tile-btn {
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
  }

  @media (max-width: 720px) {
    ha-card {
      padding: 8px 8px calc(10px + env(safe-area-inset-bottom, 0px));
      gap: 8px;
    }
    .ad-toolbar {
      flex-direction: column;
      align-items: stretch;
      gap: 8px;
    }
    .ad-title {
      font-size: 14px;
    }
    .ad-subtitle {
      font-size: 11px;
    }
    .ad-mobile-toggle {
      display: inline-flex;
      flex-shrink: 0;
    }
    .ad-controls {
      justify-content: flex-start;
      gap: 6px;
    }
    .ad-controls.mobile-collapsed {
      display: none;
    }
    .ad-btn,
    .ad-segmented button {
      min-height: 36px;
      padding: 6px 10px;
      font-size: 12px;
    }
    .ad-select,
    .ad-input {
      min-height: 34px;
      font-size: 13px;
    }
    .ad-input.search {
      flex: 1 1 140px;
      width: auto;
    }
    .ad-tile-btn {
      min-width: 32px;
      min-height: 30px;
      font-size: 13px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .ad-banner {
      flex-direction: column;
      align-items: stretch;
      gap: 6px;
      padding: 7px 10px;
      font-size: 11px;
    }
    .ad-footer {
      flex-direction: column;
      align-items: stretch;
      gap: 6px;
      font-size: 11px;
    }
    .ad-pagination {
      flex-wrap: wrap;
      justify-content: space-between;
    }
    .ad-modal-backdrop {
      padding: env(safe-area-inset-top, 6px) 6px env(safe-area-inset-bottom, 6px);
    }
    .ad-modal {
      width: 100%;
      max-height: calc(100dvh - 12px);
      border-radius: 12px;
    }
    .ad-modal-header {
      flex-wrap: wrap;
      padding: 10px 12px;
    }
    .ad-modal-body {
      min-height: 220px;
      max-height: 60dvh;
    }
    .ad-modal-footer {
      padding: 10px 12px;
      justify-content: center;
    }
    .ad-ptz-pad .ad-btn {
      min-width: 42px;
      min-height: 40px;
      font-size: 15px;
    }
  }
`;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cssEscape(value) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return String(value ?? "").replace(/([!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, "\\$1");
}

function clampGridSize(n) {
  const num = parseInt(n, 10);
  if (Number.isNaN(num)) return DEFAULT_GRID;
  return Math.max(MIN_GRID, Math.min(MAX_GRID, num));
}

function clampInterval(sec) {
  const num = parseInt(sec, 10);
  if (Number.isNaN(num) || num < 1) return DEFAULT_INTERVAL_SEC;
  return Math.min(3600, num);
}

/**
 * Assess CPU impact for still-image polling based on interval and visible camera count.
 */
export function assessStillCpuImpact(intervalSec, cameraCount) {
  const safeInterval = Math.max(1, Number(intervalSec) || DEFAULT_INTERVAL_SEC);
  const safeCount = Math.max(0, Number(cameraCount) || 0);
  const reqPerSec = safeCount / safeInterval;
  const reqPerMin = Math.round(reqPerSec * 60);

  if (safeInterval <= 5 || reqPerSec >= 2) {
    return {
      level: "high",
      label: "High CPU Impact",
      reqPerSec,
      reqPerMin,
      message:
        `Still images every ${safeInterval}s across ${safeCount} camera${safeCount === 1 ? "" : "s"} ` +
        `(~${reqPerSec.toFixed(1)} req/s, ~${reqPerMin}/min) will increase CPU usage on both your NVR ` +
        `and Home Assistant. Consider increasing the interval to 10–30s.`,
    };
  }
  if (safeInterval <= 15 || reqPerSec >= 0.5) {
    return {
      level: "medium",
      label: "Moderate CPU Impact",
      reqPerSec,
      reqPerMin,
      message:
        `Still images every ${safeInterval}s across ${safeCount} camera${safeCount === 1 ? "" : "s"} ` +
        `(~${reqPerMin} snapshots/min) uses moderate periodic CPU on both your NVR and Home Assistant.`,
    };
  }
  return {
    level: "low",
    label: "Low CPU Impact",
    reqPerSec,
    reqPerMin,
    message:
      `Still images every ${safeInterval}s across ${safeCount} camera${safeCount === 1 ? "" : "s"} ` +
      `(~${reqPerMin} snapshots/min) — low CPU impact on your NVR and Home Assistant.`,
  };
}

/**
 * Discover PTZ button entities (e.g. Tapo / TP-Link) associated with a camera entity.
 */
export function findPtzButtons(hass, cameraEntityId) {
  if (!hass || !hass.states || !cameraEntityId) return null;
  const base = cameraEntityId
    .replace(/^camera\./, "")
    .replace(/_(live_view|mainstream|substream|hd_stream|sd_stream)(_\d+)?$/, "");
  if (!base) return null;

  const candidates = {
    left: `button.${base}_pan_left`,
    right: `button.${base}_pan_right`,
    up: `button.${base}_tilt_up`,
    down: `button.${base}_tilt_down`,
  };
  const found = {};
  let count = 0;
  for (const [dir, eid] of Object.entries(candidates)) {
    if (hass.states[eid]) {
      found[dir] = eid;
      count++;
    }
  }
  return count > 0 ? found : null;
}

class AgentDvrWallCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });

    this._config = {};
    this._hass = null;

    // UI State
    this._gridSize = DEFAULT_GRID; // 4..13 (N×N)
    this._mode = "still"; // "still" | "live"
    this._intervalSec = DEFAULT_INTERVAL_SEC;
    this._sourceFilter = "all"; // "all" | "agent_dvr" | "online"
    this._searchQuery = "";
    this._rearrangeMode = false;
    this._showAllRows = false;
    this._showEmptySlots = false;
    this._hideUnavailable = true;
    this._kioskUi = false;
    this._isFullscreen = false;
    this._mobileFit = true; // Auto-fit 2-col portrait / 3-col landscape on small mobile screens
    this._mobileControlsOpen = false;
    this._isMobileViewport = typeof window !== "undefined" && Number(window.innerWidth) > 0 && window.innerWidth <= 720;
    this._page = 0;

    // Persisted camera order
    this._customOrder = [];

    // Modal state
    this._enlargedEntityId = null;
    this._confirmLiveOpen = false;
    this._pendingFastInterval = null;

    // Internal tracking for anti-freeze memoization & snapshot scheduling
    this._cameraList = [];
    this._lastCameraFingerprint = "";
    this._lastGridSignature = "";
    this._snapshotTimer = null;
    this._inFlightSnapshots = new Set();
    this._snapshotQueue = [];
    this._activeSnapshots = 0;
    this._dragSourceId = null;
    this._tabHidden = false;
    this._initialized = false;

    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onFullscreenChange = this._handleFullscreenChange.bind(this);
    this._onResize = this._handleResize.bind(this);
  }

  static getStubConfig() {
    return {
      title: "Agent DVR Camera Wall",
      default_grid: 4,
      default_mode: "still",
      default_interval: 10,
      source_filter: "all",
      hide_unavailable: true,
    };
  }

  setConfig(config) {
    this._config = {
      title: "Agent DVR Camera Wall",
      default_grid: DEFAULT_GRID,
      default_mode: "still",
      default_interval: DEFAULT_INTERVAL_SEC,
      source_filter: "all",
      agent_dvr_pattern: "desktop_ru7renf|agent_dvr",
      exclude_patterns: ["roomba_map"],
      hide_unavailable: true,
      kiosk_ui: false,
      storage_key: "agent_dvr_wall_v1",
      ...config,
    };

    this._gridSize = clampGridSize(this._config.default_grid);
    this._mode = this._config.default_mode === "live" ? "live" : "still";
    this._intervalSec = clampInterval(this._config.default_interval);
    this._sourceFilter = this._config.source_filter || "all";
    this._hideUnavailable = this._config.hide_unavailable !== false;
    this._kioskUi = Boolean(this._config.kiosk_ui);

    this._loadPreferences();
    if (this._hass) {
      this._syncFromHass(true);
    }
  }

  getCardSize() {
    return 8;
  }

  connectedCallback() {
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this._onVisibilityChange);
      document.addEventListener("keydown", this._onKeyDown);
      document.addEventListener("fullscreenchange", this._onFullscreenChange);
      document.addEventListener("webkitfullscreenchange", this._onFullscreenChange);
      this._tabHidden = Boolean(document.hidden);
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("resize", this._onResize);
      window.addEventListener("orientationchange", this._onResize);
    }
    if (!this._initialized) {
      this._buildShell();
      this._initialized = true;
    }
    if (this._hass) {
      this._syncFromHass(true);
    }
    this._restartSnapshotTimer();
  }

  disconnectedCallback() {
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
      document.removeEventListener("keydown", this._onKeyDown);
      document.removeEventListener("fullscreenchange", this._onFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", this._onFullscreenChange);
    }
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("orientationchange", this._onResize);
    }
    this._stopSnapshotTimer();
    this._teardownAllLiveStreams();
    this._closeEnlargedModal(false);
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._initialized) return;
    this._syncFromHass(false);
  }

  // ---------------------------------------------------------------------------
  // Persistence (localStorage)
  // ---------------------------------------------------------------------------

  _getStorageKey(suffix) {
    return `${this._config.storage_key || "agent_dvr_wall_v1"}:${suffix}`;
  }

  _loadPreferences() {
    try {
      if (typeof localStorage === "undefined") return;
      const savedOrder = localStorage.getItem(this._getStorageKey("order"));
      if (savedOrder) {
        const parsed = JSON.parse(savedOrder);
        if (Array.isArray(parsed)) this._customOrder = parsed;
      }
      const savedPrefs = localStorage.getItem(this._getStorageKey("prefs"));
      if (savedPrefs) {
        const p = JSON.parse(savedPrefs);
        if (p.gridSize) this._gridSize = clampGridSize(p.gridSize);
        if (p.intervalSec) this._intervalSec = clampInterval(p.intervalSec);
        if (p.sourceFilter) this._sourceFilter = p.sourceFilter;
        if (typeof p.hideUnavailable === "boolean") this._hideUnavailable = p.hideUnavailable;
        if (typeof p.showAllRows === "boolean") this._showAllRows = p.showAllRows;
        if (typeof p.showEmptySlots === "boolean") this._showEmptySlots = p.showEmptySlots;
        // Intentionally never auto-restore "live" mode on page reload to protect NVR & HA CPU
      }
    } catch (_) {
      // Ignore storage quota / privacy errors
    }
  }

  _savePreferences() {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(
        this._getStorageKey("prefs"),
        JSON.stringify({
          gridSize: this._gridSize,
          intervalSec: this._intervalSec,
          sourceFilter: this._sourceFilter,
          hideUnavailable: this._hideUnavailable,
          showAllRows: this._showAllRows,
          showEmptySlots: this._showEmptySlots,
        })
      );
    } catch (_) {
      // Ignore storage errors
    }
  }

  _saveOrder() {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(this._getStorageKey("order"), JSON.stringify(this._customOrder));
    } catch (_) {
      // Ignore storage errors
    }
  }

  // ---------------------------------------------------------------------------
  // Camera Auto-Population & Memoized Hass Sync (Anti-Tab-Freeze)
  // ---------------------------------------------------------------------------

  _discoverCameras() {
    if (!this._hass || !this._hass.states) return [];

    const states = this._hass.states;
    const excludeRegexes = (this._config.exclude_patterns || [])
      .map((p) => {
        try {
          return new RegExp(p, "i");
        } catch (_) {
          return null;
        }
      })
      .filter(Boolean);

    let agentRegex = null;
    try {
      agentRegex = new RegExp(this._config.agent_dvr_pattern || "desktop_ru7renf|agent_dvr", "i");
    } catch (_) {
      agentRegex = /desktop_ru7renf|agent_dvr/i;
    }

    const explicitEntities = Array.isArray(this._config.entities) && this._config.entities.length > 0
      ? this._config.entities
      : null;

    const allCamIds = explicitEntities
      ? explicitEntities.filter((id) => states[id])
      : Object.keys(states).filter((id) => id.startsWith("camera."));

    const search = this._searchQuery.trim().toLowerCase();
    const result = [];

    for (const entityId of allCamIds) {
      if (excludeRegexes.some((rx) => rx.test(entityId))) continue;
      const st = states[entityId];
      if (!st) continue;

      const isUnavailable = st.state === "unavailable" || st.state === "unknown";
      const isAgentDvr = agentRegex.test(entityId);
      const friendlyName = (st.attributes && st.attributes.friendly_name) || entityId.replace(/^camera\./, "");

      if (this._sourceFilter === "agent_dvr" && !isAgentDvr) continue;
      if (this._sourceFilter === "online" && isUnavailable) continue;
      if (this._hideUnavailable && isUnavailable && this._sourceFilter !== "all_including_offline") continue;

      if (search) {
        const hay = `${entityId} ${friendlyName}`.toLowerCase();
        if (!hay.includes(search)) continue;
      }

      result.push({
        entity_id: entityId,
        name: friendlyName,
        state: st.state,
        isUnavailable,
        isAgentDvr,
        access_token: st.attributes ? st.attributes.access_token : "",
        entity_picture: st.attributes ? st.attributes.entity_picture : "",
        supported_features: (st.attributes && st.attributes.supported_features) || 0,
      });
    }

    // Apply persisted drag-and-drop custom order, appending newly discovered cameras
    const orderIndex = new Map();
    this._customOrder.forEach((id, idx) => orderIndex.set(id, idx));

    result.sort((a, b) => {
      const ia = orderIndex.has(a.entity_id) ? orderIndex.get(a.entity_id) : Number.MAX_SAFE_INTEGER;
      const ib = orderIndex.has(b.entity_id) ? orderIndex.get(b.entity_id) : Number.MAX_SAFE_INTEGER;
      if (ia !== ib) return ia - ib;
      // Online cameras before unavailable, then Agent DVR first, then natural name order
      if (a.isUnavailable !== b.isUnavailable) return a.isUnavailable ? 1 : -1;
      if (a.isAgentDvr !== b.isAgentDvr) return a.isAgentDvr ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    });

    return result;
  }

  _computeCameraFingerprint(cameras) {
    // Only capture fields that affect UI rendering — ignores unrelated HA entities!
    return cameras
      .map((c) => `${c.entity_id}|${c.state}|${c.name}|${c.access_token ? c.access_token.slice(0, 8) : ""}`)
      .join(";");
  }

  _syncFromHass(forceRender) {
    const cameras = this._discoverCameras();
    const fingerprint = this._computeCameraFingerprint(cameras);

    if (!forceRender && fingerprint === this._lastCameraFingerprint) {
      return; // Strict memoization: skip work on unrelated hass updates!
    }

    this._lastCameraFingerprint = fingerprint;
    this._cameraList = cameras;

    // Clamp pagination page
    const pageCapacity = this._gridSize * this._gridSize;
    const totalPages = Math.max(1, Math.ceil(cameras.length / pageCapacity));
    if (this._page >= totalPages) this._page = totalPages - 1;

    this._renderToolbarState();
    this._renderCpuBanner();
    this._renderGrid(forceRender);
    this._renderFooter();
  }

  _getVisibleCameras() {
    if (this._showAllRows) return this._cameraList;
    const capacity = this._gridSize * this._gridSize;
    const start = this._page * capacity;
    return this._cameraList.slice(start, start + capacity);
  }

  // ---------------------------------------------------------------------------
  // Initial Shell Construction
  // ---------------------------------------------------------------------------

  _buildShell() {
    const gridOptions = [];
    for (let n = MIN_GRID; n <= MAX_GRID; n++) {
      gridOptions.push(`<option value="${n}">${n}×${n} (${n * n})</option>`);
    }
    const intervalOptions = PRESET_INTERVALS.map(
      (s) => `<option value="${s}">${s < 60 ? `${s}s` : `${s / 60}m`}</option>`
    ).join("");

    this.shadowRoot.innerHTML = `
      <style>${STYLES}</style>
      <ha-card id="ad-card">
        <!-- Floating Kiosk Controls (shown when controls are hidden) -->
        <div class="ad-kiosk-fab" id="ad-kiosk-fab">
          <button type="button" id="btn-fab-controls" class="ad-btn" title="Show toolbar controls (K)">⚙ Controls</button>
          <button type="button" id="btn-fab-fullscreen" class="ad-btn" title="Toggle fullscreen (F)">⛶ Fullscreen</button>
          <button type="button" id="btn-fab-ha-menu" class="ad-btn" title="Toggle Home Assistant header & sidebar">☰ HA Menu</button>
        </div>

        <div class="ad-toolbar">
          <div class="ad-toolbar-head">
            <div class="ad-title-group">
              <div class="ad-icon-badge" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M23 7l-7 5 7 5V7z"></path>
                  <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
                </svg>
              </div>
              <div>
                <div class="ad-title" id="ad-title">${escapeHtml(this._config.title || "Agent DVR Camera Wall")}</div>
                <div class="ad-subtitle" id="ad-subtitle">Auto-populating cameras…</div>
              </div>
            </div>
            <button type="button" id="btn-mobile-controls" class="ad-btn ad-mobile-toggle" aria-expanded="false">
              ⚙ Controls
            </button>
          </div>

          <div class="ad-controls mobile-collapsed" id="ad-controls">
            <!-- Mode Switcher -->
            <div class="ad-segmented" role="group" aria-label="Stream Mode">
              <button type="button" id="btn-mode-still" class="active" title="Periodic still snapshots (lower CPU)">
                📷 Still Images
              </button>
              <button type="button" id="btn-mode-live" class="live" title="Continuous live video (high NVR & HA CPU)">
                🔴 Live Video
              </button>
            </div>

            <!-- Interval Selector (Still Mode) -->
            <div class="ad-control-group" id="interval-group">
              <label for="select-interval">Interval</label>
              <select id="select-interval" class="ad-select" aria-label="Snapshot interval">
                ${intervalOptions}
                <option value="custom">Custom</option>
              </select>
              <input id="input-custom-interval" class="ad-input custom-interval" type="number" min="1" max="3600" value="${this._intervalSec}" title="Custom interval in seconds" style="display:none;" />
              <button type="button" id="btn-refresh-now" class="ad-btn icon-only" title="Refresh snapshots now">↻</button>
            </div>

            <!-- Grid Size 4x4 to 13x13 -->
            <div class="ad-control-group">
              <label for="select-grid">Grid</label>
              <button type="button" id="btn-grid-dec" class="ad-btn icon-only" title="Smaller grid">−</button>
              <select id="select-grid" class="ad-select" aria-label="Grid size">
                ${gridOptions.join("")}
              </select>
              <button type="button" id="btn-grid-inc" class="ad-btn icon-only" title="Larger grid">+</button>
            </div>

            <!-- Source Filter -->
            <div class="ad-control-group">
              <label for="select-source">Cameras</label>
              <select id="select-source" class="ad-select" aria-label="Camera source filter">
                <option value="all">All Cameras</option>
                <option value="agent_dvr">Agent DVR</option>
                <option value="online">Online Only</option>
              </select>
            </div>

            <!-- Search -->
            <input id="input-search" class="ad-input search" type="search" placeholder="Filter cameras…" aria-label="Filter cameras" />

            <!-- Rearrange Mode -->
            <button type="button" id="btn-rearrange" class="ad-btn" title="Drag tiles or use arrows to reorder cameras">
              ✥ Move Cameras
            </button>

            <button type="button" id="btn-reset-order" class="ad-btn" title="Reset custom camera order" style="display:none;">
              ↺ Reset Order
            </button>

            <!-- Kiosk / Fullscreen / Mobile Fit Controls -->
            <button type="button" id="btn-mobile-fit" class="ad-btn ad-mobile-toggle" title="Switch between mobile-friendly columns and full N×N matrix">
              📱 Mobile Fit
            </button>
            <button type="button" id="btn-kiosk-ui" class="ad-btn" title="Hide toolbar for edge-to-edge kiosk view (K)">
              ◰ Kiosk View
            </button>
            <button type="button" id="btn-fullscreen" class="ad-btn" title="Enter or exit browser fullscreen (F)">
              ⛶ Fullscreen
            </button>
            <button type="button" id="btn-ha-menu" class="ad-btn" title="Show or hide Home Assistant header & sidebar">
              ☰ HA Menu
            </button>
          </div>
        </div>

        <!-- Dynamic CPU Warning Banner -->
        <div id="ad-cpu-banner" class="ad-banner level-low" role="status"></div>

        <!-- Camera Wall Grid -->
        <div id="ad-grid" class="ad-grid"></div>

        <!-- Footer & Pagination -->
        <div class="ad-footer">
          <div id="ad-footer-info">Click any camera to enlarge &amp; play live video. Drag tiles to rearrange.</div>
          <div class="ad-pagination" id="ad-pagination">
            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
              <input type="checkbox" id="chk-hide-offline" ${this._hideUnavailable ? "checked" : ""} />
              Hide offline
            </label>
            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
              <input type="checkbox" id="chk-show-all" ${this._showAllRows ? "checked" : ""} />
              Scroll all
            </label>
            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
              <input type="checkbox" id="chk-empty-slots" ${this._showEmptySlots ? "checked" : ""} />
              Fill grid slots
            </label>
            <button type="button" id="btn-prev-page" class="ad-btn icon-only" title="Previous page">◀</button>
            <span id="page-indicator">1 / 1</span>
            <button type="button" id="btn-next-page" class="ad-btn icon-only" title="Next page">▶</button>
          </div>
        </div>

        <!-- Modal container -->
        <div id="ad-modal-root"></div>
      </ha-card>
    `;

    this._bindShellEvents();
  }

  _bindShellEvents() {
    const $ = (id) => this.shadowRoot.getElementById(id);

    $("btn-mode-still").addEventListener("click", () => {
      if (this._mode !== "still") {
        this._setMode("still");
      }
    });

    $("btn-mode-live").addEventListener("click", () => {
      if (this._mode !== "live") {
        this._openLiveConfirmModal();
      }
    });

    $("select-interval").addEventListener("change", (e) => {
      const val = e.target.value;
      const customInput = $("input-custom-interval");
      if (val === "custom") {
        customInput.style.display = "inline-block";
        customInput.value = String(this._intervalSec);
        customInput.focus();
      } else {
        customInput.style.display = "none";
        this._setInterval(parseInt(val, 10));
      }
    });

    $("input-custom-interval").addEventListener("change", (e) => {
      this._setInterval(parseInt(e.target.value, 10));
    });

    $("btn-refresh-now").addEventListener("click", () => {
      this._refreshAllSnapshots(true);
    });

    $("select-grid").addEventListener("change", (e) => {
      this._setGridSize(parseInt(e.target.value, 10));
    });

    $("btn-grid-dec").addEventListener("click", () => {
      this._setGridSize(this._gridSize - 1);
    });

    $("btn-grid-inc").addEventListener("click", () => {
      this._setGridSize(this._gridSize + 1);
    });

    $("select-source").addEventListener("change", (e) => {
      this._sourceFilter = e.target.value;
      this._page = 0;
      this._savePreferences();
      this._syncFromHass(true);
    });

    $("input-search").addEventListener("input", (e) => {
      this._searchQuery = e.target.value || "";
      this._page = 0;
      this._syncFromHass(true);
    });

    $("btn-rearrange").addEventListener("click", () => {
      this._rearrangeMode = !this._rearrangeMode;
      this._renderToolbarState();
      const grid = $("ad-grid");
      if (grid) grid.classList.toggle("ad-rearrange-active", this._rearrangeMode);
    });

    $("btn-reset-order").addEventListener("click", () => {
      this._customOrder = [];
      this._saveOrder();
      this._syncFromHass(true);
    });

    $("btn-kiosk-ui").addEventListener("click", () => {
      this._toggleKioskUi();
    });

    $("btn-mobile-controls").addEventListener("click", () => {
      this._mobileControlsOpen = !this._mobileControlsOpen;
      this._renderToolbarState();
    });

    $("btn-mobile-fit").addEventListener("click", () => {
      this._mobileFit = !this._mobileFit;
      this._renderToolbarState();
      this._renderGrid(true);
    });

    $("btn-fab-controls").addEventListener("click", () => {
      this._toggleKioskUi(false);
    });

    $("btn-fullscreen").addEventListener("click", () => {
      this._toggleFullscreen();
    });

    $("btn-fab-fullscreen").addEventListener("click", () => {
      this._toggleFullscreen();
    });

    $("btn-ha-menu").addEventListener("click", () => {
      this._toggleHaKioskMode();
    });

    $("btn-fab-ha-menu").addEventListener("click", () => {
      this._toggleHaKioskMode();
    });

    $("chk-hide-offline").addEventListener("change", (e) => {
      this._hideUnavailable = e.target.checked;
      this._page = 0;
      this._savePreferences();
      this._syncFromHass(true);
    });

    $("chk-show-all").addEventListener("change", (e) => {
      this._showAllRows = e.target.checked;
      this._page = 0;
      this._savePreferences();
      this._renderCpuBanner();
      this._renderGrid(true);
      this._renderFooter();
    });

    $("chk-empty-slots").addEventListener("change", (e) => {
      this._showEmptySlots = e.target.checked;
      this._savePreferences();
      this._renderGrid(true);
    });

    $("btn-prev-page").addEventListener("click", () => {
      if (this._page > 0) {
        this._page--;
        this._renderCpuBanner();
        this._renderGrid(true);
        this._renderFooter();
      }
    });

    $("btn-next-page").addEventListener("click", () => {
      const cap = this._gridSize * this._gridSize;
      const totalPages = Math.max(1, Math.ceil(this._cameraList.length / cap));
      if (this._page < totalPages - 1) {
        this._page++;
        this._renderCpuBanner();
        this._renderGrid(true);
        this._renderFooter();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // State Mutators
  // ---------------------------------------------------------------------------

  _setGridSize(n) {
    const next = clampGridSize(n);
    if (next === this._gridSize) return;
    this._gridSize = next;
    this._page = 0;
    this._savePreferences();
    this._renderToolbarState();
    this._renderCpuBanner();
    this._renderGrid(true);
    this._renderFooter();
  }

  _setInterval(sec) {
    const next = clampInterval(sec);
    this._intervalSec = next;
    this._savePreferences();
    this._renderToolbarState();
    this._renderCpuBanner();
    this._restartSnapshotTimer();
    if (this._mode === "still") {
      this._refreshAllSnapshots(true);
    }
  }

  _setMode(mode) {
    const next = mode === "live" ? "live" : "still";
    if (next === this._mode) return;
    this._teardownAllLiveStreams();
    this._mode = next;
    this._renderToolbarState();
    this._renderCpuBanner();
    this._renderGrid(true);
    if (this._mode === "still") {
      this._restartSnapshotTimer();
    } else {
      this._stopSnapshotTimer();
    }
  }

  // ---------------------------------------------------------------------------
  // Toolbar, CPU Banner, and Footer Rendering
  // ---------------------------------------------------------------------------

  _renderToolbarState() {
    const $ = (id) => this.shadowRoot.getElementById(id);
    if (!$("ad-title")) return;

    $("ad-title").textContent = this._config.title || "Agent DVR Camera Wall";
    const visibleCount = this._getVisibleCameras().length;
    const totalCount = this._cameraList.length;
    $("ad-subtitle").textContent =
      `${visibleCount} of ${totalCount} camera${totalCount === 1 ? "" : "s"} • ${this._gridSize}×${this._gridSize} grid • ` +
      (this._mode === "live" ? "Live Video" : `Still every ${this._intervalSec}s`);

    $("btn-mode-still").classList.toggle("active", this._mode === "still");
    $("btn-mode-live").classList.toggle("active", this._mode === "live");
    $("interval-group").style.display = this._mode === "still" ? "inline-flex" : "none";

    const selInt = $("select-interval");
    const customInput = $("input-custom-interval");
    if (PRESET_INTERVALS.includes(this._intervalSec)) {
      selInt.value = String(this._intervalSec);
      customInput.style.display = "none";
    } else {
      selInt.value = "custom";
      customInput.style.display = "inline-block";
      customInput.value = String(this._intervalSec);
    }

    $("select-grid").value = String(this._gridSize);
    $("btn-grid-dec").disabled = this._gridSize <= MIN_GRID;
    $("btn-grid-inc").disabled = this._gridSize >= MAX_GRID;
    $("select-source").value = this._sourceFilter;

    $("btn-rearrange").classList.toggle("active", this._rearrangeMode);
    $("btn-rearrange").textContent = this._rearrangeMode ? "✓ Done Moving" : "✥ Move Cameras";
    $("btn-reset-order").style.display = this._customOrder.length > 0 ? "inline-flex" : "none";

    $("chk-hide-offline").checked = this._hideUnavailable;
    $("chk-show-all").checked = this._showAllRows;
    $("chk-empty-slots").checked = this._showEmptySlots;

    const card = $("ad-card");
    if (card) card.classList.toggle("ad-kiosk-ui", this._kioskUi);
    const fsLabel = this._isFullscreen ? "✕ Exit Fullscreen" : "⛶ Fullscreen";
    const btnFs = $("btn-fullscreen");
    if (btnFs) {
      btnFs.textContent = fsLabel;
      btnFs.classList.toggle("active", this._isFullscreen);
    }
    const btnFabFs = $("btn-fab-fullscreen");
    if (btnFabFs) btnFabFs.textContent = fsLabel;

    const btnKiosk = $("btn-kiosk-ui");
    if (btnKiosk) btnKiosk.classList.toggle("active", this._kioskUi);

    const isHaKioskDisabled =
      typeof window !== "undefined" &&
      window.location &&
      typeof window.location.search === "string" &&
      window.location.search.includes("disable_km");
    const haMenuLabel = isHaKioskDisabled ? "◰ HA Kiosk" : "☰ HA Menu";
    const btnHaMenu = $("btn-ha-menu");
    if (btnHaMenu) btnHaMenu.textContent = haMenuLabel;
    const btnFabHaMenu = $("btn-fab-ha-menu");
    if (btnFabHaMenu) btnFabHaMenu.textContent = haMenuLabel;

    const controlsEl = $("ad-controls");
    if (controlsEl) controlsEl.classList.toggle("mobile-collapsed", !this._mobileControlsOpen);
    const btnMobCtrl = $("btn-mobile-controls");
    if (btnMobCtrl) {
      btnMobCtrl.classList.toggle("active", this._mobileControlsOpen);
      btnMobCtrl.textContent = this._mobileControlsOpen ? "✕ Hide Controls" : "⚙ Controls";
      btnMobCtrl.setAttribute("aria-expanded", String(this._mobileControlsOpen));
    }
    const btnMobFit = $("btn-mobile-fit");
    if (btnMobFit) {
      btnMobFit.classList.toggle("active", this._mobileFit);
      btnMobFit.textContent = this._mobileFit
        ? `📱 Mobile (${this._getEffectiveCols()}-col)`
        : `▦ Full ${this._gridSize}×${this._gridSize}`;
    }
  }

  _renderCpuBanner() {
    const banner = this.shadowRoot.getElementById("ad-cpu-banner");
    if (!banner) return;

    const visibleCount = this._getVisibleCameras().length;

    if (this._mode === "live") {
      banner.className = "ad-banner level-high";
      banner.innerHTML = `
        <div class="ad-banner-left">
          <span class="ad-banner-badge">CPU Warning</span>
          <span>
            <strong>Live Video active</strong> for ${visibleCount} camera${visibleCount === 1 ? "" : "s"} —
            streaming continuous live video increases CPU &amp; bandwidth load on <strong>both your NVR (Agent DVR) and Home Assistant</strong>.
          </span>
        </div>
        <button type="button" class="ad-btn" id="btn-banner-switch-still">Switch to Still Images</button>
      `;
      const btn = this.shadowRoot.getElementById("btn-banner-switch-still");
      if (btn) btn.addEventListener("click", () => this._setMode("still"));
      return;
    }

    const impact = assessStillCpuImpact(this._intervalSec, visibleCount);
    banner.className = `ad-banner level-${impact.level}`;
    banner.innerHTML = `
      <div class="ad-banner-left">
        <span class="ad-banner-badge">${escapeHtml(impact.label)}</span>
        <span>${escapeHtml(impact.message)}</span>
      </div>
      ${
        impact.level === "high"
          ? `<button type="button" class="ad-btn" id="btn-banner-slow-down">Set 15s Interval</button>`
          : ""
      }
    `;
    const slowBtn = this.shadowRoot.getElementById("btn-banner-slow-down");
    if (slowBtn) slowBtn.addEventListener("click", () => this._setInterval(15));
  }

  _renderFooter() {
    const $ = (id) => this.shadowRoot.getElementById(id);
    if (!$("page-indicator")) return;

    const cap = this._gridSize * this._gridSize;
    const totalPages = this._showAllRows ? 1 : Math.max(1, Math.ceil(this._cameraList.length / cap));
    $("page-indicator").textContent = `${this._page + 1} / ${totalPages}`;
    $("btn-prev-page").disabled = this._showAllRows || this._page <= 0;
    $("btn-next-page").disabled = this._showAllRows || this._page >= totalPages - 1;
  }

  // ---------------------------------------------------------------------------
  // Grid Rendering (Minimized DOM Churn)
  // ---------------------------------------------------------------------------

  _getEffectiveCols() {
    if (this._isMobileViewport && this._mobileFit) {
      const w = typeof window !== "undefined" ? Number(window.innerWidth) || 0 : 0;
      const h = typeof window !== "undefined" ? Number(window.innerHeight) || 0 : 0;
      const isLandscape = w > h && w >= 520;
      return isLandscape ? Math.min(3, this._gridSize) : Math.min(2, this._gridSize);
    }
    return this._gridSize;
  }

  _renderGrid(forceRebuild) {
    const grid = this.shadowRoot.getElementById("ad-grid");
    if (!grid) return;

    const visible = this._getVisibleCameras();
    const effectiveCols = this._getEffectiveCols();
    const signature = [
      effectiveCols,
      this._gridSize,
      this._mode,
      this._showAllRows ? 1 : 0,
      this._showEmptySlots ? 1 : 0,
      this._page,
      visible.map((c) => c.entity_id).join(","),
    ].join("|");

    grid.style.setProperty("--ad-cols", String(effectiveCols));
    grid.classList.toggle("dense", effectiveCols >= 8);
    grid.classList.toggle("ad-rearrange-active", this._rearrangeMode);

    if (!forceRebuild && signature === this._lastGridSignature) {
      // Only update lightweight status dots/names in place
      this._patchTileStates(visible);
      return;
    }

    // Tear down any existing live streams before rebuilding DOM
    this._teardownAllLiveStreams();
    this._lastGridSignature = signature;
    grid.innerHTML = "";

    if (visible.length === 0) {
      grid.style.setProperty("--ad-cols", "1");
      grid.innerHTML = `
        <div class="ad-empty-state">
          No cameras match the current filter. Try switching <strong>Cameras</strong> to <em>All Cameras</em>
          or unchecking <em>Hide offline</em>.
        </div>
      `;
      return;
    }

    const fragment = document.createDocumentFragment();
    visible.forEach((cam, idx) => {
      fragment.appendChild(this._createCameraTile(cam, idx, visible.length));
    });

    if (this._showEmptySlots && !this._showAllRows) {
      const capacity = this._gridSize * this._gridSize;
      for (let i = visible.length; i < capacity; i++) {
        const slot = document.createElement("div");
        slot.className = "ad-empty-slot";
        slot.textContent = `#${i + 1}`;
        fragment.appendChild(slot);
      }
    }

    grid.appendChild(fragment);

    if (this._mode === "still") {
      this._refreshAllSnapshots(true);
    }
  }

  _patchTileStates(visible) {
    const grid = this.shadowRoot.getElementById("ad-grid");
    if (!grid) return;
    for (const cam of visible) {
      const tile = grid.querySelector(`.ad-tile[data-entity="${cssEscape(cam.entity_id)}"]`);
      if (!tile) continue;
      tile.classList.toggle("unavailable", cam.isUnavailable);
      const nameEl = tile.querySelector(".ad-cam-name");
      if (nameEl && nameEl.textContent !== cam.name) nameEl.textContent = cam.name;
      const dotEl = tile.querySelector(".ad-dot");
      if (dotEl) {
        dotEl.className = `ad-dot ${this._dotClass(cam)}`;
      }
    }
  }

  _dotClass(cam) {
    if (cam.isUnavailable) return "unavailable";
    if (this._mode === "live") return "live";
    if (cam.state === "recording") return "recording";
    return "";
  }

  _createCameraTile(cam, idx, totalVisible) {
    const tile = document.createElement("div");
    tile.className = `ad-tile${cam.isUnavailable ? " unavailable" : ""}`;
    tile.dataset.entity = cam.entity_id;
    tile.draggable = true;
    tile.setAttribute("role", "button");
    tile.setAttribute("tabindex", "0");
    tile.setAttribute("aria-label", `${cam.name} (${cam.state}) — click to enlarge live video`);

    const hasPtz = Boolean(findPtzButtons(this._hass, cam.entity_id));
    const badgeLabel = this._mode === "live"
      ? "LIVE"
      : cam.isUnavailable
        ? "OFFLINE"
        : cam.state === "recording"
          ? "REC"
          : "STILL";

    tile.innerHTML = `
      <div class="ad-media"></div>
      <div class="ad-tile-top">
        <span class="ad-pill">
          <span class="ad-dot ${this._dotClass(cam)}"></span>
          <span>${badgeLabel}${hasPtz ? " • PTZ" : ""}</span>
        </span>
        <div class="ad-tile-actions">
          <button type="button" class="ad-tile-btn btn-move-left" title="Move camera left" ${idx === 0 ? "disabled" : ""}>←</button>
          <button type="button" class="ad-tile-btn btn-move-right" title="Move camera right" ${idx >= totalVisible - 1 ? "disabled" : ""}>→</button>
          <span class="ad-tile-btn ad-drag-handle" title="Drag to move camera">⋮⋮</span>
        </div>
      </div>
      <div class="ad-tile-bottom">
        <span class="ad-cam-name" title="${escapeHtml(cam.name)} (${escapeHtml(cam.entity_id)})">${escapeHtml(cam.name)}</span>
      </div>
    `;

    const media = tile.querySelector(".ad-media");
    if (this._mode === "live" && !cam.isUnavailable && !this._tabHidden) {
      this._mountLiveStream(media, cam.entity_id, false);
    } else {
      const img = document.createElement("img");
      img.alt = cam.name;
      img.decoding = "async";
      img.loading = "lazy";
      if (cam.isUnavailable) {
        media.innerHTML = `<div class="ad-placeholder"><span>Camera Offline</span><span>${escapeHtml(cam.name)}</span></div>`;
      } else {
        media.appendChild(img);
      }
    }

    // Move left / right buttons (touch-friendly reordering)
    const leftBtn = tile.querySelector(".btn-move-left");
    const rightBtn = tile.querySelector(".btn-move-right");
    leftBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this._nudgeCamera(cam.entity_id, -1);
    });
    rightBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this._nudgeCamera(cam.entity_id, 1);
    });

    // Click to enlarge & play live video (unless in rearrange mode)
    tile.addEventListener("click", (e) => {
      if (e.target.closest(".ad-tile-actions")) return;
      this._openEnlargedModal(cam.entity_id);
    });
    tile.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this._openEnlargedModal(cam.entity_id);
      }
    });

    // Drag-and-drop camera reordering
    tile.addEventListener("dragstart", (e) => {
      this._dragSourceId = cam.entity_id;
      tile.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", cam.entity_id);
      }
    });
    tile.addEventListener("dragend", () => {
      tile.classList.remove("dragging");
      this._dragSourceId = null;
      this.shadowRoot.querySelectorAll(".ad-tile.drag-over").forEach((el) => el.classList.remove("drag-over"));
    });
    tile.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (this._dragSourceId && this._dragSourceId !== cam.entity_id) {
        tile.classList.add("drag-over");
      }
    });
    tile.addEventListener("dragleave", () => {
      tile.classList.remove("drag-over");
    });
    tile.addEventListener("drop", (e) => {
      e.preventDefault();
      tile.classList.remove("drag-over");
      const sourceId = this._dragSourceId || (e.dataTransfer && e.dataTransfer.getData("text/plain"));
      if (sourceId && sourceId !== cam.entity_id) {
        this._reorderCameras(sourceId, cam.entity_id);
      }
    });

    return tile;
  }

  // ---------------------------------------------------------------------------
  // Drag & Drop / Reorder Logic
  // ---------------------------------------------------------------------------

  _ensureOrderInitialized() {
    const currentIds = this._cameraList.map((c) => c.entity_id);
    const merged = [...this._customOrder.filter((id) => currentIds.includes(id))];
    for (const id of currentIds) {
      if (!merged.includes(id)) merged.push(id);
    }
    this._customOrder = merged;
  }

  _reorderCameras(sourceId, targetId) {
    this._ensureOrderInitialized();
    const fromIdx = this._customOrder.indexOf(sourceId);
    const toIdx = this._customOrder.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

    this._customOrder.splice(fromIdx, 1);
    this._customOrder.splice(toIdx, 0, sourceId);
    this._saveOrder();
    this._syncFromHass(true);
  }

  _nudgeCamera(entityId, delta) {
    this._ensureOrderInitialized();
    const idx = this._customOrder.indexOf(entityId);
    const nextIdx = idx + delta;
    if (idx === -1 || nextIdx < 0 || nextIdx >= this._customOrder.length) return;

    const [moved] = this._customOrder.splice(idx, 1);
    this._customOrder.splice(nextIdx, 0, moved);
    this._saveOrder();
    this._syncFromHass(true);
  }

  // ---------------------------------------------------------------------------
  // Still Image Snapshot Scheduler (Staggered Queue — Anti-Freeze)
  // ---------------------------------------------------------------------------

  _stopSnapshotTimer() {
    if (this._snapshotTimer) {
      clearInterval(this._snapshotTimer);
      this._snapshotTimer = null;
    }
    this._snapshotQueue = [];
  }

  _restartSnapshotTimer() {
    this._stopSnapshotTimer();
    if (this._mode !== "still") return;

    this._snapshotTimer = setInterval(() => {
      if (this._tabHidden || this._enlargedEntityId) return;
      this._refreshAllSnapshots(false);
    }, this._intervalSec * 1000);
  }

  _buildSnapshotUrl(entityId) {
    const st = this._hass && this._hass.states && this._hass.states[entityId];
    if (!st) return "";
    const pic = st.attributes && st.attributes.entity_picture;
    const sep = pic && pic.includes("?") ? "&" : "?";
    if (pic) return `${pic}${sep}_ts=${Date.now()}`;
    const token = st.attributes && st.attributes.access_token;
    return `/api/camera_proxy/${encodeURIComponent(entityId)}?token=${encodeURIComponent(token || "")}&_ts=${Date.now()}`;
  }

  _refreshAllSnapshots(force) {
    if (this._mode !== "still" || this._tabHidden) return;
    const visible = this._getVisibleCameras();
    for (const cam of visible) {
      if (cam.isUnavailable) continue;
      if (!force && this._inFlightSnapshots.has(cam.entity_id)) continue;
      if (!this._snapshotQueue.includes(cam.entity_id)) {
        this._snapshotQueue.push(cam.entity_id);
      }
    }
    this._drainSnapshotQueue();
  }

  _drainSnapshotQueue() {
    while (this._activeSnapshots < MAX_CONCURRENT_SNAPSHOTS && this._snapshotQueue.length > 0) {
      const entityId = this._snapshotQueue.shift();
      this._loadSingleSnapshot(entityId);
    }
  }

  _loadSingleSnapshot(entityId) {
    const url = this._buildSnapshotUrl(entityId);
    if (!url) return;

    this._activeSnapshots++;
    this._inFlightSnapshots.add(entityId);

    const finalize = () => {
      this._activeSnapshots = Math.max(0, this._activeSnapshots - 1);
      this._inFlightSnapshots.delete(entityId);
      this._drainSnapshotQueue();
    };

    // Preload off-DOM to avoid blank-frame flicker
    if (typeof Image !== "undefined") {
      const loader = new Image();
      loader.onload = () => {
        const tile = this.shadowRoot.querySelector(`.ad-tile[data-entity="${cssEscape(entityId)}"]`);
        const img = tile && tile.querySelector(".ad-media img");
        if (img) img.src = url;
        finalize();
      };
      loader.onerror = () => {
        finalize();
      };
      loader.src = url;
    } else {
      const tile = this.shadowRoot.querySelector(`.ad-tile[data-entity="${cssEscape(entityId)}"]`);
      const img = tile && tile.querySelector(".ad-media img");
      if (img) img.src = url;
      finalize();
    }
  }

  // ---------------------------------------------------------------------------
  // Live Video Mounting & Teardown (<ha-camera-stream> + MJPEG fallback)
  // ---------------------------------------------------------------------------

  _mountLiveStream(container, entityId, controls) {
    if (!container || !this._hass || !this._hass.states) return;
    const stateObj = this._hass.states[entityId];
    if (!stateObj) return;

    container.innerHTML = "";

    const hasNativeStreamEl =
      typeof customElements !== "undefined" && Boolean(customElements.get("ha-camera-stream"));

    if (hasNativeStreamEl) {
      const streamEl = document.createElement("ha-camera-stream");
      streamEl.hass = this._hass;
      streamEl.stateObj = stateObj;
      streamEl.controls = Boolean(controls);
      streamEl.muted = !controls;
      streamEl.allowExoPlayer = true;
      container.appendChild(streamEl);
      return;
    }

    // Fallback: MJPEG stream endpoint (works natively for Agent DVR and non-WebRTC environments)
    const token = stateObj.attributes && stateObj.attributes.access_token;
    const img = document.createElement("img");
    img.alt = (stateObj.attributes && stateObj.attributes.friendly_name) || entityId;
    img.src = `/api/camera_proxy_stream/${encodeURIComponent(entityId)}?token=${encodeURIComponent(token || "")}`;
    container.appendChild(img);
  }

  _teardownContainerStreams(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll("ha-camera-stream").forEach((el) => {
      try {
        el.stateObj = undefined;
        el.remove();
      } catch (_) {}
    });
    rootEl.querySelectorAll("img").forEach((img) => {
      if (img.src && img.src.includes("camera_proxy_stream")) {
        img.src = "";
      }
    });
  }

  _teardownAllLiveStreams() {
    const grid = this.shadowRoot.getElementById("ad-grid");
    this._teardownContainerStreams(grid);
  }

  // ---------------------------------------------------------------------------
  // Live Mode CPU Warning Confirmation Dialog
  // ---------------------------------------------------------------------------

  _openLiveConfirmModal() {
    this._confirmLiveOpen = true;
    const modalRoot = this.shadowRoot.getElementById("ad-modal-root");
    if (!modalRoot) return;

    const visibleCount = this._getVisibleCameras().length;
    modalRoot.innerHTML = `
      <div class="ad-modal-backdrop" id="confirm-backdrop">
        <div class="ad-modal confirm" role="dialog" aria-modal="true" aria-labelledby="confirm-live-title">
          <div class="ad-modal-header">
            <div class="ad-modal-title" id="confirm-live-title">⚠️ Enable Live Video Mode?</div>
            <button type="button" class="ad-btn icon-only" id="btn-confirm-close" aria-label="Close">✕</button>
          </div>
          <div class="ad-modal-confirm-body">
            <div class="ad-modal-confirm-warn">
              <strong>High CPU &amp; Bandwidth Warning:</strong> Live Video streams continuous video for all
              <strong>${visibleCount}</strong> visible camera${visibleCount === 1 ? "" : "s"} simultaneously.
              This takes up significant CPU on <strong>both your NVR (Agent DVR) and Home Assistant</strong>,
              and may increase browser memory usage.
            </div>
            <div>
              Tip: You can stay in <strong>Still Images</strong> mode for the wall and click any individual
              camera tile to open a single enlarged <strong>Live Video</strong> stream with minimal CPU impact.
            </div>
          </div>
          <div class="ad-modal-footer">
            <button type="button" class="ad-btn" id="btn-confirm-cancel">Keep Still Images</button>
            <button type="button" class="ad-btn danger-active" id="btn-confirm-enable">Enable Live Video</button>
          </div>
        </div>
      </div>
    `;

    const close = () => {
      this._confirmLiveOpen = false;
      modalRoot.innerHTML = "";
    };

    this.shadowRoot.getElementById("btn-confirm-close").addEventListener("click", close);
    this.shadowRoot.getElementById("btn-confirm-cancel").addEventListener("click", close);
    this.shadowRoot.getElementById("confirm-backdrop").addEventListener("click", (e) => {
      if (e.target.id === "confirm-backdrop") close();
    });
    this.shadowRoot.getElementById("btn-confirm-enable").addEventListener("click", () => {
      close();
      this._setMode("live");
    });
  }

  // ---------------------------------------------------------------------------
  // Enlarged Live Video Lightbox Modal (+ PTZ Controls)
  // ---------------------------------------------------------------------------

  _openEnlargedModal(entityId) {
    if (!this._hass || !this._hass.states || !this._hass.states[entityId]) return;

    this._closeEnlargedModal(false);
    this._enlargedEntityId = entityId;

    const st = this._hass.states[entityId];
    const name = (st.attributes && st.attributes.friendly_name) || entityId;
    const ptz = findPtzButtons(this._hass, entityId);
    const idx = this._cameraList.findIndex((c) => c.entity_id === entityId);
    const modalRoot = this.shadowRoot.getElementById("ad-modal-root");
    if (!modalRoot) return;

    modalRoot.innerHTML = `
      <div class="ad-modal-backdrop" id="enlarged-backdrop">
        <div class="ad-modal" role="dialog" aria-modal="true" aria-labelledby="enlarged-title">
          <div class="ad-modal-header">
            <div class="ad-modal-title-wrap">
              <span class="ad-pill"><span class="ad-dot live"></span>LIVE</span>
              <div>
                <div class="ad-modal-title" id="enlarged-title">${escapeHtml(name)}</div>
                <div class="ad-modal-entity">${escapeHtml(entityId)} • ${escapeHtml(st.state)}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="ad-btn" id="btn-modal-prev" ${idx <= 0 ? "disabled" : ""}>◀ Prev</button>
              <button type="button" class="ad-btn" id="btn-modal-next" ${idx < 0 || idx >= this._cameraList.length - 1 ? "disabled" : ""}>Next ▶</button>
              <button type="button" class="ad-btn" id="btn-modal-moreinfo">Details</button>
              <button type="button" class="ad-btn icon-only" id="btn-modal-close" aria-label="Close">✕</button>
            </div>
          </div>

          <div class="ad-modal-body" id="enlarged-stream-host"></div>

          <div class="ad-modal-footer">
            <div style="font-size:12px;color:var(--ad-muted);">
              Playing live stream • Background grid refresh paused while enlarged
            </div>
            ${
              ptz
                ? `<div class="ad-ptz-pad" role="group" aria-label="Camera PTZ controls">
                     <span class="ad-ptz-label">PTZ</span>
                     ${ptz.left ? `<button type="button" class="ad-btn icon-only" data-ptz="${escapeHtml(ptz.left)}" title="Pan Left">◀</button>` : ""}
                     ${ptz.up ? `<button type="button" class="ad-btn icon-only" data-ptz="${escapeHtml(ptz.up)}" title="Tilt Up">▲</button>` : ""}
                     ${ptz.down ? `<button type="button" class="ad-btn icon-only" data-ptz="${escapeHtml(ptz.down)}" title="Tilt Down">▼</button>` : ""}
                     ${ptz.right ? `<button type="button" class="ad-btn icon-only" data-ptz="${escapeHtml(ptz.right)}" title="Pan Right">▶</button>` : ""}
                   </div>`
                : ""
            }
          </div>
        </div>
      </div>
    `;

    const host = this.shadowRoot.getElementById("enlarged-stream-host");
    this._mountLiveStream(host, entityId, true);

    this.shadowRoot.getElementById("btn-modal-close").addEventListener("click", () => this._closeEnlargedModal(true));
    this.shadowRoot.getElementById("enlarged-backdrop").addEventListener("click", (e) => {
      if (e.target.id === "enlarged-backdrop") this._closeEnlargedModal(true);
    });
    this.shadowRoot.getElementById("btn-modal-prev").addEventListener("click", () => {
      if (idx > 0) this._openEnlargedModal(this._cameraList[idx - 1].entity_id);
    });
    this.shadowRoot.getElementById("btn-modal-next").addEventListener("click", () => {
      if (idx >= 0 && idx < this._cameraList.length - 1) {
        this._openEnlargedModal(this._cameraList[idx + 1].entity_id);
      }
    });
    this.shadowRoot.getElementById("btn-modal-moreinfo").addEventListener("click", () => {
      this._closeEnlargedModal(true);
      this.dispatchEvent(
        new CustomEvent("hass-more-info", {
          detail: { entityId },
          bubbles: true,
          composed: true,
        })
      );
    });

    // Bind PTZ buttons
    modalRoot.querySelectorAll("[data-ptz]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ptzEntity = btn.getAttribute("data-ptz");
        if (ptzEntity && this._hass && this._hass.callService) {
          this._hass.callService("button", "press", { entity_id: ptzEntity });
        }
      });
    });

    // Mobile swipe left/right on enlarged stream to navigate Prev/Next camera
    let touchStartX = null;
    let touchStartY = null;
    host.addEventListener("touchstart", (e) => {
      if (e.touches && e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }
    }, { passive: true });
    host.addEventListener("touchend", (e) => {
      if (touchStartX === null || !e.changedTouches || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0 && idx >= 0 && idx < this._cameraList.length - 1) {
          this._openEnlargedModal(this._cameraList[idx + 1].entity_id);
        } else if (dx > 0 && idx > 0) {
          this._openEnlargedModal(this._cameraList[idx - 1].entity_id);
        }
      }
    }, { passive: true });
  }

  _closeEnlargedModal(resumeRefresh) {
    const modalRoot = this.shadowRoot && this.shadowRoot.getElementById("ad-modal-root");
    if (modalRoot) {
      this._teardownContainerStreams(modalRoot);
      modalRoot.innerHTML = "";
    }
    this._enlargedEntityId = null;
    this._confirmLiveOpen = false;
    if (resumeRefresh && this._mode === "still") {
      this._refreshAllSnapshots(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Fullscreen & Kiosk Mode Helpers
  // ---------------------------------------------------------------------------

  _toggleKioskUi(force) {
    this._kioskUi = typeof force === "boolean" ? force : !this._kioskUi;
    this._renderToolbarState();
  }

  _toggleFullscreen() {
    if (typeof document === "undefined") return;
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      if (exitFn) {
        Promise.resolve(exitFn.call(document)).catch(() => {});
      }
      this.classList.remove("ad-css-fullscreen");
      this._isFullscreen = false;
      this._renderToolbarState();
      return;
    }
    if (this.classList.contains("ad-css-fullscreen")) {
      this.classList.remove("ad-css-fullscreen");
      this._isFullscreen = false;
      this._renderToolbarState();
      return;
    }
    const reqFn = this.requestFullscreen || this.webkitRequestFullscreen;
    if (reqFn) {
      try {
        const maybePromise = reqFn.call(this);
        if (maybePromise && typeof maybePromise.catch === "function") {
          maybePromise.catch(() => {
            // Fallback for iOS Safari / HA Mobile App where Fullscreen API rejects
            this.classList.add("ad-css-fullscreen");
            this._isFullscreen = true;
            this._renderToolbarState();
          });
        }
        this._isFullscreen = true;
        this._renderToolbarState();
        return;
      } catch (_) {
        // Fall through to CSS fullscreen
      }
    }
    // CSS fullscreen fallback for iOS Safari & HA Companion App
    this.classList.add("ad-css-fullscreen");
    this._isFullscreen = true;
    this._renderToolbarState();
  }

  _handleFullscreenChange() {
    if (typeof document === "undefined") return;
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    this._isFullscreen = Boolean(fsEl) || this.classList.contains("ad-css-fullscreen");
    this._renderToolbarState();
  }

  _handleResize() {
    if (typeof window === "undefined") return;
    const isMob = Number(window.innerWidth) > 0 && window.innerWidth <= 720;
    const prevCols = this._getEffectiveCols();
    this._isMobileViewport = isMob;
    const nextCols = this._getEffectiveCols();
    if (prevCols !== nextCols) {
      this._renderToolbarState();
      this._renderGrid(true);
    }
  }

  _toggleHaKioskMode() {
    if (typeof window === "undefined" || !window.location) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("disable_km")) {
        url.searchParams.delete("disable_km");
      } else {
        url.searchParams.set("disable_km", "");
      }
      window.location.assign(url.toString());
    } catch (_) {
      // Ignore invalid URL environments (e.g. tests)
    }
  }

  // ---------------------------------------------------------------------------
  // Tab Visibility & Keyboard Handlers (Anti-Tab-Freeze)
  // ---------------------------------------------------------------------------

  _handleVisibilityChange() {
    this._tabHidden = Boolean(typeof document !== "undefined" && document.hidden);
    if (this._tabHidden) {
      if (this._mode === "live") {
        this._teardownAllLiveStreams();
      }
    } else {
      if (this._mode === "live") {
        this._renderGrid(true);
      } else {
        this._refreshAllSnapshots(true);
      }
    }
  }

  _handleKeyDown(e) {
    const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : "";
    const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if (this._enlargedEntityId || this._confirmLiveOpen) {
      if (e.key === "Escape") {
        this._closeEnlargedModal(true);
      } else if (this._enlargedEntityId && e.key === "ArrowLeft") {
        const idx = this._cameraList.findIndex((c) => c.entity_id === this._enlargedEntityId);
        if (idx > 0) this._openEnlargedModal(this._cameraList[idx - 1].entity_id);
      } else if (this._enlargedEntityId && e.key === "ArrowRight") {
        const idx = this._cameraList.findIndex((c) => c.entity_id === this._enlargedEntityId);
        if (idx >= 0 && idx < this._cameraList.length - 1) {
          this._openEnlargedModal(this._cameraList[idx + 1].entity_id);
        }
      }
      return;
    }

    if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      this._toggleFullscreen();
    } else if (e.key === "k" || e.key === "K") {
      e.preventDefault();
      this._toggleKioskUi();
    }
  }
}

if (typeof customElements !== "undefined" && !customElements.get("agent-dvr-wall-card")) {
  customElements.define("agent-dvr-wall-card", AgentDvrWallCard);
}

if (typeof window !== "undefined") {
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === "agent-dvr-wall-card")) {
    window.customCards.push({
      type: "agent-dvr-wall-card",
      name: "Agent DVR Camera Wall",
      description:
        "Auto-populated 4×4 to 13×13 camera wall with drag-and-drop ordering, still/live CPU warnings, and click-to-enlarge live video.",
      preview: true,
    });
  }
}

export { AgentDvrWallCard, CARD_VERSION, MIN_GRID, MAX_GRID };
