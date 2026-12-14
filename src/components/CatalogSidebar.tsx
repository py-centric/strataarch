import React, { useState } from 'react';
import { ComponentCatalogItem, DeploymentEnvironment } from '../types/architecture';
import { COMPONENT_CATALOG, PROVIDER_META } from '../engine/catalogAndTemplates';
import { ArchShapeGlyph } from './ArchShapeGlyph';
import { Plus, Search } from 'lucide-react';

interface CatalogSidebarProps {
  onAddComponent: (item: ComponentCatalogItem) => void;
}

export const CatalogSidebar: React.FC<CatalogSidebarProps> = ({ onAddComponent }) => {
  const [providerFilter, setProviderFilter] = useState<'all' | DeploymentEnvironment>('all');
  const [query, setQuery] = useState<string>('');

  const filtered = COMPONENT_CATALOG.filter((item) => {
    const matchProv = providerFilter === 'all' || item.provider === providerFilter;
    const q = query.trim().toLowerCase();
    const matchQuery =
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.serviceType.toLowerCase().includes(q) ||
      item.runtime.toLowerCase().includes(q) ||
      item.libraries.some((lib) => lib.toLowerCase().includes(q));
    return matchProv && matchQuery;
  });

  return (
    <aside className="w-full lg:w-[228px] shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-hidden">
      <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Shape Stencils
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Drag to canvas
          </span>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="catalog-search" className="sr-only">
            Filter components by provider, service, or library
          </label>
          <input
            id="catalog-search"
            type="text"
            placeholder="Search AWS, Rust, Tokio, GCP..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full pl-8 pr-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </div>

        {/* Interactive Filter Segmented Buttons */}
        <div className="flex flex-wrap gap-1">
          {(['all', 'aws', 'gcp', 'azure', 'on-prem', 'hybrid'] as const).map((prov) => (
            <button
              key={prov}
              type="button"
              onClick={() => setProviderFilter(prov)}
              className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                providerFilter === prov
                  ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {prov === 'all' ? 'All' : PROVIDER_META[prov].shortLabel}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
        {filtered.map((item) => {
          const prov = PROVIDER_META[item.provider];
          return (
            <div
              key={item.key}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-strata-component', JSON.stringify(item));
              }}
              className="p-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-grab active:cursor-grabbing flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border"
                  style={{
                    backgroundColor: `${prov.accentHex}16`,
                    borderColor: `${prov.accentHex}40`,
                  }}
                >
                  <ArchShapeGlyph category={item.category} color={prov.accentHex} size={20} />
                </div>

                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    <span style={{ color: prov.accentHex }} className="font-semibold">
                      {prov.shortLabel}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{item.runtime === 'managed' ? item.category : item.runtime}</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {item.name}
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-label={`Add ${item.name} to architecture`}
                onClick={() => onAddComponent(item)}
                className="p-1.5 rounded bg-slate-100 hover:bg-sky-600 hover:text-white dark:bg-slate-800 dark:hover:bg-sky-600 text-slate-700 dark:text-slate-300 transition-colors shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching cloud or software components.
          </div>
        )}
      </div>
    </aside>
  );
};
