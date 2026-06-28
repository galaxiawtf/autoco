// Background service worker — keyboard shortcuts + message relay

chrome.commands.onCommand.addListener((command) => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0]) return;
    if (command === "toggle-autotyper") {
      chrome.tabs.sendMessage(tabs[0].id, { action: "toggle" });
    } else if (command === "toggle-overlay") {
      chrome.tabs.sendMessage(tabs[0].id, { action: "toggleOverlay" });
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "toggle" || msg.action === "getStatus" || msg.action === "toggleOverlay") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, msg, (resp) => {
          sendResponse(chrome.runtime.lastError ? null : resp);
        });
      } else {
        sendResponse(null);
      }
    });
    return true;
  }
});
