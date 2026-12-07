import React, { useState } from 'react';
import {
  Shield,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  ArrowRight,
  Server,
} from 'lucide-react';
import { ProxyCard } from '../components/ProxyCard';
import { ProxyModal } from '../components/ProxyModal';
import { RulesPanel } from '../components/RulesPanel';
import { SettingsPanel } from '../components/SettingsPanel';
import { useProxyEx } from '../hooks/useProxyEx';
import { testPatternMatch } from '../shared/proxyParser';
import type { ProxyProfile } from '../shared/types';

export const OptionsApp: React.FC = () => {
  const {
    state,
    bridge,
    bannerError,
    testingAll,
    connectProxy,
    disconnectProxy,
    saveProxy,
    deleteProxy,
    testProxy,
    testAllProxies,
    changeRoutingMode,
    addRule,
    toggleRule,
    deleteRule,
    toggleBypassLocal,
    toggleWebRtcLeakProtection,
    updateAutoConnect,
    reconnectBridge,
    importStateJson,
  } = useProxyEx();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProxy, setEditingProxy] = useState<ProxyProfile | null>(null);
  const [testUrl, setTestUrl] = useState('https://ipleak.net');

  const activeProxy = state.activeProxyId
    ? state.proxies.find((p) => p.id === state.activeProxyId) ?? null
    : null;

  const evaluateUrl = (rawUrl: string): { routedViaProxy: boolean; reason: string } => {
    const normalized = rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`;
    const rules =
      state.routingMode === 'include' ? state.includeRules : state.bypassRules;
    const matchedRule = rules.find(
      (r) => r.enabled && testPatternMatch(r.pattern, normalized)
    );

    if (state.routingMode === 'include') {
      return matchedRule
        ? { routedViaProxy: true, reason: `Matched include rule "${matchedRule.pattern}"` }
        : { routedViaProxy: false, reason: 'No include rule matched → Direct' };
    }
    return matchedRule
      ? { routedViaProxy: false, reason: `Matched bypass rule "${matchedRule.pattern}" → Direct` }
      : { routedViaProxy: true, reason: 'Not in bypass list → Routed via active proxy' };
  };

  const preview = testUrl.trim() ? evaluateUrl(testUrl.trim()) : null;

  return (
    <div className="min-h-screen bg-[#111217] text-[#F4F5F7]">
      <header className="border-b border-white/[0.07] bg-[#181A22]">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#5E6AD2]/40 bg-[#5E6AD2]/15 text-[#A5B4FC]">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-heading text-base font-semibold text-[#F4F5F7]">
                ProxyEx Dashboard
              </h1>
              <p className="text-xs text-[#9CA3AF]">
                Browser-only HTTP / HTTPS / SOCKS5 proxy manager
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
              activeProxy
                ? 'border-[#5E6AD2]/40 bg-[#5E6AD2]/15 text-[#A5B4FC]'
                : 'border-[#272A38] bg-[#111217] text-[#9CA3AF]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                activeProxy ? 'bg-[#60A5FA]' : 'bg-[#4B5563]'
              }`}
            />
            {activeProxy ? `Connected · ${activeProxy.name}` : 'Direct (Off)'}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-6">
        {bannerError && (
          <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {bannerError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-3 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-sm font-semibold text-[#F4F5F7]">
                Proxies ({state.proxies.length})
              </h2>
              <div className="flex items-center gap-2">
                {state.proxies.length > 0 && (
                  <button
                    type="button"
                    onClick={testAllProxies}
                    disabled={testingAll}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#272A38] bg-[#181A22] px-3 py-1.5 text-xs font-medium text-[#E5E7EB] hover:bg-[#20232E]"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${testingAll ? 'animate-spin text-[#818CF8]' : ''}`}
                    />
                    Test All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingProxy(null);
                    setModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#5E6AD2] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#6E7BF2]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Proxy
                </button>
              </div>
            </div>

            {state.proxies.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#272A38] bg-[#181A22]/50 px-6 py-12 text-center">
                <Server className="mx-auto h-9 w-9 text-[#4B5563]" />
                <p className="mt-3 text-sm font-medium text-[#F4F5F7]">No proxies yet</p>
                <p className="mt-1 text-xs text-[#9CA3AF]">
                  Click &ldquo;Add Proxy&rdquo; and paste{' '}
                  <code className="font-mono text-[#A5B4FC]">socks5://user:pass@ip:port</code>.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {state.proxies.map((proxy) => (
                  <ProxyCard
                    key={proxy.id}
                    proxy={proxy}
                    isActive={state.activeProxyId === proxy.id}
                    onConnect={connectProxy}
                    onDisconnect={disconnectProxy}
                    onTest={testProxy}
                    onEdit={(p) => {
                      setEditingProxy(p);
                      setModalOpen(true);
                    }}
                    onDelete={deleteProxy}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="space-y-5 lg:col-span-5">
            <RulesPanel
              state={state}
              onChangeMode={changeRoutingMode}
              onAddRule={addRule}
              onToggleRule={toggleRule}
              onDeleteRule={deleteRule}
              onToggleBypassLocal={toggleBypassLocal}
            />

            <div className="rounded-xl border border-[#272A38] bg-[#181A22] p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#F4F5F7]">
                <Search className="h-3.5 w-3.5 text-[#818CF8]" />
                Live Rule Tester
              </div>
              <input
                type="text"
                value={testUrl}
                onChange={(e) => setTestUrl(e.target.value)}
                placeholder="Type any website URL to test..."
                className="w-full rounded-xl border border-[#272A38] bg-[#111217] px-3 py-2 font-mono text-xs text-[#F4F5F7] placeholder-[#4B5563] focus:border-[#5E6AD2] focus:outline-none"
              />
              {preview && (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-[#111217] px-3 py-2 text-xs">
                  <span className="truncate text-[#9CA3AF]">{preview.reason}</span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ${
                      preview.routedViaProxy
                        ? 'bg-[#5E6AD2]/20 text-[#A5B4FC]'
                        : 'bg-white/[0.07] text-[#E5E7EB]'
                    }`}
                  >
                    {preview.routedViaProxy ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" /> PROXY
                      </>
                    ) : (
                      <>
                        <ArrowRight className="h-3 w-3" /> DIRECT
                      </>
                    )}
                  </span>
                </div>
              )}
            </div>

            <SettingsPanel
              state={state}
              bridge={bridge}
              onUpdateAutoConnect={updateAutoConnect}
              onToggleWebRtcProtection={toggleWebRtcLeakProtection}
              onReconnectBridge={reconnectBridge}
              onImportState={importStateJson}
            />
          </section>
        </div>
      </main>

      {modalOpen && (
        <ProxyModal
          initial={editingProxy}
          bridgeConnected={bridge.connected}
          onSave={async (draft, existingId) => {
            await saveProxy(draft, existingId);
            setModalOpen(false);
          }}
          onClose={() => setModalOpen(false)}
        />
      )}
    </div>
  );
};
