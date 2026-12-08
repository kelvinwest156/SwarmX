export interface ExtensionCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: string;
}

export interface ExtensionConnectResult {
  ok: boolean;
  cookies?: ExtensionCookie[];
  alreadyLoggedIn?: boolean;
  cancelled?: boolean;
  error?: string;
}

export function isSwarmXExtensionInstalled(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.documentElement?.dataset?.swarmxExtension);
}

export function subscribeSwarmXExtension(onReady: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  if (isSwarmXExtensionInstalled()) {
    onReady();
  }
  const handler = () => onReady();
  window.addEventListener("swarmx-extension-ready", handler);
  return () => window.removeEventListener("swarmx-extension-ready", handler);
}

export function connectViaSwarmXExtension(): Promise<ExtensionConnectResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({ ok: false, error: "Browser environment unavailable." });
  }
  if (!isSwarmXExtensionInstalled()) {
    return Promise.resolve({
      ok: false,
      error: "SwarmX Connect extension is not installed in this browser.",
    });
  }

  return new Promise((resolve) => {
    const requestId = `swarmx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let done = false;

    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.type !== "SWARMX_CONNECT_RESPONSE" || data.requestId !== requestId) return;
      if (done) return;
      done = true;
      cleanup();
      resolve({
        ok: Boolean(data.ok),
        cookies: Array.isArray(data.cookies) ? data.cookies : undefined,
        alreadyLoggedIn: Boolean(data.alreadyLoggedIn),
        cancelled: Boolean(data.cancelled),
        error: typeof data.error === "string" ? data.error : undefined,
      });
    };

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve({
        ok: false,
        error: "Timed out waiting for SwarmX Connect extension response.",
      });
    }, 185000);

    window.addEventListener("message", onMessage);
    window.postMessage(
      { type: "SWARMX_CONNECT_REQUEST", requestId },
      window.location.origin
    );
  });
}
