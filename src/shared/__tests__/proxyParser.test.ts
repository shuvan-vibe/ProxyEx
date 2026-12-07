import { describe, expect, it } from 'vitest';
import {
  extractDomainFromUrl,
  normalizeRulePattern,
  parseProxyString,
  testPatternMatch,
} from '../proxyParser';

describe('parseProxyString', () => {
  it('parses authenticated socks5 URL', () => {
    const res = parseProxyString('socks5://user123:pass456@203.0.113.10:1080');
    expect(res).toEqual({
      protocol: 'socks5',
      host: '203.0.113.10',
      port: 1080,
      auth: { username: 'user123', password: 'pass456' },
      suggestedName: 'SOCKS5 203.0.113.10',
    });
  });

  it('parses http and https URLs with and without auth', () => {
    expect(parseProxyString('http://proxy.example.com:8080')).toMatchObject({
      protocol: 'http',
      host: 'proxy.example.com',
      port: 8080,
      auth: undefined,
    });

    expect(parseProxyString('https://alice:pw@secure.proxy.io:8443')).toMatchObject({
      protocol: 'https',
      host: 'secure.proxy.io',
      port: 8443,
      auth: { username: 'alice', password: 'pw' },
    });
  });

  it('parses host:port:user:pass shorthand', () => {
    expect(parseProxyString('198.51.100.10:3128:bob:secret')).toMatchObject({
      protocol: 'http',
      host: '198.51.100.10',
      port: 3128,
      auth: { username: 'bob', password: 'secret' },
    });
  });

  it('rejects invalid ports or malformed inputs', () => {
    expect(parseProxyString('socks5://1.2.3.4:99999')).toBeNull();
    expect(parseProxyString('not-a-proxy')).toBeNull();
  });
});

describe('rule pattern helpers', () => {
  it('extracts and normalizes domains', () => {
    expect(extractDomainFromUrl('https://Sub.GitHub.com/repo')).toBe('sub.github.com');
    expect(normalizeRulePattern('https://Example.com/path')).toBe('example.com');
    expect(normalizeRulePattern('*.Example.com/')).toBe('*.example.com');
  });

  it('matches exact domains, subdomains, and wildcards', () => {
    expect(testPatternMatch('github.com', 'https://github.com/a')).toBe(true);
    expect(testPatternMatch('github.com', 'https://api.github.com/a')).toBe(true);
    expect(testPatternMatch('github.com', 'https://notgithub.com/a')).toBe(false);
    expect(testPatternMatch('*.example.org', 'https://app.example.org/')).toBe(true);
    expect(testPatternMatch('*.example.org', 'https://example.org/')).toBe(true);
    expect(testPatternMatch('*://*.foo.io/api/*', 'https://v1.foo.io/api/users')).toBe(true);
  });
});
