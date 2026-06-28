// ==UserScript==
// @name         Nitro Type Auto-Correct (Stealth)
// @namespace    http://tampermonkey.net/
// @version      8.0.0
// @description  Human-like auto-correct — 90+ WPM, 93%+ accuracy + auto-nitro
// @author       You
// @match        https://www.nitrotype.com/race*
// @match        https://www.nitrotype.com/race
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function() {
  "use strict";

  let enabled = true;
  let autoNitro = false;
  let targetText = "";
  let appNode = null;
  let handlerInjected = false;
  let nitroTimer = null;
  let uiVisible = false;

  const CONFIG = {
    mistakeChance: 0.025,
  };

  function rand(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
  function chance(p) { return Math.random() < p; }

  // ── Auto-Nitro ────────────────────────────────────────────────────────
  function nitroTick() {
    if (!autoNitro || !enabled) return;
    const node = getAppNode();
    if (!node || !node.props || !node.props.lessonContent) return;
    const pos = node.typedIndex || 0;
    if (pos >= node.props.lessonContent.length - 10) return;
    window.dispatchEvent(new KeyboardEvent("keydown", {
      key: "e", code: "KeyE", keyCode: 69, which: 69, bubbles: true
    }));
    nitroTimer = setTimeout(nitroTick, rand(1200, 1800));
  }

  function startNitro() { if (!nitroTimer) nitroTick(); }
  function stopNitro() { if (nitroTimer) { clearTimeout(nitroTimer); nitroTimer = null; } }

  // ── React component access ─────────────────────────────────────────────
  function getAppNode() {
    if (appNode && appNode.props && appNode.props.lessonContent) return appNode;
    const container = document.querySelector("div.dash-copyContainer");
    if (!container) return null;
    try {
      const fiberKey = Object.keys(container).find(k =>
        k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$")
      );
      if (fiberKey) {
        let fiber = container[fiberKey];
        while (fiber) {
          if (fiber.stateNode && fiber.stateNode.props && fiber.stateNode.props.lessonContent) {
            appNode = fiber.stateNode;
            return appNode;
          }
          fiber = fiber.return;
        }
      }
    } catch(e) {}
    try {
      const vals = Object.values(container);
      if (vals[1] && vals[1].children && vals[1].children._owner) {
        const node = vals[1].children._owner.stateNode;
        if (node && node.props && node.props.lessonContent) {
          appNode = node;
          return appNode;
        }
      }
    } catch(e) {}
    return null;
  }

  function detectText() {
    const node = getAppNode();
    if (!node || !node.props || !node.props.lessonContent) return null;
    return node.props.lessonContent;
  }

  // ── THE KEY PART: Replace React key handler ────────────────────────────
  function injectHandler() {
    const node = getAppNode();
    if (!node || !node.props || !node.props.lessonContent) return false;
    if (handlerInjected) return true;

    handlerInjected = true;
    const lesson = node.props.lessonContent;
    const original = node.input.keyHandler;

    node.input.keyHandler = function(eventType, keyEvent) {
      if (!enabled) {
        return original(eventType, keyEvent);
      }

      if (eventType === "character") {
        const idx = node.typedIndex;
        const correctChar = lesson[idx];
        if (!correctChar) return original(eventType, keyEvent);
        if (chance(CONFIG.mistakeChance) && idx < lesson.length - 10) {
          return original(eventType, keyEvent);
        }
        node.handleKeyPress("character", new KeyboardEvent("keypress", {
          key: correctChar
        }));
        return;
      }

      if (eventType === "backspace") return original(eventType, keyEvent);
      if (keyEvent && keyEvent.key === "\n") return original(eventType, keyEvent);
      return original(eventType, keyEvent);
    };

    console.log("[NT Stealth] Handler injected! Lesson length:", lesson.length);
    return true;
  }

  // ── Toggle functions ──────────────────────────────────────────────────
  function toggleAutoCorrect() {
    enabled = !enabled;
    if (enabled) {
      appNode = null;
      handlerInjected = false;
      targetText = detectText();
      if (targetText) injectHandler();
      if (autoNitro) startNitro();
    } else {
      stopNitro();
    }
    updateUI();
  }

  function toggleNitro() {
    autoNitro = !autoNitro;
    if (autoNitro) startNitro(); else stopNitro();
    updateUI();
  }

  function toggleUI() {
    uiVisible = !uiVisible;
    if (overlayEl) overlayEl.style.display = uiVisible ? "block" : "none";
  }

  // ── Overlay (hidden by default, F4 to show) ───────────────────────────
  function createOverlay() {
    const existing = document.getElementById("nt-stealth-overlay");
    if (existing) return existing;

    const el = document.createElement("div");
    el.id = "nt-stealth-overlay";
    el.style.display = "none";
    el.innerHTML = `
      <div id="nt-s-header">
        <div id="nt-s-title-row">
          <span id="nt-s-icon">🏁</span>
          <span id="nt-s-title">NT STEALTH</span>
        </div>
        <span id="nt-s-status" class="on">ON</span>
      </div>
      <div id="nt-s-body">
        <div id="nt-s-info">Auto-correcting...</div>
        <div id="nt-s-row">
          <span class="nt-s-label">⚡ Nitro</span>
          <span id="nt-s-nitro-badge" class="off">OFF</span>
        </div>
        <div id="nt-s-hints">F2 = autocorrect · F3 = nitro · F4 = UI</div>
      </div>
    `;
    if (!document.getElementById("nt-stealth-style")) {
      const style = document.createElement("style");
      style.id = "nt-stealth-style";
      style.textContent = `
      @import url('https://fonts.googleapis.com/css2?family=Orbitron:wght@400;700;900&family=Rajdhani:wght@400;500;600;700&display=swap');

      /* ── NT Stealth Overlay ── */
      #nt-stealth-overlay {
        position: fixed;
        bottom: 20px;
        right: 20px;
        width: 210px;
        background: #0b0b12;
        border: 1px solid rgba(0,255,136,0.25);
        border-radius: 10px;
        box-shadow:
          0 0 12px rgba(0,255,136,0.15),
          inset 0 1px 0 rgba(255,255,255,0.04);
        z-index: 2147483647;
        font-family: 'Rajdhani', sans-serif;
        font-size: 12px;
        color: #ccc;
        user-select: none;
        overflow: hidden;
        animation: ntFadeIn 0.2s ease-out;
      }
      @keyframes ntFadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }

      /* Header */
      #nt-s-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 12px;
        background: linear-gradient(90deg, rgba(0,255,136,0.08), transparent);
        border-bottom: 1px solid rgba(0,255,136,0.15);
        cursor: move;
      }
      #nt-s-title-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      #nt-s-icon {
        font-size: 11px;
      }
      #nt-s-title {
        font-family: 'Orbitron', monospace;
        font-weight: 700;
        font-size: 9px;
        color: #fff;
        text-transform: uppercase;
        letter-spacing: 2.5px;
        text-shadow: 0 0 8px rgba(0,255,136,0.4);
      }
      #nt-s-status {
        padding: 2px 10px;
        border-radius: 4px;
        cursor: pointer;
        font-family: 'Orbitron', monospace;
        font-size: 7px;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 1.5px;
        transition: all 0.15s ease;
      }
      #nt-s-status:hover { filter: brightness(1.3); transform: scale(1.05); }
      #nt-s-status.off {
        background: rgba(80,80,80,0.2);
        color: #555;
        border: 1px solid rgba(80,80,80,0.3);
      }
      #nt-s-status.on {
        background: rgba(0,255,136,0.12);
        color: #00ff88;
        border: 1px solid rgba(0,255,136,0.35);
        box-shadow: 0 0 8px rgba(0,255,136,0.15);
      }

      /* Body */
      #nt-s-body {
        padding: 10px 12px;
      }
      #nt-s-info {
        color: #6b7280;
        font-size: 11px;
        font-weight: 500;
        letter-spacing: 0.3px;
      }

      /* Row (nitro) */
      #nt-s-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px solid rgba(255,255,255,0.05);
      }
      .nt-s-label {
        font-family: 'Orbitron', monospace;
        font-size: 8px;
        font-weight: 700;
        color: #777;
        text-transform: uppercase;
        letter-spacing: 1.5px;
      }
      #nt-s-nitro-badge {
        padding: 2px 10px;
        border-radius: 4px;
        cursor: pointer;
        font-family: 'Orbitron', monospace;
        font-size: 7px;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 1.5px;
        transition: all 0.15s ease;
      }
      #nt-s-nitro-badge:hover { filter: brightness(1.3); transform: scale(1.05); }
      #nt-s-nitro-badge.off {
        background: rgba(80,80,80,0.2);
        color: #555;
        border: 1px solid rgba(80,80,80,0.3);
      }
      #nt-s-nitro-badge.on {
        background: rgba(255,170,0,0.12);
        color: #ffaa00;
        border: 1px solid rgba(255,170,0,0.35);
        box-shadow: 0 0 8px rgba(255,170,0,0.15);
      }

      /* Hints */
      #nt-s-hints {
        margin-top: 8px;
        padding-top: 7px;
        border-top: 1px solid rgba(255,255,255,0.04);
        font-size: 8px;
        color: #3f3f46;
        text-align: center;
        font-family: 'Rajdhani', sans-serif;
        letter-spacing: 0.5px;
      }
    `;
      document.head.appendChild(style);
    }
    document.body.appendChild(el);

    // Click ON/OFF badge to toggle auto-correct
    el.querySelector("#nt-s-status").addEventListener("click", e => {
      e.stopPropagation();
      toggleAutoCorrect();
    });

    // Click Nitro badge to toggle nitro
    el.querySelector("#nt-s-nitro-badge").addEventListener("click", e => {
      e.stopPropagation();
      toggleNitro();
    });

    // Drag header to move
    let d = false, ox, oy;
    el.querySelector("#nt-s-header").addEventListener("mousedown", e => {
      d = true;
      ox = e.clientX - el.getBoundingClientRect().left;
      oy = e.clientY - el.getBoundingClientRect().top;
    });
    document.addEventListener("mousemove", e => {
      if (!d) return;
      el.style.left = (e.clientX - ox) + "px";
      el.style.top = (e.clientY - oy) + "px";
      el.style.right = "auto";
      el.style.bottom = "auto";
    });
    document.addEventListener("mouseup", () => d = false);

    return el;
  }

  let overlayEl = null;

  function updateUI() {
    if (!overlayEl) return;
    const s = overlayEl.querySelector("#nt-s-status");
    const i = overlayEl.querySelector("#nt-s-info");
    const nb = overlayEl.querySelector("#nt-s-nitro-badge");

    if (!enabled) {
      s.textContent = "OFF"; s.className = "off";
      i.textContent = "Click ON or F2";
    } else {
      s.textContent = "ON"; s.className = "on";
      if (!targetText) {
        i.textContent = "Waiting for race...";
      } else {
        const node = getAppNode();
        const pos = node ? node.typedIndex : 0;
        i.textContent = pos + " / " + targetText.length;
      }
    }

    nb.textContent = autoNitro ? "ON" : "OFF";
    nb.className = autoNitro ? "on" : "off";
  }

  // ── Polling — detect new races and re-inject ───────────────────────────
  let lastText = "";
  setInterval(() => {
    if (!enabled) {
      stopNitro();
      updateUI();
      return;
    }
    const newText = detectText();
    if (newText && newText !== lastText) {
      lastText = newText;
      targetText = newText;
      appNode = null;
      handlerInjected = false;
      injectHandler();
      if (autoNitro) startNitro();
    }
    if (!newText && lastText) {
      lastText = "";
      targetText = "";
      stopNitro();
    }
    updateUI();
  }, 500);

  // ── Shortcuts (F2 = toggle, F3 = nitro, F4 = show/hide UI) ────────────
  document.addEventListener("keydown", e => {
    if (e.key === "F2") {
      e.preventDefault();
      toggleAutoCorrect();
    }
    if (e.key === "F3") {
      e.preventDefault();
      toggleNitro();
    }
    if (e.key === "F4") {
      e.preventDefault();
      toggleUI();
    }
  }, true);

  // ── Init ───────────────────────────────────────────────────────────────
  overlayEl = createOverlay();
  targetText = detectText();
  if (targetText) injectHandler();
  updateUI();
  console.log("[NT Stealth v8] Loaded. F2 = autocorrect, F3 = nitro, F4 = show UI.");
})();
