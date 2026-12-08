chrome.runtime.sendMessage({ action: "CHECK_X_COOKIES" }, (res) => {
  const dot = document.getElementById("dot");
  const text = document.getElementById("status-text");
  if (!dot || !text) return;

  if (res && res.ok && res.hasAuthToken) {
    dot.classList.add("ok");
    text.textContent = "X session detected in Chrome";
  } else {
    text.textContent = "Not signed into X yet in Chrome";
  }
});
