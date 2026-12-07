import { DEFAULT_APP_STATE, type AppState } from './types';

const STORAGE_KEY = 'proxyex_state';

export async function loadAppState(): Promise<AppState> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const saved = result[STORAGE_KEY] as Partial<AppState> | undefined;
  if (!saved) {
    return structuredClone(DEFAULT_APP_STATE);
  }
  return {
    ...DEFAULT_APP_STATE,
    ...saved,
    autoConnect: {
      ...DEFAULT_APP_STATE.autoConnect,
      ...(saved.autoConnect ?? {}),
    },
    proxies: Array.isArray(saved.proxies) ? saved.proxies : [],
    bypassRules: Array.isArray(saved.bypassRules)
      ? saved.bypassRules
      : DEFAULT_APP_STATE.bypassRules,
    includeRules: Array.isArray(saved.includeRules) ? saved.includeRules : [],
  };
}

export async function saveAppState(state: AppState): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

export async function updateAppState(
  updater: (current: AppState) => AppState
): Promise<AppState> {
  const current = await loadAppState();
  const next = updater(current);
  await saveAppState(next);
  return next;
}

export function subscribeAppState(callback: (state: AppState) => void): () => void {
  const listener = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string
  ) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    const saved = changes[STORAGE_KEY].newValue as Partial<AppState> | undefined;
    if (saved) {
      callback({
        ...DEFAULT_APP_STATE,
        ...saved,
        autoConnect: {
          ...DEFAULT_APP_STATE.autoConnect,
          ...(saved.autoConnect ?? {}),
        },
      });
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
