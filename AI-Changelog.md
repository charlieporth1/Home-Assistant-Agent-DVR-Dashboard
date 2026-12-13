# AI Changelog

Changes made to this project with AI assistance (Antigravity).

## 1.0.0 (2026-12-12): Initial Agent DVR Camera Wall Dashboard & deployment to `max-ubuntu-server`

**Request:** Create a custom Home Assistant dashboard in this directory with `README.md` and `AI-Changelog.md`, deploy to `max-ubuntu-server` via Tailscale to test, featuring an auto-populated 4×4 to 13×13 camera display, ability to move cameras around, selectable Live Video and interval-based Still Images modes with CPU warnings for both the NVR and Home Assistant, and click-to-enlarge live video playback.

- **Server & camera discovery (`max-ubuntu-server`):**
  - Inspected the running `home-assistant` Docker container (`/mnt/HDD/var/lib/docker/volumes/ha-config/_data`), config entries, and entity registry.
  - Discovered 26 enabled `agent_dvr` camera entities (`DESKTOP-RU7RENF`), plus additional cameras across `generic`/`go2rtc` (9), `onvif` (5), `tplink` (4, with pan/tilt `button.*` PTZ entities), `glkvm` (2), `mjpeg` (1), `nanokvm` (1), `nest` (1), `octoprint` (1), and `roomba_v4` (1).
  - Noted that `agent_dvr` cameras expose `supported_features = 1` (MJPEG/snapshot proxy) while ONVIF/Tapo/generic cameras expose `supported_features = 2` or `3` (`STREAM`), so live playback uses `<ha-camera-stream>` with an automatic `/api/camera_proxy_stream/` MJPEG fallback.
- **Custom Web Component card (`www/agent-dvr-dashboard-card.js`):**
  - Built `custom:agent-dvr-wall-card` (zero external dependencies, Shadow DOM).
  - Implemented configurable **4×4 to 13×13** grid sizing (`select` + `−`/`+` steppers), pagination (`◀`/`▶`), **Scroll all**, and **Fill grid slots** options.
  - Implemented automatic `camera.*` discovery with source filtering (`Agent DVR`, `All Cameras`, `Online Only`), text search, `exclude_patterns` (e.g., `roomba_map`), and `Hide offline` toggle.
  - Implemented **drag-and-drop camera reordering** plus touch-friendly `←`/`→` move buttons persisted in `localStorage` (with **Reset Order**), and automatic **PTZ D-pad** discovery for cameras with pan/tilt button entities.
  - Implemented **Still Images** mode (1s–3600s presets + custom interval input) with a dynamic **interval-based NVR & Home Assistant CPU impact banner** (`Low`, `Moderate`, `High`) and **Live Video** mode with a **CPU warning confirmation dialog** and persistent top warning banner.
  - Implemented **click-to-enlarge live video modal** with `<ha-camera-stream>` / MJPEG fallback, Prev/Next/Esc keyboard shortcuts, native `hass-more-info` Details button, and automatic background refresh pausing.
  - Built **anti-tab-freeze protections**: camera-only entity-diff memoization (`_computeCameraFingerprint`), staggered snapshot queue (max 4 concurrent off-DOM preloads), automatic pause/teardown on `document.hidden` (`visibilitychange`), and explicit stream cleanup on mode switch, modal close, and `disconnectedCallback`.
- **Lovelace YAML dashboard (`dashboards/agent_dvr_dashboard.yaml`):**
  - Created two full-width (`panel: true`) views: **Agent DVR Wall** (default 4×4, Agent DVR cameras, 10s still interval) and **All Cameras** (default 5×5, all cameras, 15s still interval).
- **Deployment & verification (`scripts/deploy.sh`, `tests/test_card.mjs`):**
  - Added idempotent SSH deployment script with Tailscale-safe SSH options (`ControlPath=none`, `KexAlgorithms=curve25519-sha256`), config backups, Lovelace resource registration, `configuration.yaml` dashboard registration, HA `check_config`, container restart, and HTTP 200 verification.
  - Added 9-case Node.js unit test suite (`tests/test_card.mjs`) covering registration, auto-population, 4×4–13×13 clamping, drag-and-drop persistence, still/live CPU warnings, enlarged modal + PTZ calls, and anti-freeze memoization.
  - Deployed to `max-ubuntu-server` and verified Home Assistant config validation and live HTTP 200 serving of the card bundle.
- **Documentation (`README.md`, `AI-Changelog.md`):**
  - Documented features, architecture, card YAML configuration, deployment, testing, and rollback.
