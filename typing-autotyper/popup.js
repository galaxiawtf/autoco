// Popup script — bridges UI to content script

const btnToggle = document.getElementById("btn-toggle");
const statusBadge = document.getElementById("status");
const infoEl = document.getElementById("info");
const progressEl = document.getElementById("progress");
const progressFill = document.getElementById("progress-fill");
const progressText = document.getElementById("progress-text");
const previewEl = document.getElementById("preview");
const previewText = document.getElementById("preview-text");

function sendToContent(msg) {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs[0]) { resolve(null); return; }
      chrome.tabs.sendMessage(tabs[0].id, msg, (resp) => {
        resolve(chrome.runtime.lastError ? null : resp);
      });
    });
  });
}

function updateUI(state) {
  if (!state) {
    infoEl.textContent = "Could not connect. Make sure you're on typing.com.";
    return;
  }

  if (state.enabled) {
    statusBadge.textContent = "ON";
    statusBadge.className = "status-badge status-on";
    btnToggle.textContent = "Disable";
    infoEl.textContent = "Press any key — it auto-corrects to the right character";

    if (state.targetLength > 0) {
      progressEl.style.display = "block";
      previewEl.style.display = "block";
      const pct = Math.min(100, Math.round((state.currentPosition / state.targetLength) * 100));
      progressFill.style.width = pct + "%";
      progressText.textContent = `${state.currentPosition} / ${state.targetLength}`;
    }
  } else {
    statusBadge.textContent = "OFF";
    statusBadge.className = "status-badge status-off";
    btnToggle.textContent = "Enable";
    infoEl.textContent = "Press any key — it auto-corrects to the right character. Mash away!";
    progressEl.style.display = "none";
    previewEl.style.display = "none";
  }
}

btnToggle.addEventListener("click", async () => {
  const resp = await sendToContent({ action: "toggle" });
  updateUI(resp);
});

// Initial state
sendToContent({ action: "getStatus" }).then(updateUI);
