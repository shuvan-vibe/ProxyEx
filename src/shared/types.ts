export type ProxyProtocol = 'http' | 'https' | 'socks5';

export interface ProxyAuth {
  username: string;
  password: string;
}

export interface ProxyCheckResult {
  status: 'ok' | 'error' | 'checking';
  ip?: string;
  countryCode?: string;
  isp?: string;
  pingMs?: number;
  checkedAt: number;
  error?: string;
}

export interface ProxyProfile {
  id: string;
  name: string;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  auth?: ProxyAuth;
  lastCheck?: ProxyCheckResult;
  createdAt: number;
}

export type RoutingMode = 'bypass' | 'include';

export interface SiteRule {
  id: string;
  pattern: string;
  enabled: boolean;
  note?: string;
}

export interface AutoConnectSettings {
  enabled: boolean;
  mode: 'last_used' | 'specific';
  proxyId?: string;
}

export interface BridgeStatus {
  connected: boolean;
  port?: number;
  version?: string;
  error?: string;
}

export interface AppState {
  proxies: ProxyProfile[];
  activeProxyId: string | null;
  lastConnectedProxyId: string | null;
  routingMode: RoutingMode;
  bypassRules: SiteRule[];
  includeRules: SiteRule[];
  autoConnect: AutoConnectSettings;
  bypassLocalAddresses: boolean;
  blockWebRtcLeak: boolean;
}

export const DEFAULT_APP_STATE: AppState = {
  proxies: [],
  activeProxyId: null,
  lastConnectedProxyId: null,
  routingMode: 'bypass',
  bypassRules: [
    { id: 'default-local', pattern: 'localhost', enabled: true, note: 'Local development' },
  ],
  includeRules: [],
  autoConnect: {
    enabled: false,
    mode: 'last_used',
  },
  bypassLocalAddresses: true,
  blockWebRtcLeak: true,
};

export type RuntimeMessage =
  | { type: 'GET_STATUS' }
  | { type: 'CONNECT_PROXY'; proxyId: string }
  | { type: 'DISCONNECT_PROXY' }
  | { type: 'SYNC_PROXY_SETTINGS' }
  | { type: 'TEST_PROXY'; proxyId: string }
  | { type: 'TEST_ALL_PROXIES' }
  | { type: 'RECONNECT_BRIDGE' };

export interface RuntimeStatusResponse {
  ok: boolean;
  bridge: BridgeStatus;
  error?: string;
}
