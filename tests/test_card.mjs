/**
 * Unit tests for Agent DVR Camera Wall Card (www/agent-dvr-dashboard-card.js)
 * Zero external dependencies — runs directly with Node.js >= 18.
 */

import assert from "node:assert/strict";

// ---------------------------------------------------------------------------
// Minimal DOM / Web Component Shim for Node.js
// ---------------------------------------------------------------------------

class FakeElement {
  constructor(tagName = "div") {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.dataset = {};
    this.style = {
      _props: new Map(),
      setProperty(k, v) { this._props.set(k, v); },
      getPropertyValue(k) { return this._props.get(k) || ""; },
    };
    this.classList = {
      _set: new Set(),
      add: (...cls) => cls.forEach((c) => this.classList._set.add(c)),
      remove: (...cls) => cls.forEach((c) => this.classList._set.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (this.classList._set.has(c)) this.classList._set.delete(c);
          else this.classList._set.add(c);
        } else if (force) {
          this.classList._set.add(c);
        } else {
          this.classList._set.delete(c);
        }
      },
      contains: (c) => this.classList._set.has(c),
    };
    this._listeners = new Map();
    this._innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.src = "";
    this.id = "";
    this.parentNode = null;
    this._byId = new Map();
  }

  get className() {
    return Array.from(this.classList._set).join(" ");
  }
  set className(val) {
    this.classList._set = new Set(String(val || "").split(/\s+/).filter(Boolean));
  }

  setAttribute(k, v) {
    this.attributes.set(k, String(v));
    if (k === "id") this.id = String(v);
    if (k.startsWith("data-")) {
      const prop = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[prop] = String(v);
    }
  }
  getAttribute(k) {
    return this.attributes.get(k) ?? null;
  }

  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    if (!this._listeners.has(type)) return;
    this._listeners.set(type, this._listeners.get(type).filter((f) => f !== fn));
  }
  dispatchEvent(evt) {
    const handlers = this._listeners.get(evt.type) || [];
    for (const h of handlers) h(evt);
    return true;
  }
  click() {
    this.dispatchEvent({ type: "click", target: this, stopPropagation() {}, preventDefault() {} });
  }

  appendChild(child) {
    if (child && child._isFragment) {
      for (const c of child.children) this.appendChild(c);
      return child;
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    }
  }
  focus() {}
  closest() { return null; }

  set innerHTML(html) {
    this._innerHTML = String(html || "");
    this.children = [];
    this._byId.clear();

    // Parse simple elements with id="..." or data-ptz="..." so tests can query/click them
    const idRegex = /<([a-z0-9-]+)([^>]*?\bid="([^"]+)"[^>]*)>/gi;
    let m;
    while ((m = idRegex.exec(this._innerHTML)) !== null) {
      const el = new FakeElement(m[1]);
      el.id = m[3];
      this._byId.set(el.id, el);
      this.children.push(el);
    }
    const ptzRegex = /<button[^>]*data-ptz="([^"]+)"[^>]*>/gi;
    while ((m = ptzRegex.exec(this._innerHTML)) !== null) {
      const el = new FakeElement("button");
      el.setAttribute("data-ptz", m[1]);
      this.children.push(el);
    }
  }
  get innerHTML() {
    return this._innerHTML;
  }

  getElementById(id) {
    if (this.id === id) return this;
    if (this._byId.has(id)) return this._byId.get(id);
    for (const c of this.children) {
      const found = c.getElementById(id);
      if (found) return found;
    }
    return null;
  }

  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }

  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const c of node.children) {
        if (sel === "[data-ptz]" && c.getAttribute("data-ptz")) out.push(c);
        else if (sel === ".ad-tile" && c.classList.contains("ad-tile")) out.push(c);
        else if (sel === ".ad-media" && c.classList.contains("ad-media")) out.push(c);
        else if (sel === ".btn-move-left" && c.classList.contains("btn-move-left")) out.push(c);
        else if (sel === ".btn-move-right" && c.classList.contains("btn-move-right")) out.push(c);
        else if (sel === "ha-camera-stream" && c.tagName === "HA-CAMERA-STREAM") out.push(c);
        else if (sel === "img" && c.tagName === "IMG") out.push(c);
        else if (sel === ".ad-tile.drag-over" && c.classList.contains("ad-tile") && c.classList.contains("drag-over")) out.push(c);
        else if (sel.startsWith(".ad-tile[data-entity=") && c.classList.contains("ad-tile")) {
          const target = sel.slice(sel.indexOf('"') + 1, sel.lastIndexOf('"')).replace(/\\/g, "");
          if (c.dataset.entity === target) out.push(c);
        }
        walk(c);
      }
    };
    walk(this);
    return out;
  }
}

// Enhance FakeElement.innerHTML for tile sub-elements used in _createCameraTile
const origInnerHTMLSetter = Object.getOwnPropertyDescriptor(FakeElement.prototype, "innerHTML").set;
Object.defineProperty(FakeElement.prototype, "innerHTML", {
  get() { return this._innerHTML; },
  set(html) {
    origInnerHTMLSetter.call(this, html);
    if (this._innerHTML.includes('class="ad-media"')) {
      const media = new FakeElement("div");
      media.className = "ad-media";
      const left = new FakeElement("button");
      left.className = "ad-tile-btn btn-move-left";
      const right = new FakeElement("button");
      right.className = "ad-tile-btn btn-move-right";
      const name = new FakeElement("span");
      name.className = "ad-cam-name";
      const dot = new FakeElement("span");
      dot.className = "ad-dot";
      this.children.push(media, left, right, name, dot);
    }
  },
});

const registry = new Map();
globalThis.HTMLElement = class extends FakeElement {
  attachShadow() {
    this.shadowRoot = new FakeElement("shadow-root");
    return this.shadowRoot;
  }
};
globalThis.customElements = {
  define: (name, cls) => registry.set(name, cls),
  get: (name) => registry.get(name),
};
globalThis.window = { customCards: [] };
globalThis.CustomEvent = class {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
};
globalThis.document = {
  hidden: false,
  _listeners: new Map(),
  addEventListener(t, fn) {
    if (!this._listeners.has(t)) this._listeners.set(t, []);
    this._listeners.get(t).push(fn);
  },
  removeEventListener(t, fn) {
    if (!this._listeners.has(t)) return;
    this._listeners.set(t, this._listeners.get(t).filter((f) => f !== fn));
  },
  createElement: (tag) => new FakeElement(tag),
  createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); } }),
};

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

// Import card module
const {
  AgentDvrWallCard,
  CARD_VERSION,
  MIN_GRID,
  MAX_GRID,
  assessStillCpuImpact,
  findPtzButtons,
} = await import("../www/agent-dvr-dashboard-card.js");

function makeMockHass() {
  const serviceCalls = [];
  const states = {
    "camera.desktop_ru7renf_camera_1_camera_1": {
      entity_id: "camera.desktop_ru7renf_camera_1_camera_1",
      state: "idle",
      attributes: {
        friendly_name: "Camera 1",
        access_token: "tok1",
        entity_picture: "/api/camera_proxy/camera.desktop_ru7renf_camera_1_camera_1?token=tok1",
        supported_features: 1,
      },
    },
    "camera.desktop_ru7renf_camera_2_camera_2": {
      entity_id: "camera.desktop_ru7renf_camera_2_camera_2",
      state: "recording",
      attributes: {
        friendly_name: "Camera 2",
        access_token: "tok2",
        entity_picture: "/api/camera_proxy/camera.desktop_ru7renf_camera_2_camera_2?token=tok2",
        supported_features: 1,
      },
    },
    "camera.desktop_ru7renf_camera_dead": {
      entity_id: "camera.desktop_ru7renf_camera_dead",
      state: "unavailable",
      attributes: { friendly_name: "Dead Cam" },
    },
    "camera.tapo_office_camera_live_view": {
      entity_id: "camera.tapo_office_camera_live_view",
      state: "idle",
      attributes: {
        friendly_name: "Tapo Office",
        access_token: "tok_tapo",
        entity_picture: "/api/camera_proxy/camera.tapo_office_camera_live_view?token=tok_tapo",
        supported_features: 3,
      },
    },
    "camera.roomba_map": {
      entity_id: "camera.roomba_map",
      state: "idle",
      attributes: { friendly_name: "Roomba Map" },
    },
    "button.tapo_office_camera_pan_left": { entity_id: "button.tapo_office_camera_pan_left", state: "unknown" },
    "button.tapo_office_camera_pan_right": { entity_id: "button.tapo_office_camera_pan_right", state: "unknown" },
    "button.tapo_office_camera_tilt_up": { entity_id: "button.tapo_office_camera_tilt_up", state: "unknown" },
    "button.tapo_office_camera_tilt_down": { entity_id: "button.tapo_office_camera_tilt_down", state: "unknown" },
    "sensor.unrelated_temp": { entity_id: "sensor.unrelated_temp", state: "72.1" },
  };
  return {
    states,
    serviceCalls,
    callService(domain, service, data) {
      serviceCalls.push({ domain, service, data });
    },
  };
}

let passed = 0;
function test(name, fn) {
  store.clear();
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log(`Running Agent DVR Dashboard Card tests (v${CARD_VERSION})...`);

test("registers custom element and window.customCards entry", () => {
  assert.equal(customElements.get("agent-dvr-wall-card"), AgentDvrWallCard);
  assert.ok(window.customCards.some((c) => c.type === "agent-dvr-wall-card"));
  assert.equal(MIN_GRID, 4);
  assert.equal(MAX_GRID, 13);
});

test("auto-populates cameras, excludes roomba_map, and hides unavailable by default", () => {
  const card = new AgentDvrWallCard();
  card.setConfig({ source_filter: "all" });
  card.connectedCallback();
  card.hass = makeMockHass();

  const ids = card._cameraList.map((c) => c.entity_id);
  assert.equal(ids.length, 3);
  assert.ok(ids.includes("camera.desktop_ru7renf_camera_1_camera_1"));
  assert.ok(ids.includes("camera.desktop_ru7renf_camera_2_camera_2"));
  assert.ok(ids.includes("camera.tapo_office_camera_live_view"));
  assert.ok(!ids.includes("camera.roomba_map"));
  assert.ok(!ids.includes("camera.desktop_ru7renf_camera_dead"));
  card.disconnectedCallback();
});

test("filters Agent DVR cameras when source_filter is agent_dvr", () => {
  const card = new AgentDvrWallCard();
  card.setConfig({ source_filter: "agent_dvr" });
  card.connectedCallback();
  card.hass = makeMockHass();

  const ids = card._cameraList.map((c) => c.entity_id);
  assert.equal(ids.length, 2);
  assert.ok(!ids.includes("camera.tapo_office_camera_live_view"));
  card.disconnectedCallback();
});

test("clamps grid size between 4x4 and 13x13", () => {
  const card = new AgentDvrWallCard();
  card.setConfig({ default_grid: 2 });
  assert.equal(card._gridSize, 4);
  card.connectedCallback();
  card.hass = makeMockHass();

  card._setGridSize(13);
  assert.equal(card._gridSize, 13);
  card._setGridSize(20);
  assert.equal(card._gridSize, 13);
  card._setGridSize(1);
  assert.equal(card._gridSize, 4);
  card.disconnectedCallback();
});

test("reorders cameras via drag-and-drop and persists order in localStorage", () => {
  const card = new AgentDvrWallCard();
  card.setConfig({ source_filter: "all", storage_key: "test_wall" });
  card.connectedCallback();
  card.hass = makeMockHass();

  const initial = card._cameraList.map((c) => c.entity_id);
  card._reorderCameras(initial[2], initial[0]);
  const after = card._cameraList.map((c) => c.entity_id);
  assert.equal(after[0], initial[2]);

  // Verify persistence in a fresh card instance
  const card2 = new AgentDvrWallCard();
  card2.setConfig({ source_filter: "all", storage_key: "test_wall" });
  card2.connectedCallback();
  card2.hass = makeMockHass();
  assert.equal(card2._cameraList[0].entity_id, initial[2]);

  card.disconnectedCallback();
  card2.disconnectedCallback();
});

test("assesses still-image CPU impact dynamically by interval and camera count", () => {
  const high = assessStillCpuImpact(2, 16);
  assert.equal(high.level, "high");
  assert.match(high.message, /NVR/i);
  assert.match(high.message, /Home Assistant/i);

  const med = assessStillCpuImpact(10, 12);
  assert.equal(med.level, "medium");

  const low = assessStillCpuImpact(60, 16);
  assert.equal(low.level, "low");
});

test("warns before enabling Live Video and displays persistent NVR + HA CPU banner", () => {
  const card = new AgentDvrWallCard();
  card.setConfig({ source_filter: "all" });
  card.connectedCallback();
  card.hass = makeMockHass();

  assert.equal(card._mode, "still");
  card._openLiveConfirmModal();
  assert.equal(card._confirmLiveOpen, true);
  const modalHtml = card.shadowRoot.getElementById("ad-modal-root").innerHTML;
  assert.match(modalHtml, /NVR/i);
  assert.match(modalHtml, /Home Assistant/i);

  // Confirm live mode
  card.shadowRoot.getElementById("btn-confirm-enable").click();
  assert.equal(card._mode, "live");
  const bannerHtml = card.shadowRoot.getElementById("ad-cpu-banner").innerHTML;
  assert.match(bannerHtml, /Live Video active/i);
  assert.match(bannerHtml, /Home Assistant/i);
  card.disconnectedCallback();
});

test("clicking a camera opens enlarged live modal with PTZ controls and service calls", () => {
  const hass = makeMockHass();
  const ptz = findPtzButtons(hass, "camera.tapo_office_camera_live_view");
  assert.ok(ptz && ptz.left && ptz.right && ptz.up && ptz.down);

  const card = new AgentDvrWallCard();
  card.setConfig({ source_filter: "all" });
  card.connectedCallback();
  card.hass = hass;

  card._openEnlargedModal("camera.tapo_office_camera_live_view");
  assert.equal(card._enlargedEntityId, "camera.tapo_office_camera_live_view");

  const host = card.shadowRoot.getElementById("enlarged-stream-host");
  assert.ok(host.children.length > 0, "Enlarged modal should mount a live stream element");

  // Click PTZ pan-left button
  const ptzBtns = card.shadowRoot.getElementById("ad-modal-root").querySelectorAll("[data-ptz]");
  assert.equal(ptzBtns.length, 4);
  ptzBtns[0].click();
  assert.equal(hass.serviceCalls.length, 1);
  assert.equal(hass.serviceCalls[0].domain, "button");
  assert.equal(hass.serviceCalls[0].service, "press");

  card._closeEnlargedModal(false);
  assert.equal(card._enlargedEntityId, null);
  card.disconnectedCallback();
});

test("anti-freeze memoization skips re-renders on unrelated hass entity updates", () => {
  const hass = makeMockHass();
  const card = new AgentDvrWallCard();
  card.setConfig({ source_filter: "all" });
  card.connectedCallback();
  card.hass = hass;

  let renderCalls = 0;
  const origRenderGrid = card._renderGrid.bind(card);
  card._renderGrid = (...args) => {
    renderCalls++;
    return origRenderGrid(...args);
  };

  // Mutate an unrelated sensor 20 times
  for (let i = 0; i < 20; i++) {
    hass.states["sensor.unrelated_temp"] = {
      entity_id: "sensor.unrelated_temp",
      state: String(70 + i),
    };
    card.hass = { ...hass };
  }
  assert.equal(renderCalls, 0, "Unrelated entity updates must not trigger grid renders");

  // Mutating an actual camera state SHOULD trigger a lightweight sync
  hass.states["camera.desktop_ru7renf_camera_1_camera_1"] = {
    ...hass.states["camera.desktop_ru7renf_camera_1_camera_1"],
    state: "recording",
  };
  card.hass = { ...hass };
  assert.equal(renderCalls, 1);

  card.disconnectedCallback();
});

test("toggles Kiosk View and browser Fullscreen cleanly", () => {
  let fsRequested = false;
  let fsExited = false;
  document.fullscreenElement = null;
  document.exitFullscreen = () => {
    fsExited = true;
    document.fullscreenElement = null;
  };

  const card = new AgentDvrWallCard();
  card.requestFullscreen = () => {
    fsRequested = true;
    document.fullscreenElement = card;
  };
  card.setConfig({ source_filter: "all" });
  card.connectedCallback();
  card.hass = makeMockHass();

  // Toggle Kiosk UI
  assert.equal(card._kioskUi, false);
  card._toggleKioskUi();
  assert.equal(card._kioskUi, true);
  assert.ok(card.shadowRoot.getElementById("ad-card").classList.contains("ad-kiosk-ui"));
  card._toggleKioskUi(false);
  assert.equal(card._kioskUi, false);

  // Toggle Fullscreen on and off
  card._toggleFullscreen();
  assert.equal(fsRequested, true);
  assert.equal(card._isFullscreen, true);
  card._toggleFullscreen();
  assert.equal(fsExited, true);
  assert.equal(card._isFullscreen, false);

  card.disconnectedCallback();
});

test("supports mobile column auto-fit and iOS CSS fullscreen fallback", () => {
  window.innerWidth = 390;
  window.innerHeight = 844;
  document.fullscreenElement = null;

  const card = new AgentDvrWallCard();
  // No native requestFullscreen (like iOS Safari / HA iOS Companion App)
  card.requestFullscreen = undefined;
  card.setConfig({ source_filter: "all", default_grid: 6 });
  card.connectedCallback();
  card.hass = makeMockHass();

  // Portrait mobile defaults to 2 columns with Mobile Fit on
  assert.equal(card._isMobileViewport, true);
  assert.equal(card._getEffectiveCols(), 2);

  // Turning Mobile Fit off restores full 6x6 matrix
  card._mobileFit = false;
  assert.equal(card._getEffectiveCols(), 6);

  // Fullscreen falls back cleanly to CSS fullscreen on iOS
  card._toggleFullscreen();
  assert.equal(card._isFullscreen, true);
  assert.ok(card.classList.contains("ad-css-fullscreen"));
  card._toggleFullscreen();
  assert.equal(card._isFullscreen, false);
  assert.ok(!card.classList.contains("ad-css-fullscreen"));

  window.innerWidth = 1440;
  window.innerHeight = 900;
  card.disconnectedCallback();
});

console.log(`\nAll ${passed} tests passed!`);
