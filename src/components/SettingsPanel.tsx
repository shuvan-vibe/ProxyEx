import React, { useRef, useState } from 'react';
import {
  Zap,
  Cpu,
  RefreshCw,
  Download,
  Upload,
  Check,
  Copy,
  AlertCircle,
  ShieldAlert,
} from 'lucide-react';
import type { AppState, AutoConnectSettings, BridgeStatus } from '../shared/types';

interface SettingsPanelProps {
  state: AppState;
  bridge: BridgeStatus;
  onUpdateAutoConnect: (next: AutoConnectSettings) => void;
  onToggleWebRtcProtection: (enabled: boolean) => void;
  onReconnectBridge: () => Promise<void>;
  onImportState: (json: string) => { ok: boolean; error?: string };
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  state,
  bridge,
  onUpdateAutoConnect,
  onToggleWebRtcProtection,
  onReconnectBridge,
  onImportState,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const extensionId =
    typeof chrome !== 'undefined' && chrome.runtime?.id
      ? chrome.runtime.id
      : '<YOUR_EXTENSION_ID>';

  const installCmd = `powershell -ExecutionPolicy Bypass -File .\\scripts\\install-bridge.ps1 -ExtensionId ${extensionId}`;

  const handleCopyCmd = async () => {
    await navigator.clipboard.writeText(installCmd);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  const handleReconnect = async () => {
    setReconnecting(true);
    try {
      await onReconnectBridge();
    } finally {
      setReconnecting(false);
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `proxyex-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = onImportState(text);
    setImportMsg({
      ok: res.ok,
      text: res.ok ? 'Backup imported successfully.' : res.error ?? 'Invalid backup file.',
    });
    e.target.value = '';
  };

  return (
    <div className="space-y-3">
      {/* WebRTC Leak Protection */}
      <label className="flex items-center justify-between gap-2 rounded-xl border border-[#272A38] bg-[#181A22] p-3">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="h-4 w-4 text-[#818CF8]" />
          <div>
            <div className="text-xs font-medium text-[#F4F5F7]">
              Block WebRTC IP Leaks
            </div>
            <div className="text-[11px] text-[#9CA3AF]">
              Hides your real IP from WebRTC while a proxy is active
            </div>
          </div>
        </div>
        <input
          type="checkbox"
          checked={state.blockWebRtcLeak}
          onChange={(e) => onToggleWebRtcProtection(e.target.checked)}
          className="h-4 w-4 accent-[#5E6AD2]"
        />
      </label>

      {/* Auto-connect */}
      <div className="rounded-xl border border-[#272A38] bg-[#181A22] p-3">
        <label className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Zap className="h-4 w-4 text-[#818CF8]" />
            <div>
              <div className="text-xs font-medium text-[#F4F5F7]">
                Auto-Connect on Chrome Open
              </div>
              <div className="text-[11px] text-[#9CA3AF]">
                Reconnect automatically when Chrome launches
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={state.autoConnect.enabled}
            onChange={(e) =>
              onUpdateAutoConnect({
                ...state.autoConnect,
                enabled: e.target.checked,
              })
            }
            className="h-4 w-4 accent-[#5E6AD2]"
          />
        </label>

        {state.autoConnect.enabled && (
          <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3">
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#272A38] bg-[#111217] p-1">
              <button
                type="button"
                onClick={() =>
                  onUpdateAutoConnect({ ...state.autoConnect, mode: 'last_used' })
                }
                className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                  state.autoConnect.mode === 'last_used'
                    ? 'bg-[#5E6AD2] text-white'
                    : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
                }`}
              >
                Last Used
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateAutoConnect({
                    ...state.autoConnect,
                    mode: 'specific',
                    proxyId: state.autoConnect.proxyId ?? state.proxies[0]?.id,
                  })
                }
                className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                  state.autoConnect.mode === 'specific'
                    ? 'bg-[#5E6AD2] text-white'
                    : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
                }`}
              >
                Specific Proxy
              </button>
            </div>

            {state.autoConnect.mode === 'specific' && (
              <select
                value={state.autoConnect.proxyId ?? ''}
                onChange={(e) =>
                  onUpdateAutoConnect({
                    ...state.autoConnect,
                    proxyId: e.target.value || undefined,
                  })
                }
                aria-label="Default proxy for auto-connect"
                className="w-full rounded-xl border border-[#272A38] bg-[#111217] px-2.5 py-2 text-xs text-[#F4F5F7] focus:border-[#5E6AD2] focus:outline-none"
              >
                <option value="">Select a proxy...</option>
                {state.proxies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.protocol.toUpperCase()} — {p.host}:{p.port})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      {/* Rust Helper Status */}
      <div className="rounded-xl border border-[#272A38] bg-[#181A22] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-4 w-4 text-sky-400" />
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#F4F5F7]">
                Rust SOCKS5 Helper
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    bridge.connected ? 'bg-sky-400' : 'bg-amber-400'
                  }`}
                />
              </div>
              <div className="font-mono text-[11px] text-[#9CA3AF]">
                {bridge.connected
                  ? `Connected · 127.0.0.1:${bridge.port}`
                  : 'Not connected · needed for SOCKS5 auth'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleReconnect}
            disabled={reconnecting}
            title="Check helper connection"
            aria-label="Reconnect Rust helper"
            className="rounded-lg border border-[#272A38] bg-[#111217] p-1.5 text-[#9CA3AF] transition-colors hover:border-[#373B4E] hover:text-[#F4F5F7]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {!bridge.connected && (
          <div className="mt-2.5 space-y-2 border-t border-white/[0.06] pt-2.5">
            <p className="text-[11px] leading-relaxed text-[#9CA3AF]">
              Run this once in PowerShell inside the ProxyEx folder:
            </p>
            <div className="flex items-center gap-1.5 rounded-lg border border-[#272A38] bg-[#111217] p-2">
              <code className="min-w-0 flex-1 truncate font-mono text-[10px] text-[#A5B4FC]">
                {installCmd}
              </code>
              <button
                type="button"
                onClick={handleCopyCmd}
                aria-label="Copy install command"
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#20232E] px-2 py-1 text-[10px] font-medium text-[#F4F5F7] hover:bg-[#2C3040]"
              >
                {copiedCmd ? (
                  <>
                    <Check className="h-3 w-3 text-sky-400" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Copy
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Backup / Restore */}
      <div className="rounded-xl border border-[#272A38] bg-[#181A22] p-3">
        <div className="mb-2 text-xs font-medium text-[#F4F5F7]">Backup &amp; Restore</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#272A38] bg-[#111217] px-3 py-2 text-xs font-medium text-[#E5E7EB] transition-colors hover:bg-[#20232E]"
          >
            <Download className="h-3.5 w-3.5 text-[#9CA3AF]" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#272A38] bg-[#111217] px-3 py-2 text-xs font-medium text-[#E5E7EB] transition-colors hover:bg-[#20232E]"
          >
            <Upload className="h-3.5 w-3.5 text-[#9CA3AF]" />
            Import JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>

        {importMsg && (
          <div
            className={`mt-2 flex items-center gap-1.5 text-[11px] ${
              importMsg.ok ? 'text-sky-400' : 'text-rose-400'
            }`}
          >
            {importMsg.ok ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5" />
            )}
            <span>{importMsg.text}</span>
          </div>
        )}
      </div>
    </div>
  );
};
