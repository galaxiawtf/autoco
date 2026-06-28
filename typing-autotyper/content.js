/**
 * Typing.com Auto-Correct — Content Script
 *
 * Shortcuts:
 *   Ctrl+O       = Toggle auto-correct on/off
 *   Ctrl+Shift+O = Toggle overlay visibility (hide/show)
 */

(function () {
  "use strict";

  let enabled = false;
  let overlayVisible = true;
  let targetText = "";
  let currentPosition = 0;

  const EXCLUDE_PHRASES = [
    "create a free account", "log in", "sign up", "sign in",
    "create free account", "save your progress", "report an ad",
    "start typing", "typing.com", "get started", "forgot password",
    "join class", "enter class code", "keyboarding online",
  ];

  function isExcludedText(text) {
    const lower = text.toLowerCase();
    return EXCLUDE_PHRASES.some(p => lower.includes(p));
  }

  // ── Normalize text: replace nbsp with regular space ────────────────────
  function normalizeText(text) {
    return text.replace(/\u00A0/g, " ").replace(/\s+/g, " ");
  }

  // ── Detect test text ───────────────────────────────────────────────────
  function detectTargetText() {
    // Strategy 1: individual character spans
    const charSpans = document.querySelectorAll(
      "span[class*='char'], span[class*='Char'], span[data-char], .letter, .character"
    );
    if (charSpans.length > 10) {
      const text = normalizeText(Array.from(charSpans).map(s => s.textContent).join(""));
      if (text.length > 5 && !isExcludedText(text)) return text;
    }

    // Strategy 2: monospace font elements
    for (const el of document.querySelectorAll("div, p, span, pre")) {
      const style = window.getComputedStyle(el);
      const font = style.fontFamily.toLowerCase();
      if (!font.includes("mono") && !font.includes("courier") && !font.includes("consolas")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 200 || rect.height < 30 || rect.top < 80 || rect.top > window.innerHeight - 100) continue;
      const text = normalizeText(el.textContent.trim());
      if (text.split(/\s+/).length < 3 || text.length < 20 || text.length > 5000) continue;
      if (isExcludedText(text)) continue;
      return text;
    }

    // Strategy 3: known class selectors
    for (const sel of [
      "[class*='ProblemText']", "[class*='problemText']", "[class*='problem-text']",
      "[class*='LessonText']", "[class*='lessonText']", "[class*='lesson-text']",
      "[class*='TypingTest']", "[class*='typingTest']", "[class*='typing-test']",
      ".problem", ".lesson", "#problem", "#lesson",
    ]) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const text = normalizeText(el.textContent.trim());
      if (text.length > 20 && text.split(/\s+/).length > 3 && !isExcludedText(text)) return text;
    }

    // Strategy 4: largest centered text block
    let best = null, bestScore = 0;
    for (const el of document.querySelectorAll("div, p, section")) {
      const rect = el.getBoundingClientRect();
      if (rect.top < 80 || rect.left < 50 || rect.width < 300 || rect.height < 50 || rect.top > window.innerHeight - 100) continue;
      const text = normalizeText(el.textContent.trim());
      if (isExcludedText(text)) continue;
      if (text.split(/\s+/).length < 5 || text.length > 5000) continue;
      const cx = rect.left + rect.width / 2;
      const score = text.length - Math.abs(cx - window.innerWidth / 2) * 0.5;
      if (score > bestScore) { bestScore = score; best = el; }
    }
    return best ? normalizeText(best.textContent.trim()) : null;
  }

  // ── Core keydown interceptor ───────────────────────────────────────────
  function onKeydown(e) {
    if (!enabled || !targetText) return;

    const ignored = [
      "Shift","Control","Alt","Meta","CapsLock","Tab","Escape",
      "F1","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12",
      "ArrowUp","ArrowDown","ArrowLeft","ArrowRight",
      "Home","End","PageUp","PageDown","Insert","Delete",
    ];
    if (ignored.includes(e.key)) return;

    // Backspace
    if (e.key === "Backspace") {
      if (currentPosition > 0) currentPosition--;
      updateOverlay();
      return;
    }

    // Skip if modifier keys held (shortcuts)
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    // Any printable character
    if (e.key.length === 1) {
      const correctChar = targetText[currentPosition];
      if (!correctChar) return;

      // CORRECT KEY PRESSED: let the browser handle it natively
      // This is the key fix — no preventDefault, no synthetic events
      if (e.key === correctChar) {
        currentPosition++;
        updateOverlay();
        return; // let it through naturally — site processes it correctly
      }

      // WRONG KEY PRESSED: prevent it and insert the correct character
      e.preventDefault();
      e.stopPropagation();

      // Use execCommand for all characters (letters, digits, punctuation, space)
      // We normalized spaces above so regular space matches
      document.execCommand("insertText", false, correctChar);
      currentPosition++;
      updateOverlay();
    }
  }

  // ── Overlay ────────────────────────────────────────────────────────────
  let overlayEl = null;

  function createOverlay() {
    if (overlayEl) return;
    overlayEl = document.createElement("div");
    overlayEl.id = "autotyper-overlay";
    overlayEl.innerHTML = `
      <div class="at-header">
        <span class="at-title">Auto-Correct</span>
        <span class="at-status" id="at-status">OFF</span>
      </div>
      <div class="at-body">
        <div class="at-info" id="at-info">Ctrl+O to enable, Ctrl+Shift+O to hide</div>
        <div class="at-buttons">
          <button id="at-btn-toggle" class="at-btn at-btn-primary">Enable</button>
        </div>
        <div class="at-progress" id="at-progress" style="display:none;">
          <div class="at-progress-bar"><div class="at-progress-fill" id="at-progress-fill"></div></div>
          <div class="at-progress-text" id="at-progress-text">0 / 0</div>
        </div>
        <div class="at-preview" id="at-preview" style="display:none;">
          <div class="at-preview-label">Detected text:</div>
          <div class="at-preview-text" id="at-preview-text"></div>
        </div>
      </div>
    `;
    document.body.appendChild(overlayEl);
    document.getElementById("at-btn-toggle").addEventListener("click", toggleEnabled);
    makeDraggable(overlayEl);
  }

  function updateOverlay() {
    if (!overlayEl) return;
    const status = document.getElementById("at-status");
    const info = document.getElementById("at-info");
    const btn = document.getElementById("at-btn-toggle");
    const progress = document.getElementById("at-progress");
    const preview = document.getElementById("at-preview");

    if (!enabled) {
      status.textContent = "OFF"; status.className = "at-status at-off";
      btn.textContent = "Enable";
      info.textContent = "Ctrl+O to enable, Ctrl+Shift+O to hide";
      progress.style.display = "none"; preview.style.display = "none";
      return;
    }

    status.textContent = "ON"; status.className = "at-status at-on";
    btn.textContent = "Disable";

    if (!targetText) {
      info.textContent = "No text detected. Start a test first.";
      progress.style.display = "none"; preview.style.display = "none";
      return;
    }

    progress.style.display = "block"; preview.style.display = "block";
    const pct = Math.min(100, Math.round((currentPosition / targetText.length) * 100));
    document.getElementById("at-progress-fill").style.width = pct + "%";
    document.getElementById("at-progress-text").textContent = `${currentPosition} / ${targetText.length}`;
    document.getElementById("at-preview-text").textContent =
      targetText.substring(0, 150) + (targetText.length > 150 ? "..." : "");

    if (currentPosition >= targetText.length) {
      info.textContent = "Done! All characters typed.";
      document.getElementById("at-progress-fill").style.background = "#00c853";
    } else {
      const next = targetText[currentPosition];
      const d = next === " " ? "[space]" : next === "\n" ? "[enter]" : `"${next}"`;
      info.textContent = `Next: ${d} (${currentPosition + 1}/${targetText.length})`;
      document.getElementById("at-progress-fill").style.background = "#5c6bc0";
    }
  }

  function toggleEnabled() {
    enabled = !enabled;
    if (enabled) {
      targetText = detectTargetText() || "";
      currentPosition = 0;
      syncPositionFromPage();
    }
    updateOverlay();
  }

  function toggleOverlayVisibility() {
    overlayVisible = !overlayVisible;
    if (overlayEl) overlayEl.style.display = overlayVisible ? "block" : "none";
  }

  function syncPositionFromPage() {
    const typed = document.querySelectorAll(
      ".typed, .typed-char, [class*='typed']:not([class*='untyped'])"
    );
    if (typed.length > 0) currentPosition = typed.length;
  }

  let lastDetect = 0;
  setInterval(() => {
    if (!enabled) return;
    const now = Date.now();
    if (now - lastDetect < 3000) return;
    lastDetect = now;
    const newText = detectTargetText();
    if (newText && newText !== targetText) {
      targetText = newText;
      currentPosition = 0;
      syncPositionFromPage();
      updateOverlay();
    }
  }, 3000);

  function makeDraggable(el) {
    let dragging = false, ox, oy;
    el.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return;
      dragging = true;
      ox = e.clientX - el.getBoundingClientRect().left;
      oy = e.clientY - el.getBoundingClientRect().top;
      el.style.transition = "none";
    });
    document.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      el.style.left = e.clientX - ox + "px";
      el.style.top = e.clientY - oy + "px";
      el.style.right = "auto"; el.style.bottom = "auto";
    });
    document.addEventListener("mouseup", () => dragging = false);
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === "toggle") {
      toggleEnabled();
      sendResponse({ enabled, currentPosition, targetLength: targetText.length });
    } else if (msg.action === "getStatus") {
      sendResponse({ enabled, currentPosition, targetLength: targetText.length });
    }
  });

  // ── Key intercept (capture phase) ──────────────────────────────────────
  document.addEventListener("keydown", onKeydown, true);

  // ── Shortcuts ──────────────────────────────────────────────────────────
  document.addEventListener("keydown", (e) => {
    // Ctrl+O = toggle auto-correct on/off
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "o") {
      e.preventDefault();
      toggleEnabled();
    }
    // Ctrl+Shift+O = toggle overlay visibility
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "o") {
      e.preventDefault();
      toggleOverlayVisibility();
    }
  }, true);

  // ── MutationObserver ───────────────────────────────────────────────────
  let mutTimeout;
  const obs = new MutationObserver(() => {
    if (!enabled) return;
    clearTimeout(mutTimeout);
    mutTimeout = setTimeout(() => {
      const newText = detectTargetText();
      if (newText && newText !== targetText) {
        targetText = newText;
        currentPosition = 0;
        syncPositionFromPage();
        updateOverlay();
      }
    }, 500);
  });

  createOverlay();
  updateOverlay();
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  console.log("[Auto-Correct] Ctrl+O = toggle, Ctrl+Shift+O = hide/show overlay");
})();
