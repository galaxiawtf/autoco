# Typing.com AutoTyper Extension

A Chrome extension that automatically types the correct text on typing.com tests.

## Installation

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top right)
3. Click **Load unpacked**
4. Select the `typing-autotyper` folder
5. The extension icon appears in your toolbar

## Usage

### Method 1: Floating overlay
1. Go to `typing.com/student/tests` (or any test page)
2. Click the **AutoTyper** overlay in the bottom-right corner
3. Click **Enable** to arm it
4. Start a typing test on the site
5. Click **Type Now** — it auto-types the detected text

### Method 2: Popup
1. Click the extension icon in the toolbar
2. Click **Enable**, then **Type Now**

### Method 3: Keyboard shortcuts
- `Ctrl+Shift+Y` — Toggle enable/disable
- `Ctrl+Shift+U` — Start typing now

## Typing Modes

| Mode | Speed | Description |
|------|-------|-------------|
| **Instant** | 0ms | Types everything immediately (fastest) |
| **Fast** | 15ms | Near-instant with minimal delay (default) |
| **Human-like** | 30-120ms | Random delays, slower on spaces/punctuation |

## How It Works

1. **Text Detection** — Scans the page for the target text using multiple strategies:
   - Known CSS selectors (`.lesson-text`, `.typing-text`, etc.)
   - Untyped character spans
   - Container text extraction
   - Visual position heuristics

2. **Input Simulation** — Uses two methods simultaneously:
   - Direct value manipulation (`InputEvent` + native setter)
   - Full keyboard event simulation (`keydown` → `keypress` → `input` → `keyup`)
   - This dual approach ensures compatibility with different site implementations

## Notes

- The extension only activates on `*.typing.com` pages
- If text isn't detected, start the test first, then click "Type Now"
- The overlay is draggable — move it anywhere on screen
