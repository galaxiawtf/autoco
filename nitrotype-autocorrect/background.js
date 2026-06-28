// Background — uses only file-based executeScript (no inline funcs, CSP-safe)

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "detectText" || msg.action === "injectHandler") {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      if (!tabs[0]) { sendResponse({}); return; }
      const tabId = tabs[0].id;

      const file = msg.action === "detectText" ? "detect.js" : "inject.js";

      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          files: [file],
          world: "MAIN"
        });
        sendResponse(results[0]?.result || {});
      } catch (e) {
        sendResponse({ error: e.message });
      }
    });
    return true;
  }
});
