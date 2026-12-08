(() => {
  const EXT_VERSION = "1.0.0";

  try {
    document.documentElement.dataset.swarmxExtension = EXT_VERSION;
    window.dispatchEvent(
      new CustomEvent("swarmx-extension-ready", { detail: { version: EXT_VERSION } })
    );
  } catch {
    // Ignore DOM timing errors
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.type !== "SWARMX_CONNECT_REQUEST") return;

    const requestId = data.requestId;
    chrome.runtime.sendMessage({ action: "CONNECT_X" }, (response) => {
      const runtimeErr = chrome.runtime.lastError;
      window.postMessage(
        {
          type: "SWARMX_CONNECT_RESPONSE",
          requestId,
          ...(runtimeErr
            ? { ok: false, error: runtimeErr.message || "Extension communication failed." }
            : response || { ok: false, error: "No response from SwarmX Connect extension." }),
        },
        window.location.origin
      );
    });
  });
})();
