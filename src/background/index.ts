import { generatePacScript, proxyNeedsBridge } from '../shared/pacGenerator';
import { loadAppState, updateAppState } from '../shared/storage';
import type {
  AppState,
  BridgeStatus,
  ProxyCheckResult,
  ProxyProfile,
  RuntimeMessage,
  RuntimeStatusResponse,
} from '../shared/types';

const NATIVE_HOST_NAME = 'com.proxyex.bridge';

interface NativeResponseMsg {
  id: string;
  ok: boolean;
  port?: number;
  version?: string;
  probe?: {
    ip: string;
    countryCode?: string;
    isp?: string;
    pingMs: number;
  };
  error?: string;
}

let nativePort: chrome.runtime.Port | null = null;
let bridgeStatus: BridgeStatus = { connected: false };
let reqSeq = 0;

const pendingNativeRequests = new Map<
  string,
  { resolve: (msg: NativeResponseMsg) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
>();

// Active standalone PAC probe map (used only if Rust bridge is not installed)
const activeStandaloneProbes: Record<string, ProxyProfile> = {};

// Retry guard for HTTP/HTTPS onAuthRequired (prevents infinite 407 loops)
const authAttemptCounts = new Map<string, number>();

function ensureNativeBridge(): Promise<BridgeStatus> {
  if (nativePort && bridgeStatus.connected && bridgeStatus.port) {
    return Promise.resolve(bridgeStatus);
  }

  return new Promise((resolve) => {
    try {
      if (nativePort) {
        try {
          nativePort.disconnect();
        } catch {
          // ignore
        }
        nativePort = null;
      }

      const port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
      nativePort = port;

      port.onMessage.addListener((msg: NativeResponseMsg) => {
        const pending = pendingNativeRequests.get(msg.id);
        if (pending) {
          clearTimeout(pending.timer);
          pendingNativeRequests.delete(msg.id);
          pending.resolve(msg);
        }
      });

      port.onDisconnect.addListener(() => {
        const errMsg = chrome.runtime.lastError?.message ?? 'Helper disconnected';
        nativePort = null;
        bridgeStatus = { connected: false, error: errMsg };
        for (const [, pending] of pendingNativeRequests) {
          clearTimeout(pending.timer);
          pending.reject(new Error(errMsg));
        }
        pendingNativeRequests.clear();
      });

      sendNativeRequest('PING_BRIDGE')
        .then((res) => {
          if (res.ok && res.port) {
            bridgeStatus = {
              connected: true,
              port: res.port,
              version: res.version,
            };
          } else {
            bridgeStatus = { connected: false, error: res.error ?? 'Bridge ping failed' };
          }
          resolve(bridgeStatus);
        })
        .catch((err: Error) => {
          bridgeStatus = { connected: false, error: err.message };
          resolve(bridgeStatus);
        });
    } catch (err) {
      bridgeStatus = {
        connected: false,
        error: err instanceof Error ? err.message : 'Native helper not installed',
      };
      resolve(bridgeStatus);
    }
  });
}

function sendNativeRequest(
  action: string,
  proxy?: ProxyProfile,
  timeoutMs = 10_000
): Promise<NativeResponseMsg> {
  return new Promise((resolve, reject) => {
    if (!nativePort) {
      reject(new Error('Rust helper is not connected'));
      return;
    }

    const id = `req_${++reqSeq}_${Date.now()}`;
    const timer = setTimeout(() => {
      pendingNativeRequests.delete(id);
      reject(new Error('Helper request timed out'));
    }, timeoutMs);

    pendingNativeRequests.set(id, { resolve, reject, timer });

    const payload = {
      id,
      action,
      proxy: proxy
        ? {
            protocol: proxy.protocol,
            host: proxy.host,
            port: proxy.port,
            username: proxy.auth?.username || undefined,
            password: proxy.auth?.password || undefined,
          }
        : undefined,
    };

    try {
      nativePort.postMessage(payload);
    } catch (err) {
      clearTimeout(timer);
      pendingNativeRequests.delete(id);
      reject(err instanceof Error ? err : new Error('Failed to send message to helper'));
    }
  });
}

async function updateBadge(state: AppState): Promise<void> {
  const active = state.activeProxyId
    ? state.proxies.find((p) => p.id === state.activeProxyId)
    : null;

  // Always keep badge text empty — use the subtle dot icon instead of "ON" text
  await chrome.action.setBadgeText({ text: '' });

  if (active) {
    await chrome.action.setIcon({
      path: {
        16: 'icons/icon16-on.png',
        32: 'icons/icon32-on.png',
        48: 'icons/icon48-on.png',
        128: 'icons/icon128-on.png',
      },
    });
    await chrome.action.setTitle({
      title: `ProxyEx — Connected to ${active.name} (${active.protocol.toUpperCase()})`,
    });
  } else {
    await chrome.action.setIcon({
      path: {
        16: 'icons/icon16.png',
        32: 'icons/icon32.png',
        48: 'icons/icon48.png',
        128: 'icons/icon128.png',
      },
    });
    await chrome.action.setTitle({ title: 'ProxyEx — Direct (Off)' });
  }
}

async function applyWebRtcPolicy(active: boolean, blockWebRtcLeak: boolean): Promise<void> {
  if (!chrome.privacy?.network?.webRTCIPHandlingPolicy) return;
  try {
    if (active && blockWebRtcLeak) {
      await chrome.privacy.network.webRTCIPHandlingPolicy.set({
        value: 'disable_non_proxied_udp',
        scope: 'regular',
      });
    } else {
      await chrome.privacy.network.webRTCIPHandlingPolicy.clear({
        scope: 'regular',
      });
    }
  } catch {
    // Ignore if another extension controls WebRTC policy
  }
}

async function applyProxySettings(state?: AppState): Promise<{ ok: boolean; error?: string }> {
  const current = state ?? (await loadAppState());
  const activeProxy = current.activeProxyId
    ? current.proxies.find((p) => p.id === current.activeProxyId) ?? null
    : null;

  const hasStandaloneProbes = Object.keys(activeStandaloneProbes).length > 0;

  if (!activeProxy && !hasStandaloneProbes) {
    if (bridgeStatus.connected) {
      sendNativeRequest('CLEAR_UPSTREAM').catch(() => {});
    }
    await chrome.proxy.settings.clear({ scope: 'regular' });
    await applyWebRtcPolicy(false, current.blockWebRtcLeak);
    await updateBadge(current);
    return { ok: true };
  }

  let effectiveBridgePort: number | undefined;

  if (activeProxy && proxyNeedsBridge(activeProxy)) {
    const status = await ensureNativeBridge();
    if (!status.connected || !status.port) {
      await updateBadge({ ...current, activeProxyId: null });
      return {
        ok: false,
        error:
          'Authenticated SOCKS5 requires the local Rust helper. Run scripts/install-bridge.ps1 once to enable it.',
      };
    }

    const res = await sendNativeRequest('SET_UPSTREAM', activeProxy);
    if (!res.ok) {
      return { ok: false, error: res.error ?? 'Failed to configure Rust helper' };
    }
    effectiveBridgePort = status.port;
  }

  const pacScript = generatePacScript(current, {
    bridgePort: effectiveBridgePort,
    probes: hasStandaloneProbes ? activeStandaloneProbes : undefined,
  });

  await chrome.proxy.settings.set({
    value: {
      mode: 'pac_script',
      pacScript: { data: pacScript },
    },
    scope: 'regular',
  });

  await applyWebRtcPolicy(Boolean(activeProxy), current.blockWebRtcLeak);
  await updateBadge(current);
  return { ok: true };
}

async function saveProxyCheck(proxyId: string, result: ProxyCheckResult): Promise<void> {
  await updateAppState((state) => ({
    ...state,
    proxies: state.proxies.map((p) =>
      p.id === proxyId ? { ...p, lastCheck: result } : p
    ),
  }));
}

async function probeViaStandalonePac(proxy: ProxyProfile): Promise<ProxyCheckResult> {
  if (proxyNeedsBridge(proxy)) {
    return {
      status: 'error',
      checkedAt: Date.now(),
      error: 'Install Rust helper (install-bridge.ps1) to test authenticated SOCKS5',
    };
  }

  const probeId = `${proxy.id}_${Date.now()}`;
  activeStandaloneProbes[probeId] = proxy;

  try {
    await applyProxySettings();
    const start = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const resp = await fetch(
        `http://ip-api.com/json?fields=status,query,countryCode,isp&proxyex_probe=${encodeURIComponent(probeId)}`,
        { cache: 'no-store', signal: controller.signal }
      );
      const pingMs = Math.round(performance.now() - start);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        status?: string;
        query?: string;
        countryCode?: string;
        isp?: string;
      };
      if (data.status === 'success' && data.query) {
        return {
          status: 'ok',
          ip: data.query,
          countryCode: data.countryCode,
          isp: data.isp,
          pingMs,
          checkedAt: Date.now(),
        };
      }
      throw new Error('Invalid IP lookup response');
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    return {
      status: 'error',
      checkedAt: Date.now(),
      error:
        err instanceof Error && err.name === 'AbortError'
          ? 'Connection timed out (8s)'
          : err instanceof Error
            ? err.message
            : 'Probe failed',
    };
  } finally {
    delete activeStandaloneProbes[probeId];
    await applyProxySettings();
  }
}

async function testProxy(proxyId: string): Promise<void> {
  const state = await loadAppState();
  const proxy = state.proxies.find((p) => p.id === proxyId);
  if (!proxy) return;

  await saveProxyCheck(proxyId, {
    ...proxy.lastCheck,
    status: 'checking',
    checkedAt: Date.now(),
  });

  // Prefer the Rust bridge for HTTP and SOCKS5 (supports RFC 1929 auth + parallel probing)
  if (proxy.protocol !== 'https') {
    const status = await ensureNativeBridge();
    if (status.connected) {
      try {
        const res = await sendNativeRequest('PROBE_PROXY', proxy, 10_000);
        if (res.ok && res.probe) {
          await saveProxyCheck(proxyId, {
            status: 'ok',
            ip: res.probe.ip,
            countryCode: res.probe.countryCode,
            isp: res.probe.isp,
            pingMs: res.probe.pingMs,
            checkedAt: Date.now(),
          });
          return;
        }
        await saveProxyCheck(proxyId, {
          status: 'error',
          checkedAt: Date.now(),
          error: res.error ?? 'Probe failed',
        });
        return;
      } catch (err) {
        await saveProxyCheck(proxyId, {
          status: 'error',
          checkedAt: Date.now(),
          error: err instanceof Error ? err.message : 'Bridge probe failed',
        });
        return;
      }
    }
  }

  // Fallback for HTTPS proxies or standalone mode (when Rust helper is not installed)
  const fallbackResult = await probeViaStandalonePac(proxy);
  await saveProxyCheck(proxyId, fallbackResult);
}

async function testAllProxies(): Promise<void> {
  const state = await loadAppState();
  const status = await ensureNativeBridge();

  if (status.connected) {
    // Rust bridge supports concurrent probing cleanly
    await Promise.all(state.proxies.map((p) => testProxy(p.id)));
  } else {
    // Sequential in standalone mode to avoid PAC churn
    for (const p of state.proxies) {
      await testProxy(p.id);
    }
  }
}

// Handle HTTP / HTTPS proxy authentication challenges
chrome.webRequest.onAuthRequired.addListener(
  (details, callback) => {
    if (!details.isProxy) {
      callback?.({});
      return;
    }

    const attempts = authAttemptCounts.get(details.requestId) ?? 0;
    if (attempts >= 2) {
      authAttemptCounts.delete(details.requestId);
      callback?.({ cancel: true });
      return;
    }
    authAttemptCounts.set(details.requestId, attempts + 1);

    loadAppState()
      .then((state) => {
        const challengerHost = details.challenger.host.toLowerCase();
        const challengerPort = details.challenger.port;

        // Check standalone probes first, then active proxy, then any matching saved proxy
        const candidates: ProxyProfile[] = [
          ...Object.values(activeStandaloneProbes),
          ...(state.activeProxyId
            ? state.proxies.filter((p) => p.id === state.activeProxyId)
            : []),
          ...state.proxies,
        ];

        const match = candidates.find(
          (p) =>
            p.host.toLowerCase() === challengerHost &&
            p.port === challengerPort &&
            p.auth?.username
        );

        if (match?.auth) {
          callback?.({
            authCredentials: {
              username: match.auth.username,
              password: match.auth.password,
            },
          });
        } else {
          callback?.({});
        }
      })
      .catch(() => {
        callback?.({});
      });
  },
  { urls: ['<all_urls>'] },
  ['asyncBlocking']
);

chrome.webRequest.onCompleted.addListener(
  (details) => {
    authAttemptCounts.delete(details.requestId);
  },
  { urls: ['<all_urls>'] }
);

chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    authAttemptCounts.delete(details.requestId);
  },
  { urls: ['<all_urls>'] }
);

// Auto-connect when Chrome opens
chrome.runtime.onStartup.addListener(async () => {
  const state = await loadAppState();

  if (state.autoConnect.enabled) {
    const targetId =
      state.autoConnect.mode === 'specific'
        ? state.autoConnect.proxyId ?? null
        : state.lastConnectedProxyId ?? state.activeProxyId;

    const validTarget = targetId && state.proxies.some((p) => p.id === targetId) ? targetId : null;

    const updated = await updateAppState((curr) => ({
      ...curr,
      activeProxyId: validTarget,
      lastConnectedProxyId: validTarget ?? curr.lastConnectedProxyId,
    }));
    await applyProxySettings(updated);

    if (validTarget) {
      testProxy(validTarget).catch(() => {});
    }
  } else {
    // Auto-connect is OFF: reset to Direct on Chrome startup so users aren't left proxied unexpectedly
    const updated = await updateAppState((curr) => ({
      ...curr,
      activeProxyId: null,
    }));
    await applyProxySettings(updated);
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const state = await loadAppState();
  await ensureNativeBridge();
  await applyProxySettings(state);
});

// UI Message Router
chrome.runtime.onMessage.addListener(
  (message: RuntimeMessage, _sender, sendResponse: (res: RuntimeStatusResponse) => void) => {
    (async () => {
      switch (message.type) {
        case 'GET_STATUS': {
          const bridge = await ensureNativeBridge();
          sendResponse({ ok: true, bridge });
          break;
        }
        case 'RECONNECT_BRIDGE': {
          bridgeStatus = { connected: false };
          const bridge = await ensureNativeBridge();
          const state = await loadAppState();
          await applyProxySettings(state);
          sendResponse({ ok: bridge.connected, bridge, error: bridge.error });
          break;
        }
        case 'CONNECT_PROXY': {
          const updated = await updateAppState((curr) => ({
            ...curr,
            activeProxyId: message.proxyId,
            lastConnectedProxyId: message.proxyId,
          }));
          const res = await applyProxySettings(updated);
          if (!res.ok) {
            // Roll back activeProxyId if connection failed (e.g., missing bridge for SOCKS5 auth)
            await updateAppState((curr) => ({ ...curr, activeProxyId: null }));
          } else {
            testProxy(message.proxyId).catch(() => {});
          }
          sendResponse({ ok: res.ok, bridge: bridgeStatus, error: res.error });
          break;
        }
        case 'DISCONNECT_PROXY': {
          const updated = await updateAppState((curr) => ({
            ...curr,
            activeProxyId: null,
          }));
          const res = await applyProxySettings(updated);
          sendResponse({ ok: res.ok, bridge: bridgeStatus, error: res.error });
          break;
        }
        case 'SYNC_PROXY_SETTINGS': {
          const res = await applyProxySettings();
          sendResponse({ ok: res.ok, bridge: bridgeStatus, error: res.error });
          break;
        }
        case 'TEST_PROXY': {
          await testProxy(message.proxyId);
          sendResponse({ ok: true, bridge: bridgeStatus });
          break;
        }
        case 'TEST_ALL_PROXIES': {
          await testAllProxies();
          sendResponse({ ok: true, bridge: bridgeStatus });
          break;
        }
        default:
          sendResponse({ ok: false, bridge: bridgeStatus, error: 'Unknown message type' });
      }
    })().catch((err) => {
      sendResponse({
        ok: false,
        bridge: bridgeStatus,
        error: err instanceof Error ? err.message : 'Unexpected background error',
      });
    });

    return true;
  }
);
