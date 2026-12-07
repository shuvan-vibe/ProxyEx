import { describe, expect, it } from 'vitest';
import { generatePacScript, getPacDirective, proxyNeedsBridge } from '../pacGenerator';
import { DEFAULT_APP_STATE, type AppState, type ProxyProfile } from '../types';

function evalPac(script: string, url: string, host: string): string {
  // Minimal shExpMatch polyfill matching Chrome's PAC runtime
  const shExpMatch = (str: string, shexp: string): boolean => {
    const regex = new RegExp(
      '^' +
        shexp
          .replace(/[.+^${}()|[\]\\]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.') +
        '$'
    );
    return regex.test(str);
  };

  const fn = new Function(
    'shExpMatch',
    `${script}\nreturn FindProxyForURL;`
  ) as (matcher: typeof shExpMatch) => (u: string, h: string) => string;

  return fn(shExpMatch)(url, host);
}

const sampleHttp: ProxyProfile = {
  id: 'p-http',
  name: 'HTTP Proxy',
  protocol: 'http',
  host: '198.51.100.1',
  port: 8080,
  createdAt: 1,
};

const sampleAuthSocks5: ProxyProfile = {
  id: 'p-socks5',
  name: 'Auth SOCKS5',
  protocol: 'socks5',
  host: '203.0.113.10',
  port: 1080,
  auth: { username: 'user', password: 'pw' },
  createdAt: 2,
};

describe('pacGenerator', () => {
  it('routes authenticated SOCKS5 through the local Rust bridge when bridgePort is provided', () => {
    expect(proxyNeedsBridge(sampleAuthSocks5)).toBe(true);
    expect(proxyNeedsBridge(sampleHttp)).toBe(false);
    expect(getPacDirective(sampleAuthSocks5, 54321)).toBe('PROXY 127.0.0.1:54321');
    expect(getPacDirective(sampleHttp, 54321)).toBe('PROXY 198.51.100.1:8080');
  });

  it('respects bypass mode and local address bypass', () => {
    const state: AppState = {
      ...DEFAULT_APP_STATE,
      proxies: [sampleHttp],
      activeProxyId: sampleHttp.id,
      routingMode: 'bypass',
      bypassRules: [{ id: 'r1', pattern: 'github.com', enabled: true }],
      bypassLocalAddresses: true,
    };

    const pac = generatePacScript(state);
    expect(evalPac(pac, 'https://ifconfig.me/', 'ifconfig.me')).toBe('PROXY 198.51.100.1:8080');
    expect(evalPac(pac, 'https://api.github.com/repos', 'api.github.com')).toBe('DIRECT');
    expect(evalPac(pac, 'http://localhost:3000/', 'localhost')).toBe('DIRECT');
    expect(evalPac(pac, 'http://192.168.1.1/', '192.168.1.1')).toBe('DIRECT');
  });

  it('respects include-only mode (proxies ONLY listed sites)', () => {
    const state: AppState = {
      ...DEFAULT_APP_STATE,
      proxies: [sampleAuthSocks5],
      activeProxyId: sampleAuthSocks5.id,
      routingMode: 'include',
      includeRules: [{ id: 'r2', pattern: '*.ipinfo.io', enabled: true }],
      bypassLocalAddresses: true,
    };

    const pac = generatePacScript(state, { bridgePort: 60123 });
    expect(evalPac(pac, 'https://ipinfo.io/json', 'ipinfo.io')).toBe('PROXY 127.0.0.1:60123');
    expect(evalPac(pac, 'https://api.ipinfo.io/json', 'api.ipinfo.io')).toBe('PROXY 127.0.0.1:60123');
    expect(evalPac(pac, 'https://google.com/', 'google.com')).toBe('DIRECT');
  });

  it('routes standalone probe URLs through the probed proxy even when direct', () => {
    const state: AppState = {
      ...DEFAULT_APP_STATE,
      proxies: [sampleHttp],
      activeProxyId: null,
    };

    const pac = generatePacScript(state, { probes: { test123: sampleHttp } });
    expect(
      evalPac(pac, 'http://ip-api.com/json?proxyex_probe=test123', 'ip-api.com')
    ).toBe('PROXY 198.51.100.1:8080');
    expect(evalPac(pac, 'https://example.com/', 'example.com')).toBe('DIRECT');
  });
});
