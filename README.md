# Agent DVR Camera Wall Dashboard for Home Assistant

A custom, zero-dependency Home Assistant Lovelace dashboard and Web Component card (`custom:agent-dvr-wall-card`) built for displaying large multi-camera walls (**4×4 through 13×13**) with auto-populated cameras, drag-and-drop camera reordering, interval-based still snapshots, live video streaming, NVR + Home Assistant CPU warnings, and click-to-enlarge live playback.

## Features

- **Configurable 4×4 to 13×13 Video Wall Grid**
  - Choose any `N×N` matrix from **4×4 (16 tiles)** up to **13×13 (169 tiles)** via the dropdown or `−` / `+` steppers.
  - Supports both page-by-page matrix viewing (`◀ Prev` / `Next ▶`) and continuous **Scroll all** mode, plus an optional **Fill grid slots** mode.
- **Automatic Camera Discovery & Filtering**
  - Automatically discovers all `camera.*` entities from Home Assistant (`hass.states`), including Agent DVR (`agent_dvr` / `desktop_ru7renf`), ONVIF, Tapo/TP-Link, Nest, generic/go2rtc, and MJPEG cameras.
  - Filter by source (**Agent DVR**, **All Cameras**, **Online Only**), live text search, and a **Hide offline** toggle (enabled by default so stale/unavailable duplicates stay out of the way).
- **Move Cameras Around (Grid Reordering + PTZ Controls)**
  - **Drag and drop** any camera tile onto another tile to rearrange the wall layout, or click **✥ Move Cameras** for touch-friendly `←` / `→` tile controls.
  - Custom camera order persists automatically in `localStorage` (with a **↺ Reset Order** button).
  - Automatically detects associated PTZ button entities (e.g., TP-Link/Tapo `button.<camera>_pan_left`, `pan_right`, `tilt_up`, `tilt_down`) and exposes an interactive **PTZ D-pad** inside the enlarged live view.
- **Still Images (Selectable Interval) & Live Video Modes with CPU Warnings**
  - **Still Images (default):** Select from presets (`1s`, `2s`, `5s`, `10s`, `15s`, `30s`, `60s`, `120s`, `300s`) or enter any custom interval (`1–3600s`). Displays a dynamic, color-coded **CPU impact banner** calculated from `visible_cameras / interval` that warns about NVR and Home Assistant CPU load at aggressive intervals (`≤ 5s` or `≥ 2 req/s`).
  - **Live Video:** Requires explicit confirmation via a **CPU & Bandwidth Warning dialog** explaining that streaming live video for all visible cameras simultaneously increases CPU usage on **both your NVR (Agent DVR) and Home Assistant**. Displays a persistent warning banner with a 1-click **Switch to Still Images** button while active, and never auto-restores Live mode across page reloads.
- **Click-to-Enlarge Live Video Modal**
  - Clicking any camera tile (whether in Still Images or Live Video mode) opens a full-screen lightbox that immediately streams **live video** via Home Assistant's `<ha-camera-stream>` (with automatic MJPEG `/api/camera_proxy_stream/` fallback).
  - Includes keyboard navigation (`←`, `→`, `Esc`), **Details** (`hass-more-info`), and **PTZ controls** when available.
  - Background grid snapshot refreshes pause automatically while a camera is enlarged.
- **Kiosk Mode & Fullscreen**
  - The YAML dashboard enables Home Assistant `kiosk_mode` (`kiosk: true`) so the HA top header and sidebar hide automatically on load (requires the `kiosk-mode` Lovelace resource, already installed on `max-ubuntu-server`).
  - Click **⛶ Fullscreen** (or press `F`) to enter native browser fullscreen, **◰ Kiosk View** (or press `K`) to hide the card toolbar/footer into a hover-reveal corner pill, and **☰ HA Menu** to toggle `?disable_km` whenever you want the Home Assistant sidebar/header back.
- **Anti-Tab-Freeze Architecture**
  - Strict camera-only entity-diff memoization ignores unrelated Home Assistant state updates so the grid never rebuilds on background `hass` ticks.
  - Staggered off-DOM snapshot preloading (max 4 concurrent requests) prevents HTTP connection-pool exhaustion and tile flicker.
  - Automatically pauses refreshes and tears down live streams when the browser tab is hidden (`visibilitychange`), on modal close, and on `disconnectedCallback`.

## Project Structure

```text
Agent-DVR-Dashboard/
├── www/
│   └── agent-dvr-dashboard-card.js   # Zero-dependency Shadow DOM custom Lovelace card
├── dashboards/
│   └── agent_dvr_dashboard.yaml      # Two-view panel dashboard (Agent DVR Wall & All Cameras)
├── scripts/
│   └── deploy.sh                     # Idempotent SSH deploy script for max-ubuntu-server
├── tests/
│   └── test_card.mjs                 # Node.js unit test suite (zero dependencies)
├── README.md
└── AI-Changelog.md
```

## Dashboard Views

The included YAML dashboard ([`dashboards/agent_dvr_dashboard.yaml`](dashboards/agent_dvr_dashboard.yaml)) registers as **Agent DVR** (`mdi:cctv`) in the Home Assistant sidebar with two full-width (`panel: true`) views:

1. **Agent DVR Wall** (`/agent-dvr-dashboard/wall`) — Defaults to `agent_dvr` cameras in a `4×4` grid with `10s` still snapshots.
2. **All Cameras** (`/agent-dvr-dashboard/all-cameras`) — Defaults to all online cameras in Home Assistant in a `5×5` grid with `15s` still snapshots.

## Card Configuration (`custom:agent-dvr-wall-card`)

```yaml
type: custom:agent-dvr-wall-card
title: Agent DVR Camera Wall
default_grid: 4               # 4 to 13 (renders N×N grid)
default_mode: still           # "still" (recommended) or "live"
default_interval: 10          # Still snapshot interval in seconds (1–3600)
source_filter: agent_dvr      # "agent_dvr" | "all" | "online"
agent_dvr_pattern: desktop_ru7renf|agent_dvr
exclude_patterns:
  - roomba_map
hide_unavailable: true        # Hide offline/unavailable camera entities
storage_key: agent_dvr_wall_main_v1
```

## Deployment (`max-ubuntu-server`)

Deploy directly via Tailscale SSH (`100.123.122.46`):

```bash
./scripts/deploy.sh
```

Or override the host (e.g., direct LAN IP if Tailscale MTU is constrained):

```bash
HA_HOST=charlieporth1@192.168.8.250 ./scripts/deploy.sh
```

The deploy script is idempotent and will:
1. Copy `www/agent-dvr-dashboard-card.js` to `/config/www/agent-dvr-dashboard/` and `dashboards/agent_dvr_dashboard.yaml` to `/config/`.
2. Back up and update `.storage/lovelace_resources` and `configuration.yaml`.
3. Run `homeassistant --script check_config`.
4. Restart the `home-assistant` Docker container and verify HTTP `200` on `/local/agent-dvr-dashboard/agent-dvr-dashboard-card.js`.

After deployment, open:
- `http://100.123.122.46:8123/agent-dvr-dashboard/wall`

## Testing

Run the unit test suite locally with Node.js (v18+):

```bash
node tests/test_card.mjs
```

## Rollback

The deploy script creates timestamped backups (`configuration.yaml.bak-<timestamp>` and `.storage/lovelace_resources.bak-<timestamp>`) inside the Home Assistant config directory before making changes. To roll back, restore those backups, remove `www/agent-dvr-dashboard/` and `agent_dvr_dashboard.yaml`, and restart the `home-assistant` container.
