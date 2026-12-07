import React, { useState } from 'react';
import { Plus, Trash2, Shield, Filter, Network } from 'lucide-react';
import { normalizeRulePattern } from '../shared/proxyParser';
import type { AppState, RoutingMode, SiteRule } from '../shared/types';

interface RulesPanelProps {
  state: AppState;
  onChangeMode: (mode: RoutingMode) => void;
  onAddRule: (pattern: string) => void;
  onToggleRule: (id: string) => void;
  onDeleteRule: (id: string) => void;
  onToggleBypassLocal: (enabled: boolean) => void;
}

export const RulesPanel: React.FC<RulesPanelProps> = ({
  state,
  onChangeMode,
  onAddRule,
  onToggleRule,
  onDeleteRule,
  onToggleBypassLocal,
}) => {
  const [input, setInput] = useState('');

  const rules: SiteRule[] =
    state.routingMode === 'include' ? state.includeRules : state.bypassRules;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeRulePattern(input);
    if (!cleaned) return;
    onAddRule(cleaned);
    setInput('');
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[#272A38] bg-[#181A22] p-3">
        <span className="mb-2 block text-xs font-medium text-[#F4F5F7]">
          Routing Mode
        </span>
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#272A38] bg-[#111217] p-1">
          <button
            type="button"
            onClick={() => onChangeMode('bypass')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-all ${
              state.routingMode === 'bypass'
                ? 'bg-[#5E6AD2] text-white'
                : 'text-[#9CA3AF] hover:bg-white/[0.04] hover:text-[#F4F5F7]'
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            Bypass Sites
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('include')}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-all ${
              state.routingMode === 'include'
                ? 'bg-[#5E6AD2] text-white'
                : 'text-[#9CA3AF] hover:bg-white/[0.04] hover:text-[#F4F5F7]'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            Only Listed Sites
          </button>
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-[#9CA3AF]">
          {state.routingMode === 'bypass'
            ? 'All Chrome tabs use the active proxy except the sites listed below.'
            : 'Only the sites listed below use the active proxy. Everything else connects directly.'}
        </p>
      </div>

      <form onSubmit={handleAdd} className="flex gap-1.5">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="example.com or *.example.com"
          aria-label="Website domain or wildcard pattern"
          className="min-w-0 flex-1 rounded-xl border border-[#272A38] bg-[#181A22] px-3 py-2 font-mono text-xs text-[#F4F5F7] placeholder-[#4B5563] focus:border-[#5E6AD2] focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#5E6AD2] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6E7BF2]"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </form>

      <div className="space-y-1.5">
        {rules.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#272A38] bg-[#181A22]/50 px-4 py-6 text-center">
            <p className="text-xs font-medium text-[#9CA3AF]">
              {state.routingMode === 'include'
                ? 'No included sites yet'
                : 'No bypassed sites yet'}
            </p>
            <p className="mt-1 text-[11px] text-[#6B7280]">
              {state.routingMode === 'include'
                ? 'Add a domain above to proxy only that site.'
                : 'Add domains you want Chrome to open directly.'}
            </p>
          </div>
        ) : (
          rules.map((rule) => (
            <div
              key={rule.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-[#272A38] bg-[#181A22] px-3 py-2"
            >
              <label className="flex min-w-0 flex-1 items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={() => onToggleRule(rule.id)}
                  className="h-3.5 w-3.5 accent-[#5E6AD2]"
                />
                <span
                  className={`truncate font-mono text-xs ${
                    rule.enabled ? 'text-[#F4F5F7]' : 'text-[#6B7280] line-through'
                  }`}
                >
                  {rule.pattern}
                </span>
              </label>

              <button
                type="button"
                onClick={() => onDeleteRule(rule.id)}
                aria-label={`Remove rule ${rule.pattern}`}
                className="rounded-lg p-1 text-[#6B7280] transition-colors hover:bg-rose-500/15 hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
      </div>

      <label className="flex items-center justify-between rounded-xl border border-[#272A38] bg-[#181A22] px-3 py-2.5">
        <div className="flex items-center gap-2.5">
          <Network className="h-4 w-4 text-[#9CA3AF]" />
          <div>
            <div className="text-xs font-medium text-[#F4F5F7]">Bypass Local &amp; LAN</div>
            <div className="text-[11px] text-[#6B7280]">
              Direct for localhost, 127.0.0.1, 192.168.x.x
            </div>
          </div>
        </div>
        <input
          type="checkbox"
          checked={state.bypassLocalAddresses}
          onChange={(e) => onToggleBypassLocal(e.target.checked)}
          className="h-4 w-4 accent-[#5E6AD2]"
        />
      </label>
    </div>
  );
};
