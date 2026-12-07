import React, { useEffect, useState } from 'react';
import {
  Shield,
  Plus,
  RefreshCw,
  Settings,
  Filter,
  Server,
  ExternalLink,
  Globe,
  Activity,
  Zap,
  AlertCircle,
  Check,
  X,
} from 'lucide-react';
import { ProxyCard } from '../components/ProxyCard';
import { ProxyModal } from '../components/ProxyModal';
import { RulesPanel } from '../components/RulesPanel';
import { SettingsPanel } from '../components/SettingsPanel';
import { useProxyEx } from '../hooks/useProxyEx';
import { extractDomainFromUrl } from '../shared/proxyParser';
import type { ProxyProfile } from '../shared/types';

type Tab = 'proxies' | 'rules' | 'settings';

export const App: React.FC = () => {
  const {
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
  } = useProxyEx();

  const [tab, setTab] = useState<Tab>('proxies');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProxy, setEditingProxy] = useState<ProxyProfile | null>(null);
  const [currentDomain, setCurrentDomain] = useState<string | null>(null);

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const url = tabs[0]?.url;
        setCurrentDomain(url ? extractDomainFromUrl(url) : null);
      });
    }
  }, []);

  const activeProxy = state.activeProxyId
    ? state.proxies.find((p) => p.id === state.activeProxyId) ?? null
    : null;

  const activeRules =
    state.routingMode === 'include' ? state.includeRules : state.bypassRules;
  const isCurrentDomainListed = Boolean(
    currentDomain &&
      activeRules.some((r) => r.pattern.toLowerCase() === currentDomain && r.enabled)
  );

  const openAddModal = () => {
    setEditingProxy(null);
    setModalOpen(true);
  };

  const openEditModal = (proxy: ProxyProfile) => {
    setEditingProxy(proxy);
    setModalOpen(true);
  };

  const handleTogglePower = () => {
    if (activeProxy) {
      disconnectProxy();
      return;
    }
    const target =
      state.lastConnectedProxyId &&
      state.proxies.some((p) => p.id === state.lastConnectedProxyId)
        ? state.lastConnectedProxyId
        : state.proxies[0]?.id;
    if (target) connectProxy(target);
  };

  return (
    <div className="flex h-[560px] w-[390px] flex-col bg-[#111217] text-[#F4F5F7]">
      {/* Minimal Header */}
      <header className="flex items-center justify-between px-4 pb-2.5 pt-3.5">
        <div className="flex items-center gap-2">
          <div
            className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
              activeProxy
                ? 'border-[#5E6AD2]/50 bg-[#5E6AD2]/15 text-[#A5B4FC]'
                : 'border-[#272A38] bg-[#181A22] text-[#9CA3AF]'
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
          </div>
          <div className="flex items-center gap-2">
            <h1 className="font-heading text-[15px] font-semibold tracking-tight text-[#F4F5F7]">
              ProxyEx
            </h1>
            {state.autoConnect.enabled && (
              <span
                title="Auto-connect enabled on Chrome startup"
                className="inline-flex items-center gap-0.5 rounded-md bg-[#5E6AD2]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#A5B4FC]"
              >
                <Zap className="h-2.5 w-2.5" /> Auto
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => chrome.runtime.openOptionsPage()}
          title="Open full dashboard"
          aria-label="Open full options page"
          className="rounded-lg p-1.5 text-[#9CA3AF] transition-colors hover:bg-white/[0.06] hover:text-[#F4F5F7]"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </header>

      {/* Connection Status Card with sleek iOS-style switch */}
      <section className="px-4 pb-3">
        <div
          className={`rounded-2xl border p-3.5 transition-all ${
            activeProxy
              ? 'border-[#5E6AD2]/45 bg-gradient-to-br from-[#1C1F30] to-[#181A22]'
              : 'border-[#272A38] bg-[#181A22]'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full transition-colors ${
                    activeProxy
                      ? 'bg-[#60A5FA] shadow-[0_0_8px_rgba(96,165,250,0.7)]'
                      : 'bg-[#4B5563]'
                  }`}
                />
                <span className="truncate text-[13px] font-medium text-[#F4F5F7]">
                  {activeProxy ? activeProxy.name : 'Direct Connection'}
                </span>
              </div>

              {activeProxy ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-2.5 pl-4 font-mono text-[11px] text-[#9CA3AF]">
                  <span className="inline-flex items-center gap-1 text-[#E5E7EB]">
                    <Globe className="h-3 w-3 text-[#818CF8]" />
                    {activeProxy.lastCheck?.ip ?? activeProxy.host}
                    {activeProxy.lastCheck?.countryCode
                      ? ` · ${activeProxy.lastCheck.countryCode}`
                      : ''}
                  </span>
                  {typeof activeProxy.lastCheck?.pingMs === 'number' && (
                    <span className="inline-flex items-center gap-1 text-sky-300">
                      <Activity className="h-3 w-3" />
                      {activeProxy.lastCheck.pingMs} ms
                    </span>
                  )}
                </div>
              ) : (
                <p className="mt-1 pl-4 text-[11px] text-[#6B7280]">
                  Chrome is connected directly without a proxy
                </p>
              )}
            </div>

            {/* Sleek pill toggle switch */}
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(activeProxy)}
              aria-label={activeProxy ? 'Turn proxy off' : 'Turn proxy on'}
              disabled={!activeProxy && state.proxies.length === 0}
              onClick={handleTogglePower}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 disabled:opacity-35 ${
                activeProxy
                  ? 'border-[#6E7BF2] bg-[#5E6AD2]'
                  : 'border-[#373B4E] bg-[#111217]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                  activeProxy ? 'translate-x-5.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Current site quick rule */}
          {currentDomain && (
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#9CA3AF]">
                {currentDomain}
              </span>
              <button
                type="button"
                onClick={() =>
                  isCurrentDomainListed
                    ? removeRuleByPattern(currentDomain)
                    : addRule(currentDomain)
                }
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                  isCurrentDomainListed
                    ? 'bg-[#5E6AD2]/20 text-[#A5B4FC] hover:bg-rose-500/15 hover:text-rose-300'
                    : 'bg-white/[0.06] text-[#E5E7EB] hover:bg-white/[0.11]'
                }`}
              >
                {isCurrentDomainListed ? (
                  <>
                    <Check className="h-3 w-3" />
                    {state.routingMode === 'include' ? 'Included' : 'Bypassed'}
                  </>
                ) : (
                  <>
                    <Plus className="h-3 w-3" />
                    {state.routingMode === 'include' ? 'Include site' : 'Bypass site'}
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Segmented Navigation Pill */}
        <nav
          aria-label="Main navigation"
          className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-[#272A38] bg-[#181A22] p-1"
        >
          {(
            [
              { id: 'proxies', label: 'Proxies', icon: Server },
              { id: 'rules', label: 'Rules', icon: Filter },
              { id: 'settings', label: 'Settings', icon: Settings },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-all ${
                  active
                    ? 'bg-[#262A3A] text-[#F4F5F7] shadow-xs'
                    : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#818CF8]' : ''}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {bannerError && (
          <div className="mt-2.5 flex items-start justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
            <div className="flex items-start gap-1.5">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span>{bannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              aria-label="Dismiss error"
              className="text-rose-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Scrollable Content */}
      <main className="flex-1 overflow-y-auto px-4 pb-4">
        {tab === 'proxies' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                Saved ({state.proxies.length})
              </span>
              <div className="flex items-center gap-1.5">
                {state.proxies.length > 0 && (
                  <button
                    type="button"
                    onClick={testAllProxies}
                    disabled={testingAll}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#272A38] bg-[#181A22] px-2.5 py-1 text-[11px] font-medium text-[#E5E7EB] transition-colors hover:bg-[#20232E] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${testingAll ? 'animate-spin text-[#818CF8]' : ''}`}
                    />
                    Test All
                  </button>
                )}
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#5E6AD2] px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-[#6E7BF2]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
            </div>

            {state.proxies.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#272A38] bg-[#181A22]/50 px-4 py-8 text-center">
                <Server className="mx-auto h-7 w-7 text-[#4B5563]" />
                <p className="mt-2.5 text-xs font-medium text-[#F4F5F7]">
                  No proxies saved yet
                </p>
                <p className="mt-1 text-[11px] text-[#9CA3AF]">
                  Paste <code className="font-mono text-[#A5B4FC]">socks5://user:pass@ip:port</code>{' '}
                  or add an HTTP/HTTPS proxy.
                </p>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl bg-[#5E6AD2] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6E7BF2]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Proxy
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {state.proxies.map((proxy) => (
                  <ProxyCard
                    key={proxy.id}
                    proxy={proxy}
                    isActive={state.activeProxyId === proxy.id}
                    onConnect={connectProxy}
                    onDisconnect={disconnectProxy}
                    onTest={testProxy}
                    onEdit={openEditModal}
                    onDelete={deleteProxy}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'rules' && (
          <RulesPanel
            state={state}
            onChangeMode={changeRoutingMode}
            onAddRule={addRule}
            onToggleRule={toggleRule}
            onDeleteRule={deleteRule}
            onToggleBypassLocal={toggleBypassLocal}
          />
        )}

        {tab === 'settings' && (
          <SettingsPanel
            state={state}
            bridge={bridge}
            onUpdateAutoConnect={updateAutoConnect}
            onToggleWebRtcProtection={toggleWebRtcLeakProtection}
            onReconnectBridge={reconnectBridge}
            onImportState={importStateJson}
          />
        )}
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
