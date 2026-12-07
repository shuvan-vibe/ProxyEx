import React, { useState, useEffect } from 'react';
import {
  X,
  ClipboardPaste,
  Eye,
  EyeOff,
  Lock,
  AlertCircle,
  Check,
  ShieldCheck,
} from 'lucide-react';
import {
  isValidHost,
  isValidPort,
  parseProxyString,
} from '../shared/proxyParser';
import type { ProxyProfile, ProxyProtocol } from '../shared/types';

interface ProxyModalProps {
  initial?: ProxyProfile | null;
  bridgeConnected: boolean;
  onSave: (draft: Omit<ProxyProfile, 'id' | 'createdAt' | 'lastCheck'>, existingId?: string) => void;
  onClose: () => void;
}

const PROTOCOLS: { value: ProxyProtocol; label: string }[] = [
  { value: 'socks5', label: 'SOCKS5' },
  { value: 'http', label: 'HTTP' },
  { value: 'https', label: 'HTTPS' },
];

export const ProxyModal: React.FC<ProxyModalProps> = ({
  initial,
  bridgeConnected,
  onSave,
  onClose,
}) => {
  const [quickInput, setQuickInput] = useState('');
  const [quickParsed, setQuickParsed] = useState(false);

  const [name, setName] = useState(initial?.name ?? '');
  const [protocol, setProtocol] = useState<ProxyProtocol>(initial?.protocol ?? 'socks5');
  const [host, setHost] = useState(initial?.host ?? '');
  const [port, setPort] = useState(initial ? String(initial.port) : '');
  const [useAuth, setUseAuth] = useState(Boolean(initial?.auth?.username));
  const [username, setUsername] = useState(initial?.auth?.username ?? '');
  const [password, setPassword] = useState(initial?.auth?.password ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleQuickInputChange = (val: string) => {
    setQuickInput(val);
    const parsed = parseProxyString(val);
    if (parsed) {
      setProtocol(parsed.protocol);
      setHost(parsed.host);
      setPort(String(parsed.port));
      if (!name.trim()) {
        setName(parsed.suggestedName);
      }
      if (parsed.auth) {
        setUseAuth(true);
        setUsername(parsed.auth.username);
        setPassword(parsed.auth.password);
      }
      setQuickParsed(true);
      setError(null);
    } else {
      setQuickParsed(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHost = host.trim();
    const portNum = Number(port);

    if (!isValidHost(cleanHost)) {
      setError('Enter a valid proxy IP address or hostname.');
      return;
    }
    if (!isValidPort(portNum)) {
      setError('Port must be a number between 1 and 65535.');
      return;
    }
    if (useAuth && !username.trim()) {
      setError('Enter a username or turn off Authentication.');
      return;
    }

    onSave(
      {
        name: name.trim() || `${protocol.toUpperCase()} ${cleanHost}`,
        protocol,
        host: cleanHost,
        port: portNum,
        auth: useAuth
          ? { username: username.trim(), password }
          : undefined,
      },
      initial?.id
    );
  };

  const needsBridgeWarning = protocol === 'socks5' && useAuth && !bridgeConnected;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="proxy-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#2E3244] bg-[#181A22] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
          <h2 id="proxy-modal-title" className="font-heading text-sm font-semibold text-[#F4F5F7]">
            {initial ? 'Edit Proxy' : 'Add Proxy'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[#9CA3AF] transition-colors hover:bg-white/[0.06] hover:text-[#F4F5F7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          {!initial && (
            <div>
              <label
                htmlFor="quick-paste"
                className="mb-1 flex items-center justify-between text-xs font-medium text-[#9CA3AF]"
              >
                <span className="flex items-center gap-1.5">
                  <ClipboardPaste className="h-3.5 w-3.5 text-[#818CF8]" />
                  Quick Paste
                </span>
                {quickParsed && (
                  <span className="flex items-center gap-1 text-[11px] text-[#818CF8]">
                    <Check className="h-3 w-3" /> Auto-filled
                  </span>
                )}
              </label>
              <input
                id="quick-paste"
                type="text"
                value={quickInput}
                onChange={(e) => handleQuickInputChange(e.target.value)}
                placeholder="socks5://user:pass@ip:port or http://ip:port"
                className="w-full rounded-xl border border-[#272A38] bg-[#111217] px-3 py-2 font-mono text-xs text-[#F4F5F7] placeholder-[#4B5563] transition-colors focus:border-[#5E6AD2] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="proxy-name" className="mb-1 block text-xs font-medium text-[#9CA3AF]">
              Label
            </label>
            <input
              id="proxy-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Germany SOCKS5, US Office"
              className="w-full rounded-xl border border-[#272A38] bg-[#111217] px-3 py-2 text-xs text-[#F4F5F7] placeholder-[#4B5563] transition-colors focus:border-[#5E6AD2] focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-1 block text-xs font-medium text-[#9CA3AF]">Protocol</span>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#272A38] bg-[#111217] p-1">
              {PROTOCOLS.map((p) => {
                const selected = protocol === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setProtocol(p.value)}
                    className={`rounded-lg py-1.5 font-mono text-xs font-medium transition-all ${
                      selected
                        ? 'bg-[#5E6AD2] text-white shadow-xs'
                        : 'text-[#9CA3AF] hover:bg-white/[0.04] hover:text-[#F4F5F7]'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label htmlFor="proxy-host" className="mb-1 block text-xs font-medium text-[#9CA3AF]">
                Host / IP
              </label>
              <input
                id="proxy-host"
                type="text"
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="203.0.113.10"
                className="w-full rounded-xl border border-[#272A38] bg-[#111217] px-3 py-2 font-mono text-xs text-[#F4F5F7] placeholder-[#4B5563] focus:border-[#5E6AD2] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="proxy-port" className="mb-1 block text-xs font-medium text-[#9CA3AF]">
                Port
              </label>
              <input
                id="proxy-port"
                type="number"
                required
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="1080"
                className="w-full rounded-xl border border-[#272A38] bg-[#111217] px-3 py-2 font-mono text-xs text-[#F4F5F7] placeholder-[#4B5563] focus:border-[#5E6AD2] focus:outline-none"
              />
            </div>
          </div>

          {/* Auth */}
          <div className="rounded-xl border border-[#272A38] bg-[#111217]/80 p-3">
            <label className="flex items-center justify-between text-xs font-medium text-[#F4F5F7]">
              <span className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-[#9CA3AF]" />
                Authentication
              </span>
              <input
                type="checkbox"
                checked={useAuth}
                onChange={(e) => setUseAuth(e.target.checked)}
                className="h-4 w-4 accent-[#5E6AD2]"
              />
            </label>

            {useAuth && (
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="proxy-user" className="mb-1 block text-[11px] text-[#9CA3AF]">
                    Username
                  </label>
                  <input
                    id="proxy-user"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="username"
                    autoComplete="off"
                    className="w-full rounded-lg border border-[#272A38] bg-[#181A22] px-2.5 py-1.5 font-mono text-xs text-[#F4F5F7] placeholder-[#4B5563] focus:border-[#5E6AD2] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="proxy-pass" className="mb-1 block text-[11px] text-[#9CA3AF]">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="proxy-pass"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="password"
                      autoComplete="off"
                      className="w-full rounded-lg border border-[#272A38] bg-[#181A22] py-1.5 pl-2.5 pr-8 font-mono text-xs text-[#F4F5F7] placeholder-[#4B5563] focus:border-[#5E6AD2] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#9CA3AF] hover:text-[#F4F5F7]"
                    >
                      {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {needsBridgeWarning && (
              <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>
                  Authenticated SOCKS5 needs the local Rust helper. Run{' '}
                  <code className="font-mono text-amber-100">scripts/install-bridge.ps1</code> once.
                </span>
              </div>
            )}

            {protocol === 'socks5' && useAuth && bridgeConnected && (
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[#A5B4FC]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Rust helper ready for SOCKS5 auth.
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#272A38] bg-[#20232E] px-3.5 py-2 text-xs font-medium text-[#E5E7EB] transition-colors hover:bg-[#2A2E3D]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#5E6AD2] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6E7BF2]"
            >
              {initial ? 'Save Changes' : 'Add Proxy'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
