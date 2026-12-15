import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchitectureBlueprint,
  ComplianceReport,
  PerformanceReport,
} from '../types/architecture';
import { BlueprintCostSummary, formatUsd } from '../engine/costCalculator';
import { GlobalSearchMatch, searchBlueprintNodes } from '../engine/globalBlueprintSearch';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { ArrowUpRight, Search, X } from 'lucide-react';

interface GlobalSearchBarProps {
  blueprint: ArchitectureBlueprint;
  perfReport: PerformanceReport;
  complianceReport: ComplianceReport;
  costSummary: BlueprintCostSummary;
  selectedNodeId: string | null;
  onSelectMatch: (match: GlobalSearchMatch) => void;
}

export const GlobalSearchBar: React.FC<GlobalSearchBarProps> = ({
  blueprint,
  perfReport,
  complianceReport,
  costSummary,
  selectedNodeId,
  onSelectMatch,
}) => {
  const [query, setQuery] = useState<string>('');
  const [open, setOpen] = useState<boolean>(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const matches = useMemo(
    () => searchBlueprintNodes(blueprint, query, perfReport, complianceReport, costSummary),
    [blueprint, complianceReport, costSummary, perfReport, query],
  );

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, blueprint.id]);

  // Global Cmd+K / Ctrl+K shortcut to focus top-bar search
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  const commitSelection = (match: GlobalSearchMatch) => {
    onSelectMatch(match);
    setOpen(false);
    setQuery('');
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setHighlightedIndex((prev) => (matches.length === 0 ? 0 : (prev + 1) % matches.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setHighlightedIndex((prev) =>
        matches.length === 0 ? 0 : (prev - 1 + matches.length) % matches.length,
      );
    } else if (e.key === 'Enter' && open && matches.length > 0) {
      e.preventDefault();
      const chosen = matches[Math.min(highlightedIndex, matches.length - 1)];
      if (chosen) commitSelection(chosen);
    } else if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <div ref={containerRef} className="relative w-32 sm:w-52 lg:w-60 xl:w-64 min-w-0 shrink">
      <div className="relative flex items-center">
        <Search
          aria-hidden="true"
          className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 pointer-events-none"
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          data-testid="global-search-input"
          aria-label="Search nodes or services across blueprint"
          aria-expanded={open}
          aria-controls="global-blueprint-search-listbox"
          aria-autocomplete="list"
          placeholder="Search nodes, services..."
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="w-full pl-8 pr-12 py-1.5 rounded-lg text-xs bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500 transition-colors"
        />

        {query ? (
          <button
            type="button"
            aria-label="Clear global search"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="absolute right-2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <kbd
            aria-hidden="true"
            className="hidden sm:inline-block absolute right-2 text-[10px] font-mono text-slate-400 dark:text-slate-500 pointer-events-none"
          >
            Ctrl K
          </kbd>
        )}
      </div>

      {open && (
        <div
          id="global-blueprint-search-listbox"
          role="listbox"
          data-testid="global-search-results"
          className="absolute right-0 mt-1.5 w-[390px] max-w-[92vw] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl z-50 overflow-hidden"
        >
          <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span className="truncate font-medium text-slate-700 dark:text-slate-300">
              {blueprint.name}
            </span>
            <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
              {matches.length} / {blueprint.nodes.length} nodes
            </span>
          </div>

          {matches.length === 0 ? (
            <div
              data-testid="global-search-empty"
              className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1"
            >
              <div className="font-medium text-slate-700 dark:text-slate-300">
                No matching nodes or services
              </div>
              <div>
                Try searching by service name, provider (AWS, Azure, GCP), runtime, or region.
              </div>
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {matches.map((match, idx) => {
                const isActive = idx === highlightedIndex;
                const isSelected = match.node.id === selectedNodeId;
                const providerLabel = PROVIDER_META[match.node.provider]?.shortLabel ?? match.node.provider.toUpperCase();

                return (
                  <button
                    key={match.node.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    data-testid={`global-search-item-${match.node.id}`}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => commitSelection(match)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                      isActive
                        ? 'bg-sky-500/10 dark:bg-sky-500/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {match.node.name}
                        </span>
                        {isSelected && (
                          <span className="text-[10px] font-mono text-sky-600 dark:text-sky-400 whitespace-nowrap shrink-0">
                            · Selected
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {providerLabel} · {match.node.serviceType} · {match.node.region} ·{' '}
                        {match.node.runtime}
                        {match.hasComplianceFlag && (
                          <span className="text-rose-600 dark:text-rose-400 font-medium">
                            {' '}
                            · Policy flag
                          </span>
                        )}
                        {match.exceedsBudget && (
                          <span className="text-rose-600 dark:text-rose-400 font-medium">
                            {' '}
                            · Over cap
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 text-right">
                      <div className="font-mono tabular-nums text-[11px]">
                        <div className="text-slate-800 dark:text-slate-200 font-medium">
                          {formatUsd(match.monthlyCostUsd)}/mo
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {match.p99Ms}ms · {match.node.replicas}x
                        </div>
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="px-3.5 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
            <span>↑↓ Navigate · Enter to jump to node in Studio</span>
            <span>Esc to close</span>
          </div>
        </div>
      )}
    </div>
  );
};
