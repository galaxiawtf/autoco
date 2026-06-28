/**
 * Nitro Type Auto-Correct — Content Script (UI only)
 *
 * The actual detection runs via chrome.scripting.executeScript in MAIN world.
 * This script handles the overlay UI and communicates with the background script.
 *
 * Ctrl+O = toggle, Ctrl+Shift+O = hide
 */

(function () {
  "use strict";

  let enabled = false;
  let overlayVisible = true;
  let targetText = "";
  let currentPosition = 0;

  function norm(t) { return (t || "").replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim(); }

  // ── Ask background to run MAIN world script ────────────────────────────
  function requestDetection() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: "detectText" }, (resp) => {
        resolve(resp || {});
      });
    });
  }

  function requestInject() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: "injectHandler" }, (resp) => {
        resolve(resp || {});
      });
    });
  }

  // ── Overlay ────────────────────────────────────────────────────────────
  let overlayEl = null;
  function createOverlay() {
    if (overlayEl) return;
    overlayEl = document.createElement("div");
    overlayEl.id = "autotyper-overlay";
    overlayEl.innerHTML = `
      <div class="at-header">
        <span class="at-title">NT Auto-Correct</span>
        <span class="at-status" id="at-status">OFF</span>
      </div>
      <div class="at-body">
        <div class="at-info" id="at-info">Ctrl+O to enable</div>
        <div class="at-buttons">
          <button id="at-btn-toggle" class="at-btn at-btn-primary">Enable</button>
        </div>
        <div class="at-progress" id="at-progress" style="display:none;">
          <div class="at-progress-bar"><div class="at-progress-fill" id="at-progress-fill"></div></div>
          <div class="at-progress-text" id="at-progress-text">0 / 0</div>
        </div>
        <div class="at-preview" id="at-preview" style="display:none;">
          <div class="at-preview-label">Race text:</div>
          <div class="at-preview-text" id="at-preview-text"></div>
        </div>
      </div>`;
    document.body.appendChild(overlayEl);
    document.getElementById("at-btn-toggle").addEventListener("click", toggle);
    makeDraggable(overlayEl);
  }

  function updateUI() {
    if (!overlayEl) return;
    const s = document.getElementById("at-status");
    const i = document.getElementById("at-info");
    const b = document.getElementById("at-btn-toggle");
    const p = document.getElementById("at-progress");
    const pv = document.getElementById("at-preview");

    if (!enabled) {
      s.textContent = "OFF"; s.className = "at-status at-off";
      b.textContent = "Enable"; i.textContent = "Ctrl+O to enable, Ctrl+Shift+O to hide";
      p.style.display = "none"; pv.style.display = "none"; return;
    }
    s.textContent = "ON"; s.className = "at-status at-on"; b.textContent = "Disable";

    if (!targetText) {
      i.textContent = "Detecting race text...";
      p.style.display = "none"; pv.style.display = "none"; return;
    }

    p.style.display = "block"; pv.style.display = "block";
    const pct = Math.min(100, Math.round((currentPosition / targetText.length) * 100));
    document.getElementById("at-progress-fill").style.width = pct + "%";
    document.getElementById("at-progress-text").textContent = `${currentPosition} / ${targetText.length}`;
    document.getElementById("at-preview-text").textContent = targetText.substring(0, 120) + (targetText.length > 120 ? "..." : "");

    if (currentPosition >= targetText.length) {
      i.textContent = "Done!"; document.getElementById("at-progress-fill").style.background = "#00c853";
    } else {
      const n = targetText[currentPosition];
      i.textContent = `Next: ${n === " " ? "[space]" : `"${n}"`} (${currentPosition + 1}/${targetText.length})`;
      document.getElementById("at-progress-fill").style.background = "#ff3544";
    }
  }

  async function toggle() {
    enabled = !enabled;
    if (enabled) {
      // Inject the handler into the page's main world
      await requestInject();
      // Wait a moment, then detect
      await new Promise(r => setTimeout(r, 1500));
      const result = await requestDetection();
      if (result.text) {
        targetText = result.text;
        currentPosition = result.typed || 0;
        console.log("[NT Content] Got text:", targetText.substring(0, 60));
      } else {
        console.log("[NT Content] No text found, will keep polling");
      }
    }
    updateUI();
  }

  function toggleOverlay() {
    overlayVisible = !overlayVisible;
    if (overlayEl) overlayEl.style.display = overlayVisible ? "block" : "none";
  }

  // ── Poll for text updates ──────────────────────────────────────────────
  setInterval(async () => {
    if (!enabled) return;
    const result = await requestDetection();
    if (result.text && result.text !== targetText) {
      targetText = result.text;
      currentPosition = result.typed || 0;
      updateUI();
    } else if (result.typed !== undefined && result.typed !== currentPosition) {
      currentPosition = result.typed;
      updateUI();
    }
  }, 1000);

  // ── Draggable ──────────────────────────────────────────────────────────
  function makeDraggable(el) {
    let d = false, ox, oy;
    el.addEventListener("mousedown", e => {
      if (e.target.closest("button")) return;
      d = true; ox = e.clientX - el.getBoundingClientRect().left; oy = e.clientY - el.getBoundingClientRect().top;
      el.style.transition = "none";
    });
    document.addEventListener("mousemove", e => {
      if (!d) return;
      el.style.left = e.clientX - ox + "px"; el.style.top = e.clientY - oy + "px";
      el.style.right = "auto"; el.style.bottom = "auto";
    });
    document.addEventListener("mouseup", () => d = false);
  }

  // ── Keys ───────────────────────────────────────────────────────────────
  document.addEventListener("keydown", e => {
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "o") { e.preventDefault(); toggle(); }
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "o") { e.preventDefault(); toggleOverlay(); }
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      const m = prompt("Paste the race text:");
      if (m && m.trim().length > 5) { targetText = norm(m); currentPosition = 0; updateUI(); }
    }
  }, true);

  // ── INIT ───────────────────────────────────────────────────────────────
  createOverlay();
  updateUI();
  console.log("[NT Auto-Correct] Loaded. Ctrl+O = toggle");
})();
