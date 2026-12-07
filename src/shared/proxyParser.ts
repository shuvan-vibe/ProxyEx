import type { ProxyAuth, ProxyProtocol } from './types';

export interface ParsedProxyInput {
  protocol: ProxyProtocol;
  host: string;
  port: number;
  auth?: ProxyAuth;
  suggestedName: string;
}

const VALID_PROTOCOLS: ProxyProtocol[] = ['http', 'https', 'socks5'];

export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function isValidHost(host: string): boolean {
  const trimmed = host.trim();
  if (!trimmed || trimmed.length > 253) return false;
  if (/\s/.test(trimmed)) return false;
  return /^[a-zA-Z0-9._:\-[\]]+$/.test(trimmed);
}

/**
 * Parses quick-paste proxy strings in common formats:
 * - socks5://user:pass@203.0.113.10:1080
 * - http://user:pass@host:8080
 * - https://host:443
 * - host:port:user:pass
 * - user:pass@host:port
 * - host:port
 */
export function parseProxyString(raw: string): ParsedProxyInput | null {
  const input = raw.trim();
  if (!input) return null;

  // Format 1: URL-style with scheme
  const schemeMatch = input.match(/^([a-zA-Z0-9]+):\/\/(.+)$/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    const protocol: ProxyProtocol =
      scheme === 'socks' || scheme === 'socks5h'
        ? 'socks5'
        : VALID_PROTOCOLS.includes(scheme as ProxyProtocol)
          ? (scheme as ProxyProtocol)
          : 'http';

    try {
      // Replace socks5:// with http:// temporarily so URL parser handles userinfo/IPv6 reliably
      const normalized = new URL(`http://${schemeMatch[2]}`);
      const host = normalized.hostname.replace(/^\[|\]$/g, '');
      const port = Number(normalized.port);
      if (!isValidHost(host) || !isValidPort(port)) return null;

      const username = decodeURIComponent(normalized.username || '');
      const password = decodeURIComponent(normalized.password || '');
      const auth = username ? { username, password } : undefined;

      return {
        protocol,
        host,
        port,
        auth,
        suggestedName: `${protocol.toUpperCase()} ${host}`,
      };
    } catch {
      return null;
    }
  }

  // Format 2: user:pass@host:port (defaults to http)
  if (input.includes('@')) {
    return parseProxyString(`http://${input}`);
  }

  // Format 3: host:port:user:pass or host:port
  const parts = input.split(':');
  if (parts.length === 2) {
    const [host, portStr] = parts;
    const port = Number(portStr);
    if (!isValidHost(host) || !isValidPort(port)) return null;
    return {
      protocol: 'http',
      host: host.trim(),
      port,
      suggestedName: `HTTP ${host.trim()}`,
    };
  }

  if (parts.length === 4) {
    const [host, portStr, username, password] = parts;
    const port = Number(portStr);
    if (!isValidHost(host) || !isValidPort(port)) return null;
    return {
      protocol: 'http',
      host: host.trim(),
      port,
      auth: username ? { username, password } : undefined,
      suggestedName: `HTTP ${host.trim()}`,
    };
  }

  return null;
}

export function extractDomainFromUrl(urlStr: string): string | null {
  try {
    const url = new URL(urlStr);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function normalizeRulePattern(raw: string): string {
  let value = raw.trim().toLowerCase();
  if (!value) return '';

  // If user pasted a full URL without wildcard, extract hostname
  if ((value.startsWith('http://') || value.startsWith('https://')) && !value.includes('*')) {
    const extracted = extractDomainFromUrl(value);
    if (extracted) return extracted;
  }

  // Strip trailing slashes on plain hostnames
  if (!value.includes('://')) {
    value = value.replace(/\/+$/, '');
  }

  return value;
}

/**
 * Matches a URL/host against a site rule pattern.
 * Supports:
 * - Exact domain + subdomains: "example.com" matches "example.com" and "sub.example.com"
 * - Wildcard subdomain: "*.example.com" matches "sub.example.com" and "example.com"
 * - Full wildcard patterns: "*://*.example.com/api/*"
 */
export function testPatternMatch(pattern: string, urlStr: string, host?: string): boolean {
  const normalizedPattern = pattern.trim().toLowerCase();
  if (!normalizedPattern) return false;

  const targetHost = (host ?? extractDomainFromUrl(urlStr) ?? '').toLowerCase();
  const targetUrl = urlStr.toLowerCase();

  // URL-level wildcard rule
  if (normalizedPattern.includes('://') || normalizedPattern.includes('/')) {
    const regexStr =
      '^' +
      normalizedPattern
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*') +
      '$';
    return new RegExp(regexStr).test(targetUrl);
  }

  if (!targetHost) return false;

  // *.example.com -> matches example.com and any subdomain
  if (normalizedPattern.startsWith('*.')) {
    const base = normalizedPattern.slice(2);
    return targetHost === base || targetHost.endsWith(`.${base}`);
  }

  // Wildcard in hostname
  if (normalizedPattern.includes('*')) {
    const regexStr =
      '^' +
      normalizedPattern
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*') +
      '$';
    return new RegExp(regexStr).test(targetHost);
  }

  // Plain domain: matches exact domain and subdomains
  return targetHost === normalizedPattern || targetHost.endsWith(`.${normalizedPattern}`);
}
