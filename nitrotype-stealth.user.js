// ==UserScript==
// @name         Nitro Type Auto-Correct (Stealth v9)
// @namespace    http://tampermonkey.net/
// @version      9.0.0
// @description  Human-like auto-correct — 90-110 WPM cap, adjacency-aware typos, single-shot nitro
// @author       You
// @match        https://www.nitrotype.com/race*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
//
// UX: F2 = toggle autocorrect, F3 = toggle single-shot auto-nitro.
// No on-screen overlay (intentional — reduces DOM fingerprint).
// No console output.
//
// Stealth model:
//   • User typing is the cadence. Bot only intercepts WRONG keys.
//   • Silent correction queued with paced synthetic handleKeyPress calls.
//   • Visible "mistakes" only emitted when (a) rate calls for one AND
//     (b) the user's wrong key is ADJACENT to the correct key —
//     so visible errors always look like real typist typos.
//   • Auto-nitro fires once per race at a randomized 40–70% progress.

(function () {
  "use strict";

  // ─────────────────────────────────────────────────────────────────────
  //  CONFIG  (all knobs in one place)
  // ─────────────────────────────────────────────────────────────────────
  const CONFIG = {
    // WPM pacing — 90-110 effective range
    baseMinIntervalMs: 75,    // hard floor on per-char pace
    jitterMs: 55,             // ±55ms uniform jitter per char

    // Late-race fatigue
    finishSlowdownStart: 0.86,
    finishSlowdownBase: 1.30, // 30% slower near end
    finishSlowdownRamp: 1.5,  // additional slow up to ~150% near 100%

    // Mistake injection (visible errors).
    // baseMistakeRate 0.065 × adjacent-typo-fraction ≈ 4% effective — close to
    // a real human's 100 WPM error rate (4–6%).
    baseMistakeRate: 0.065,
    wrongSpaceRate: 0.000,    // never mis-spell a space (too obvious)
    homeRowBoost: 1.15,       // slightly higher for home-row letters
    requireAdjacentForVisible: true,  // gate visible mistakes on adjacency
    fumbleMistakeChance: 0.18,       // small chance of non-adjacent "fumble"
    fumbleBoundForVisible: 2,        // how-far-off the fumble can be

    // Word-boundary pause probability
    wordPauseProb: 0.65,
    wordPauseMin: 55,
    wordPauseMax: 195,

    // Burst chunking: humans type 3-8 chars then micro-pause
    burstLengthMin: 3,
    burstLengthMax: 8,
    burstPauseProb: 0.18,
    burstPauseMin: 110,
    burstPauseMax: 230,

    // Auto-Nitro — single shot per race
    nitroPerRace: true,
    nitroProgressMin: 0.40,
    nitroProgressMax: 0.70,

    // Queue overflow protection
    queueSoftLimit: 6,
    queueHardLimit: 10,

    // Minimum surviving interval — never below this even with overflow.
    // 90ms ≈ 670 WPM cap on overdrive — still fast enough to catch up but
    // does not paint a 1200-WPM burst into the race log.
    hardOverdriveMs: 90
  };

  // ─────────────────────────────────────────────────────────────────────
  //  QWERTY adjacency map — modeled on 1- and 2-key offsets
  // ─────────────────────────────────────────────────────────────────────
  const ADJACENT = {
    q: ["w", "a", "s"],
    w: ["q", "e", "a", "s", "d"],
    e: ["w", "r", "s", "d", "f"],
    r: ["e", "t", "d", "f", "g"],
    t: ["r", "y", "f", "g", "h"],
    y: ["t", "u", "g", "h", "j"],
    u: ["y", "i", "h", "j", "k"],
    i: ["u", "o", "j", "k", "l"],
    o: ["i", "p", "k", "l"],
    p: ["o", "l"],
    a: ["q", "w", "s", "z", "x"],
    s: ["q", "w", "e", "d", "z", "x", "c"],
    d: ["w", "e", "r", "f", "x", "c", "v"],
    f: ["e", "r", "t", "g", "c", "v", "b"],
    g: ["r", "t", "y", "h", "v", "b", "n"],
    h: ["t", "y", "u", "j", "b", "n", "m"],
    j: ["y", "u", "i", "k", "n", "m"],
    k: ["u", "i", "o", "l", "m"],
    l: ["i", "o", "p"],
    z: ["a", "s", "x"],
    x: ["z", "s", "d", "c"],
    c: ["x", "d", "f", "v"],
    v: ["c", "f", "g", "b"],
    b: ["v", "g", "h", "n"],
    n: ["b", "h", "j", "m"],
    m: ["n", "h", "j", "k"]
  };

  // ─────────────────────────────────────────────────────────────────────
  //  Realistic key→code/keyCode table (for KeyboardEvent construction)
  // ─────────────────────────────────────────────────────────────────────
  const KEY_INFO = {
    " ":  { key: " ",   code: "Space",  keyCode: 32,  which: 32,  location: 0 },
    a:  { key: "a",   code: "KeyA",   keyCode: 65,  which: 65,  location: 0 },
    b:  { key: "b",   code: "KeyB",   keyCode: 66,  which: 66,  location: 0 },
    c:  { key: "c",   code: "KeyC",   keyCode: 67,  which: 67,  location: 0 },
    d:  { key: "d",   code: "KeyD",   keyCode: 68,  which: 68,  location: 0 },
    e:  { key: "e",   code: "KeyE",   keyCode: 69,  which: 69,  location: 0 },
    f:  { key: "f",   code: "KeyF",   keyCode: 70,  which: 70,  location: 0 },
    g:  { key: "g",   code: "KeyG",   keyCode: 71,  which: 71,  location: 0 },
    h:  { key: "h",   code: "KeyH",   keyCode: 72,  which: 72,  location: 0 },
    i:  { key: "i",   code: "KeyI",   keyCode: 73,  which: 73,  location: 0 },
    j:  { key: "j",   code: "KeyJ",   keyCode: 74,  which: 74,  location: 0 },
    k:  { key: "k",   code: "KeyK",   keyCode: 75,  which: 75,  location: 0 },
    l:  { key: "l",   code: "KeyL",   keyCode: 76,  which: 76,  location: 0 },
    m:  { key: "m",   code: "KeyM",   keyCode: 77,  which: 77,  location: 0 },
    n:  { key: "n",   code: "KeyN",   keyCode: 78,  which: 78,  location: 0 },
    o:  { key: "o",   code: "KeyO",   keyCode: 79,  which: 79,  location: 0 },
    p:  { key: "p",   code: "KeyP",   keyCode: 80,  which: 80,  location: 0 },
    q:  { key: "q",   code: "KeyQ",   keyCode: 81,  which: 81,  location: 0 },
    r:  { key: "r",   code: "KeyR",   keyCode: 82,  which: 82,  location: 0 },
    s:  { key: "s",   code: "KeyS",   keyCode: 83,  which: 83,  location: 0 },
    t:  { key: "t",   code: "KeyT",   keyCode: 84,  which: 84,  location: 0 },
    u:  { key: "u",   code: "KeyU",   keyCode: 85,  which: 85,  location: 0 },
    v:  { key: "v",   code: "KeyV",   keyCode: 86,  which: 86,  location: 0 },
    w:  { key: "w",   code: "KeyW",   keyCode: 87,  which: 87,  location: 0 },
    x:  { key: "x",   code: "KeyX",   keyCode: 88,  which: 88,  location: 0 },
    y:  { key: "y",   code: "KeyY",   keyCode: 89,  which: 89,  location: 0 },
    z:  { key: "z",   code: "KeyZ",   keyCode: 90,  which: 90,  location: 0 },
    ",": { key: ",",   code: "Comma",  keyCode: 188, which: 188, location: 0 },
    ".": { key: ".",   code: "Period", keyCode: 190, which: 190, location: 0 }
  };

  // ─────────────────────────────────────────────────────────────────────
  //  Closure-local state (no window pollution)
  // ─────────────────────────────────────────────────────────────────────
  const state = {
    enabled: true,
    autoNitro: false,
    appNode: null,
    lesson: null,
    handlerInjected: false,
    queue: [],
    queueTimer: null,
    injecting: false,
    lastInjectAt: 0,
    injectedNitroThisRace: false,
    scheduledNitroAt: null,
    burstRemaining: 5
  };

  // ─────────────────────────────────────────────────────────────────────
  //  Utility
  // ─────────────────────────────────────────────────────────────────────
  function rand(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
  function randf() { return Math.random(); }
  function chance(p) { return Math.random() < p; }

  // Safe wrapper around the React keyHandler — survives throws after race-end
  // when the original handler may reference a now-detached node.
  function safeCallOriginal(original, eventType, keyEvent) {
    try { return original(eventType, keyEvent); }
    catch (_) { /* race-end or unmounted node */ }
  }

  // ─────────────────────────────────────────────────────────────────────
  //  Synthetic-realistic KeyboardEvent builder
  //  (Synthetic events are isTrusted:false by default; no need to set it.)
  // ─────────────────────────────────────────────────────────────────────
  function buildKeyEvent(char) {
    const info = KEY_INFO[char] || KEY_INFO[char.toLowerCase && char.toLowerCase()];
    const props = {
      key: char,
      bubbles: true,
      cancelable: true,
      isComposing: false
    };
    if (info) {
      props.code = info.code;
      props.keyCode = info.keyCode;
      props.which = info.which;
      props.location = info.location || 0;
    }
    return new KeyboardEvent("keypress", props);
  }

  // ─────────────────────────────────────────────────────────────────────
  //  Is the user's typed key adjacent to the correct key?
  //  Returns false for unmapped characters or if the typed key matches.
  // ─────────────────────────────────────────────────────────────────────
  function isAdjacentTypo(typed, correct) {
    if (!typed || !correct || typed === correct) return false;
    const lc = correct.toLowerCase();
    const list = ADJACENT[lc];
    if (!list || list.length === 0) return false;
    return list.indexOf(typed.toLowerCase()) >= 0;
  }

  // For the small "fumble" case: determine whether a within-fumbleBound
  // alphabetic offset from `correct` exists that is NOT the user's typed
  // char. Returns true if such a fumble is plausible — used as a permissive
  // gate so fatigued humans' 2-key-off errors are allowed through cleanly
  // (real humans occasionally misfire further than 1-key off).
  function fumblePossible(typed, correct) {
    if (!correct) return false;
    const c = correct.toLowerCase();
    const t = (typed || "").toLowerCase();
    if (c === t) return false;
    const idx = c.charCodeAt(0) - 97;
    if (idx < 0 || idx > 25) return false;
    for (let off = 1; off <= CONFIG.fumbleBoundForVisible; off++) {
      for (let dir = -1; dir <= 1; dir += 2) {
        const candIdx = idx + off * dir;
        if (candIdx >= 0 && candIdx <= 25) {
          const cand = String.fromCharCode(97 + candIdx);
          if (cand !== t) return true;
        }
      }
    }
    return false;
  }

  // ─────────────────────────────────────────────────────────────────────
  //  Decide: should we let the user's wrong key pass through as a visible
  //  mistake? Or correct it silently?
  //  Gating: even when rate says "fire a mistake", we only do so if the
  //  user's actual wrong key is ADJACENT to the correct key. This makes
  //  visible errors look like real typist slip-ups, not bot artifacts.
  // ─────────────────────────────────────────────────────────────────────
  function shouldLetMistakeThrough(typedChar, correctChar, idx) {
    if (!state.lesson) return false;
    if (idx < 3 || idx > state.lesson.length - 3) return false;
    if (correctChar === " ") return false;  // never visibly typo a space

    if (CONFIG.requireAdjacentForVisible
        && !isAdjacentTypo(typedChar, correctChar)
        && !(chance(CONFIG.fumbleMistakeChance) && fumblePossible(typedChar, correctChar))) {
      return false;
    }

    let rate = CONFIG.baseMistakeRate;
    const prev = state.lesson[idx - 1];
    const next = state.lesson[idx + 1];

    if (prev === " ") rate *= 1.45;   // first letter of a word
    if (next === " ") rate *= 1.10;   // last letter of a word

    const progress = idx / state.lesson.length;
    if (progress > 0.7) {
      rate *= 1 + ((progress - 0.7) / 0.3) * 0.7;  // ramp up to 1.7x
    }

    const home = "asdfghjkl";
    if (home.indexOf(correctChar.toLowerCase()) >= 0) rate *= CONFIG.homeRowBoost;

    return chance(Math.min(0.20, rate));
  }

  // ─────────────────────────────────────────────────────────────────────
  //  React internals: walk fiber to find the race component
  // ─────────────────────────────────────────────────────────────────────
  function getAppNode() {
    if (state.appNode && state.appNode.props && state.appNode.props.lessonContent
        && state.appNode.props.lessonContent === state.lesson
        && state.handlerInjected) {
      return state.appNode;
    }

    const container = document.querySelector("div.dash-copyContainer");
    if (!container) return null;

    try {
      const fiberKey = Object.keys(container).find(function (k) {
        return k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$");
      });
      if (fiberKey) {
        let fiber = container[fiberKey];
        let steps = 0;
        while (fiber && steps < 60) {
          steps++;
          if (fiber.stateNode && fiber.stateNode.props && fiber.stateNode.props.lessonContent) {
            return fiber.stateNode;
          }
          fiber = fiber.return;
        }
      }
    } catch (_) {}

    try {
      const vals = Object.values(container);
      const v1 = vals[1];
      if (v1 && v1.children && v1.children._owner) {
        const node = v1.children._owner.stateNode;
        if (node && node.props && node.props.lessonContent) return node;
      }
    } catch (_) {}

    return null;
  }

  function detectText() {
    const node = getAppNode();
    if (!node || !node.props || !node.props.lessonContent) return null;
    return node.props.lessonContent;
  }

  // ─────────────────────────────────────────────────────────────────────
  //  Per-character pacing model — realistic intervals
  // ─────────────────────────────────────────────────────────────────────
  function getPacingMs(idx, prevWasSpace, nextIsSpace) {
    let ms = CONFIG.baseMinIntervalMs;
    // Add uniform random jitter — humans don't have Gaussian timing
    ms += randf() * CONFIG.jitterMs;

    if (prevWasSpace || nextIsSpace) {
      if (chance(CONFIG.wordPauseProb)) ms += rand(CONFIG.wordPauseMin, CONFIG.wordPauseMax);
    }

    state.burstRemaining--;
    if (state.burstRemaining <= 0) {
      if (chance(CONFIG.burstPauseProb)) ms += rand(CONFIG.burstPauseMin, CONFIG.burstPauseMax);
      state.burstRemaining = rand(CONFIG.burstLengthMin, CONFIG.burstLengthMax);
    }

    const lesson = state.lesson || [];
    const progress = lesson.length ? idx / lesson.length : 0;
    if (progress > CONFIG.finishSlowdownStart) {
      const ratio = (progress - CONFIG.finishSlowdownStart) / (1 - CONFIG.finishSlowdownStart);
      ms *= CONFIG.finishSlowdownBase + ratio * CONFIG.finishSlowdownRamp;
    }

    return Math.round(ms);
  }

  // ─────────────────────────────────────────────────────────────────────
  //  Queue scheduler — paces synthetic handleKeyPress calls
  // ─────────────────────────────────────────────────────────────────────
  function flushQueue() {
    if (state.queue.length === 0) return;
    if (state.injecting) return;
    if (!state.enabled || !state.appNode || !state.lesson) {
      state.queue = [];
      return;
    }

    state.injecting = true;

    // Queue overflow protection — drop oldest, inject aggressively
    let overdrive = false;
    if (state.queue.length >= CONFIG.queueHardLimit) {
      while (state.queue.length > CONFIG.queueSoftLimit) state.queue.shift();
      overdrive = true;
    }

    const item = state.queue.shift();
    const idx = item.idx + 1;
    const prevWasSpace = state.lesson[item.idx] === " " || state.lesson[item.idx] === undefined;
    const nextIsSpace = state.lesson[idx] === " ";

    let delay;
    if (overdrive) {
      delay = CONFIG.hardOverdriveMs;
    } else {
      const target = getPacingMs(idx, prevWasSpace, nextIsSpace);
      const elapsed = performance.now() - state.lastInjectAt;
      delay = Math.max(0, target - elapsed);
    }

    state.queueTimer = setTimeout(function () {
      state.queueTimer = null;
      if (!state.enabled || !state.appNode || !state.lesson) {
        state.injecting = false;
        state.queue = [];
        return;
      }
      try {
        const ev = buildKeyEvent(item.char);
        state.appNode.handleKeyPress("character", ev);
      } catch (_) {}
      state.lastInjectAt = performance.now();
      state.injecting = false;
      if (state.queue.length > 0) flushQueue();
    }, delay);
  }

  function scheduleCorrection(char, idx) {
    state.queue.push({ char: char, idx: idx });
    if (!state.injecting && !state.queueTimer) flushQueue();
  }

  // ─────────────────────────────────────────────────────────────────────
  //  Replace React keyHandler
  // ─────────────────────────────────────────────────────────────────────
  function injectHandler() {
    const node = getAppNode();
    if (!node || !node.props || !node.props.lessonContent) return false;
    if (!node.input || typeof node.input.keyHandler !== "function") return false;

    // Already wrapped and matching — keep it
    if (state.handlerInjected
        && state.appNode === node
        && node.input.keyHandler && node.input.keyHandler.__ntStealth) {
      return true;
    }

    // Pull the real original
    let original = node.input.keyHandler;
    if (original.__ntStealth) original = original.__inner;

    const handler = function (eventType, keyEvent) {
      if (!state.enabled) return safeCallOriginal(original, eventType, keyEvent);
      if (eventType !== "character") return safeCallOriginal(original, eventType, keyEvent);
      if (!state.lesson || !state.appNode) return safeCallOriginal(original, eventType, keyEvent);

      const idx = state.appNode.typedIndex;
      const correctChar = state.lesson[idx];

      if (!correctChar) return safeCallOriginal(original, eventType, keyEvent);

      const typedKey = keyEvent && typeof keyEvent.key === "string" ? keyEvent.key : "";
      const userWasCorrect = typedKey === correctChar;

      if (userWasCorrect) {
        // User typed the right thing — let it through (trusted and clean)
        return safeCallOriginal(original, eventType, keyEvent);
      }

      // User typed wrong. If it looks like a real adjacent-key typo AND the
      // mistake rate says one should appear, let it through visibly —
      // otherwise silently correct.
      const visibleMistake = shouldLetMistakeThrough(typedKey, correctChar, idx);

      if (visibleMistake) {
        // Pass user's wrong key via original — will register as a visible
        // race error in the log (looks human; retains user-trusted event).
        return safeCallOriginal(original, eventType, keyEvent);
      }

      // Silent correction: queue a paced synthetic handleKeyPress
      scheduleCorrection(correctChar, idx);
      return; // do NOT call original
    };

    handler.__ntStealth = 1;
    handler.__inner = original;

    try {
      node.input.keyHandler = handler;
    } catch (_) { return false; }

    state.appNode = node;
    state.lesson = node.props.lessonContent;
    state.handlerInjected = true;
    state.injectedNitroThisRace = false;
    state.scheduledNitroAt = CONFIG.nitroProgressMin + randf() * (CONFIG.nitroProgressMax - CONFIG.nitroProgressMin);
    state.burstRemaining = rand(CONFIG.burstLengthMin, CONFIG.burstLengthMax);
    state.queue = [];
    state.queueTimer = null;
    state.injecting = false;
    state.lastInjectAt = performance.now();

    return true;
  }

  // ─────────────────────────────────────────────────────────────────────
  //  Auto-Nitro — single shot per race at randomized progress
  // ─────────────────────────────────────────────────────────────────────
  function maybeNitro() {
    if (!state.autoNitro || !state.enabled) return;
    if (state.injectedNitroThisRace) return;
    if (!CONFIG.nitroPerRace) return;
    if (!state.appNode || !state.lesson) return;
    if (state.scheduledNitroAt == null) return;

    const idx = state.appNode.typedIndex || 0;
    const progress = state.lesson.length ? idx / state.lesson.length : 0;

    if (progress < state.scheduledNitroAt) return;
    if (progress > state.scheduledNitroAt + 0.18) {
      // Past window — give up; never fire late
      state.injectedNitroThisRace = true;
      return;
    }

    try {
      const evDown = new KeyboardEvent("keydown", {
        key: "e", code: "KeyE", keyCode: 69, which: 69,
        location: 0, isComposing: false, bubbles: true
      });
      const evPress = new KeyboardEvent("keypress", {
        key: "e", code: "KeyE", keyCode: 69, which: 69,
        location: 0, isComposing: false, bubbles: true
      });
      // Nitro Type's nitro listener lives on either window or document;
      // dispatch on both so the keypress is caught regardless.
      window.dispatchEvent(evDown);
      window.dispatchEvent(evPress);
      document.dispatchEvent(evDown);
      document.dispatchEvent(evPress);
    } catch (_) {}

    state.injectedNitroThisRace = true;
  }

  // ─────────────────────────────────────────────────────────────────────
  //  Race lifecycle polling
  // ─────────────────────────────────────────────────────────────────────
  let lastText = "";
  setInterval(function () {
    if (!state.enabled) return;
    const newText = detectText();
    if (newText && newText !== lastText) {
      lastText = newText;
      // New race / new lesson
      state.appNode = null;
      state.handlerInjected = false;
      state.lesson = null;
      state.queue = [];
      if (state.queueTimer) { clearTimeout(state.queueTimer); state.queueTimer = null; }
      state.injecting = false;
      state.lastInjectAt = performance.now();
      state.injectedNitroThisRace = false;
      injectHandler();
    } else if (!newText && lastText) {
      lastText = "";
      state.queue = [];
      if (state.queueTimer) { clearTimeout(state.queueTimer); state.queueTimer = null; }
      state.handlerInjected = false;
      state.appNode = null;
      state.lesson = null;
      state.injecting = false;
    }
    maybeNitro();
  }, 350);

  // ─────────────────────────────────────────────────────────────────────
  //  Shortcuts — silent (no overlay)
  // ─────────────────────────────────────────────────────────────────────
  document.addEventListener("keydown", function (e) {
    if (e.key === "F2") {
      e.preventDefault();
      state.enabled = !state.enabled;
      if (!state.enabled) {
        state.queue = [];
        if (state.queueTimer) { clearTimeout(state.queueTimer); state.queueTimer = null; }
        state.injecting = false;
      }
    }
    if (e.key === "F3") {
      e.preventDefault();
      state.autoNitro = !state.autoNitro;
      if (state.autoNitro) {
        // Schedule for next race
        state.injectedNitroThisRace = false;
      }
    }
  }, true);

  // ─────────────────────────────────────────────────────────────────────
  //  Init
  // ─────────────────────────────────────────────────────────────────────
  const initialText = detectText();
  if (initialText) {
    state.lesson = initialText;
    injectHandler();
  }
})();
