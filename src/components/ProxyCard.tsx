import React from 'react';
import {
  Activity,
  Globe,
  Lock,
  Pencil,
  RefreshCw,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import type { ProxyProfile } from '../shared/types';

interface ProxyCardProps {
  proxy: ProxyProfile;
  isActive: boolean;
  onConnect: (id: string) => void;
  onDisconnect: () => void;
  onTest: (id: string) => void;
  onEdit: (proxy: ProxyProfile) => void;
  onDelete: (id: string) => void;
}

function getPingStyle(pingMs: number): string {
  if (pingMs < 150) return 'text-sky-300 bg-sky-500/10 border-sky-500/20';
  if (pingMs < 350) return 'text-amber-300 bg-amber-500/10 border-amber-500/20';
  return 'text-rose-300 bg-rose-500/10 border-rose-500/20';
}

function getProtocolStyle(protocol: ProxyProfile['protocol']): string {
  switch (protocol) {
    case 'socks5':
      return 'bg-[#5E6AD2]/15 text-[#A5B4FC] border-[#5E6AD2]/25';
    case 'https':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/25';
    default:
      return 'bg-white/[0.06] text-[#9CA3AF] border-white/[0.08]';
  }
}

export const ProxyCard: React.FC<ProxyCardProps> = ({
  proxy,
  isActive,
  onConnect,
  onDisconnect,
  onTest,
  onEdit,
  onDelete,
}) => {
  const check = proxy.lastCheck;
  const isChecking = check?.status === 'checking';

  return (
    <div
      className={`group rounded-xl border p-3 transition-all duration-150 ${
        isActive
          ? 'border-[#5E6AD2]/60 bg-[#1B1E2B] shadow-[0_0_0_1px_rgba(94,106,210,0.2)]'
          : 'border-[#272A38] bg-[#181A22] hover:border-[#373B4E] hover:bg-[#1C1F2A]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => (isActive ? onDisconnect() : onConnect(proxy.id))}
          className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
          aria-label={isActive ? `Disconnect ${proxy.name}` : `Connect to ${proxy.name}`}
        >
          {/* Clean radio/status ring */}
          <span
            className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all ${
              isActive
                ? 'border-[#5E6AD2] bg-[#5E6AD2]/20'
                : 'border-[#3D4258] bg-transparent group-hover:border-[#6E7BF2]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full transition-all ${
                isActive ? 'scale-100 bg-[#818CF8]' : 'scale-0 bg-transparent'
              }`}
            />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-medium text-[#F4F5F7]">
                {proxy.name}
              </span>
              <span
                className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase ${getProtocolStyle(
                  proxy.protocol
                )}`}
              >
                {proxy.protocol}
              </span>
              {proxy.auth?.username && (
                <span
                  title={`Authenticated (${proxy.auth.username})`}
                  className="inline-flex shrink-0 items-center text-[#6B7280]"
                >
                  <Lock className="h-3 w-3" />
                </span>
              )}
            </div>

            <div className="mt-0.5 truncate font-mono text-[11px] text-[#6B7280]">
              {proxy.host}:{proxy.port}
            </div>
          </div>
        </button>

        {/* Quiet action buttons */}
        <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            onClick={() => onTest(proxy.id)}
            disabled={isChecking}
            title="Test IP & Ping"
            aria-label={`Test IP and ping for ${proxy.name}`}
            className="rounded-lg p-1.5 text-[#9CA3AF] transition-colors hover:bg-white/[0.06] hover:text-[#F4F5F7] disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin text-[#818CF8]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onEdit(proxy)}
            title="Edit proxy"
            aria-label={`Edit ${proxy.name}`}
            className="rounded-lg p-1.5 text-[#9CA3AF] transition-colors hover:bg-white/[0.06] hover:text-[#F4F5F7]"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(proxy.id)}
            title="Delete proxy"
            aria-label={`Delete ${proxy.name}`}
            className="rounded-lg p-1.5 text-[#9CA3AF] transition-colors hover:bg-rose-500/15 hover:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Exit IP & Ping footer */}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
          <Globe className="h-3 w-3 shrink-0 text-[#6B7280]" />
          {isChecking ? (
            <span className="text-[#9CA3AF]">Testing connection...</span>
          ) : check?.status === 'ok' && check.ip ? (
            <span className="truncate text-[#E5E7EB]">
              {check.ip}
              {check.countryCode ? (
                <span className="ml-1.5 rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-[#9CA3AF]">
                  {check.countryCode}
                </span>
              ) : null}
            </span>
          ) : check?.status === 'error' ? (
            <span
              title={check.error}
              className="flex items-center gap-1 truncate text-rose-400"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span className="truncate">{check.error ?? 'Unreachable'}</span>
            </span>
          ) : (
            <span className="text-[#6B7280]">Not tested yet</span>
          )}
        </div>

        <div className="shrink-0">
          {check?.status === 'ok' && typeof check.pingMs === 'number' ? (
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-medium ${getPingStyle(
                check.pingMs
              )}`}
            >
              <Activity className="h-3 w-3" />
              {check.pingMs} ms
            </span>
          ) : (
            <span className="font-mono text-[11px] text-[#4B5563]">-- ms</span>
          )}
        </div>
      </div>
    </div>
  );
};
