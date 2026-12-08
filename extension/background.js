const ALLOWED_COOKIE_NAMES = new Set([
  "auth_token",
  "ct0",
  "twid",
  "kdt",
  "att",
  "personalization_id",
  "guest_id",
]);

function formatPlaywrightCookies(rawCookies) {
  const seen = new Set();
  const result = [];
  for (const c of rawCookies) {
    if (!c || !ALLOWED_COOKIE_NAMES.has(c.name) || !c.value) continue;
    const domain = c.domain && c.domain.includes("twitter.com") ? ".twitter.com" : ".x.com";
    const key = `${c.name}:${domain}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      name: c.name,
      value: c.value,
      domain,
      path: c.path || "/",
      httpOnly: Boolean(c.httpOnly),
      secure: c.secure !== false,
      sameSite: c.sameSite === "no_restriction" ? "None" : "Lax",
    });
  }
  return result;
}

async function getSanitizedXCookies() {
  const [xCookies, twCookies] = await Promise.all([
    chrome.cookies.getAll({ domain: "x.com" }),
    chrome.cookies.getAll({ domain: "twitter.com" }),
  ]);
  const cookies = formatPlaywrightCookies([...xCookies, ...twCookies]);
  const hasAuthToken = cookies.some((c) => c.name === "auth_token" && String(c.value).trim().length > 0);
  return { cookies, hasAuthToken };
}

async function connectWithAutoClosingPopup() {
  const existing = await getSanitizedXCookies();
  if (existing.hasAuthToken) {
    return { ok: true, cookies: existing.cookies, alreadyLoggedIn: true };
  }

  const win = await chrome.windows.create({
    url: "https://x.com/i/flow/login",
    type: "popup",
    width: 520,
    height: 700,
    focused: true,
  });

  return new Promise((resolve) => {
    let settled = false;
    let settleTimer = null;

    const cleanup = () => {
      if (settleTimer) clearTimeout(settleTimer);
      clearTimeout(hardTimeout);
      chrome.cookies.onChanged.removeListener(onCookieChanged);
      chrome.windows.onRemoved.removeListener(onWindowRemoved);
    };

    const finish = async (payload) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (win && win.id) {
        try {
          await chrome.windows.remove(win.id);
        } catch {
          // Window may already be closed
        }
      }
      resolve(payload);
    };

    const tryCompleteLogin = async () => {
      if (settled) return;
      try {
        const current = await getSanitizedXCookies();
        if (current.hasAuthToken) {
          await finish({ ok: true, cookies: current.cookies, alreadyLoggedIn: false });
        }
      } catch {
        // Ignore transient cookie read errors while login settles
      }
    };

    const onCookieChanged = (changeInfo) => {
      if (settled || changeInfo.removed) return;
      const cookie = changeInfo.cookie;
      if (!cookie) return;
      const domain = (cookie.domain || "").toLowerCase();
      if (!domain.includes("x.com") && !domain.includes("twitter.com")) return;

      if (cookie.name === "auth_token" || cookie.name === "ct0") {
        if (settleTimer) clearTimeout(settleTimer);
        // Wait 900ms so both auth_token and ct0 finish writing after login redirect
        settleTimer = setTimeout(() => {
          void tryCompleteLogin();
        }, 900);
      }
    };

    const onWindowRemoved = (windowId) => {
      if (win && windowId === win.id && !settled) {
        settled = true;
        cleanup();
        void getSanitizedXCookies().then((current) => {
          if (current.hasAuthToken) {
            resolve({ ok: true, cookies: current.cookies, alreadyLoggedIn: false });
          } else {
            resolve({
              ok: false,
              cancelled: true,
              error: "Sign-in window closed before X login completed.",
            });
          }
        });
      }
    };

    const hardTimeout = setTimeout(() => {
      void finish({
        ok: false,
        error: "Timed out waiting for X sign-in. Please try again.",
      });
    }, 180000);

    chrome.cookies.onChanged.addListener(onCookieChanged);
    chrome.windows.onRemoved.addListener(onWindowRemoved);
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;

  if (message.action === "CHECK_X_COOKIES") {
    void getSanitizedXCookies()
      .then((res) => sendResponse({ ok: true, hasAuthToken: res.hasAuthToken }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Failed to read cookies." }));
    return true;
  }

  if (message.action === "CONNECT_X") {
    void connectWithAutoClosingPopup()
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || "Could not connect X session." })
      );
    return true;
  }

  return false;
});
