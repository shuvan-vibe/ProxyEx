import { useCallback, useEffect, useState } from 'react';
import {
  loadAppState,
  saveAppState,
  subscribeAppState,
  updateAppState,
} from '../shared/storage';
import {
  DEFAULT_APP_STATE,
  type AppState,
  type AutoConnectSettings,
  type BridgeStatus,
  type ProxyProfile,
  type RoutingMode,
  type RuntimeMessage,
  type RuntimeStatusResponse,
} from '../shared/types';

function sendBg(message: RuntimeMessage): Promise<RuntimeStatusResponse> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (res: RuntimeStatusResponse | undefined) => {
      if (chrome.runtime.lastError || !res) {
        resolve({
          ok: false,
          bridge: { connected: false },
          error: chrome.runtime.lastError?.message ?? 'Background worker unavailable',
        });
        return;
      }
      resolve(res);
    });
  });
}

export function useProxyEx() {
  const [state, setState] = useState<AppState>(DEFAULT_APP_STATE);
  const [bridge, setBridge] = useState<BridgeStatus>({ connected: false });
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);

  useEffect(() => {
    loadAppState().then(setState);
    sendBg({ type: 'GET_STATUS' }).then((res) => setBridge(res.bridge));
    return subscribeAppState(setState);
  }, []);

  const connectProxy = useCallback(async (proxyId: string) => {
    setBannerError(null);
    const res = await sendBg({ type: 'CONNECT_PROXY', proxyId });
    setBridge(res.bridge);
    if (!res.ok && res.error) {
      setBannerError(res.error);
    }
  }, []);

  const disconnectProxy = useCallback(async () => {
    setBannerError(null);
    const res = await sendBg({ type: 'DISCONNECT_PROXY' });
    setBridge(res.bridge);
  }, []);

  const saveProxy = useCallback(
    async (
      draft: Omit<ProxyProfile, 'id' | 'createdAt' | 'lastCheck'>,
      existingId?: string
    ) => {
      let targetId = existingId;
      await updateAppState((curr) => {
        if (existingId) {
          return {
            ...curr,
            proxies: curr.proxies.map((p) =>
              p.id === existingId ? { ...p, ...draft } : p
            ),
          };
        }
        const newId = crypto.randomUUID();
        targetId = newId;
        return {
          ...curr,
          proxies: [
            ...curr.proxies,
            {
              ...draft,
              id: newId,
              createdAt: Date.now(),
            },
          ],
        };
      });

      await sendBg({ type: 'SYNC_PROXY_SETTINGS' });
      if (targetId) {
        sendBg({ type: 'TEST_PROXY', proxyId: targetId });
      }
    },
    []
  );

  const deleteProxy = useCallback(async (proxyId: string) => {
    await updateAppState((curr) => ({
      ...curr,
      proxies: curr.proxies.filter((p) => p.id !== proxyId),
      activeProxyId: curr.activeProxyId === proxyId ? null : curr.activeProxyId,
      lastConnectedProxyId:
        curr.lastConnectedProxyId === proxyId ? null : curr.lastConnectedProxyId,
      autoConnect:
        curr.autoConnect.proxyId === proxyId
          ? { ...curr.autoConnect, proxyId: undefined }
          : curr.autoConnect,
    }));
    await sendBg({ type: 'SYNC_PROXY_SETTINGS' });
  }, []);

  const testProxy = useCallback(async (proxyId: string) => {
    const res = await sendBg({ type: 'TEST_PROXY', proxyId });
    setBridge(res.bridge);
  }, []);

  const testAllProxies = useCallback(async () => {
    setTestingAll(true);
    try {
      const res = await sendBg({ type: 'TEST_ALL_PROXIES' });
      setBridge(res.bridge);
    } finally {
      setTestingAll(false);
    }
  }, []);

  const changeRoutingMode = useCallback(async (routingMode: RoutingMode) => {
    await updateAppState((curr) => ({ ...curr, routingMode }));
    await sendBg({ type: 'SYNC_PROXY_SETTINGS' });
  }, []);

  const addRule = useCallback(async (pattern: string) => {
    const clean = pattern.trim().toLowerCase();
    if (!clean) return;
    await updateAppState((curr) => {
      const key = curr.routingMode === 'include' ? 'includeRules' : 'bypassRules';
      if (curr[key].some((r) => r.pattern.toLowerCase() === clean)) {
        return curr;
      }
      return {
        ...curr,
        [key]: [
          { id: crypto.randomUUID(), pattern: clean, enabled: true },
          ...curr[key],
        ],
      };
    });
    await sendBg({ type: 'SYNC_PROXY_SETTINGS' });
  }, []);

  const removeRuleByPattern = useCallback(async (pattern: string) => {
    const clean = pattern.trim().toLowerCase();
    await updateAppState((curr) => {
      const key = curr.routingMode === 'include' ? 'includeRules' : 'bypassRules';
      return {
        ...curr,
        [key]: curr[key].filter((r) => r.pattern.toLowerCase() !== clean),
      };
    });
    await sendBg({ type: 'SYNC_PROXY_SETTINGS' });
  }, []);

  const toggleRule = useCallback(async (ruleId: string) => {
    await updateAppState((curr) => {
      const key = curr.routingMode === 'include' ? 'includeRules' : 'bypassRules';
      return {
        ...curr,
        [key]: curr[key].map((r) =>
          r.id === ruleId ? { ...r, enabled: !r.enabled } : r
        ),
      };
    });
    await sendBg({ type: 'SYNC_PROXY_SETTINGS' });
  }, []);

  const deleteRule = useCallback(async (ruleId: string) => {
    await updateAppState((curr) => {
      const key = curr.routingMode === 'include' ? 'includeRules' : 'bypassRules';
      return {
        ...curr,
        [key]: curr[key].filter((r) => r.id !== ruleId),
      };
    });
    await sendBg({ type: 'SYNC_PROXY_SETTINGS' });
  }, []);

  const toggleBypassLocal = useCallback(async (bypassLocalAddresses: boolean) => {
    await updateAppState((curr) => ({ ...curr, bypassLocalAddresses }));
    await sendBg({ type: 'SYNC_PROXY_SETTINGS' });
  }, []);

  const toggleWebRtcLeakProtection = useCallback(async (blockWebRtcLeak: boolean) => {
    await updateAppState((curr) => ({ ...curr, blockWebRtcLeak }));
    await sendBg({ type: 'SYNC_PROXY_SETTINGS' });
  }, []);

  const updateAutoConnect = useCallback(async (autoConnect: AutoConnectSettings) => {
    await updateAppState((curr) => ({ ...curr, autoConnect }));
  }, []);

  const reconnectBridge = useCallback(async () => {
    setBannerError(null);
    const res = await sendBg({ type: 'RECONNECT_BRIDGE' });
    setBridge(res.bridge);
    if (!res.ok && res.error) {
      setBannerError(res.error);
    }
  }, []);

  const importStateJson = useCallback((json: string): { ok: boolean; error?: string } => {
    try {
      const parsed = JSON.parse(json) as Partial<AppState>;
      if (!Array.isArray(parsed.proxies)) {
        return { ok: false, error: 'Missing proxies array in backup file.' };
      }
      const merged: AppState = {
        ...DEFAULT_APP_STATE,
        ...parsed,
        activeProxyId: null,
      };
      saveAppState(merged).then(() => sendBg({ type: 'SYNC_PROXY_SETTINGS' }));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Could not parse JSON file.' };
    }
  }, []);

  return {
    state,
    bridge,
    bannerError,
    setBannerError,
    testingAll,
    connectProxy,
    disconnectProxy,
    saveProxy,
    deleteProxy,
    testProxy,
    testAllProxies,
    changeRoutingMode,
    addRule,
    removeRuleByPattern,
    toggleRule,
    deleteRule,
    toggleBypassLocal,
    toggleWebRtcLeakProtection,
    updateAutoConnect,
    reconnectBridge,
    importStateJson,
  };
}
