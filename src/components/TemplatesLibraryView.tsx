import React, { useState } from 'react';
import { ArchitectureBlueprint, SoftwareParadigm } from '../types/architecture';
import { ARCHITECTURE_TEMPLATES, PROVIDER_META } from '../engine/catalogAndTemplates';
import { ArrowUpRight } from 'lucide-react';

interface TemplatesLibraryViewProps {
  activeBlueprintId: string;
  onSelectTemplate: (template: ArchitectureBlueprint) => void;
}

export const TemplatesLibraryView: React.FC<TemplatesLibraryViewProps> = ({
  activeBlueprintId,
  onSelectTemplate,
}) => {
  const [paradigmFilter, setParadigmFilter] = useState<'all' | SoftwareParadigm>('all');

  const visibleTemplates = ARCHITECTURE_TEMPLATES.filter(
    (t) => paradigmFilter === 'all' || t.paradigm === paradigmFilter,
  );

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            03. Reference Architecture &amp; Software Design Pattern Library
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Production-ready multi-cloud, hybrid, and software paradigm blueprints spanning Microservices, Serverless, Event-Driven, Hexagonal OOP, and Functional Mesh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {(['all', 'microservices', 'serverless', 'oop', 'functional'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setParadigmFilter(p)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                paradigmFilter === p
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {p === 'all'
                ? 'All Patterns'
                : p === 'oop'
                  ? 'Hexagonal OOP'
                  : p.charAt(0).toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {visibleTemplates.map((tpl) => {
          const isCurrent = tpl.id === activeBlueprintId;
          const providers = Array.from(
            new Set(tpl.nodes.map((n) => PROVIDER_META[n.provider].shortLabel)),
          );
          const runtimes = Array.from(
            new Set(tpl.nodes.map((n) => n.runtime).filter((r) => r !== 'managed')),
          );

          return (
            <article
              key={tpl.id}
              className={`rounded-lg bg-white dark:bg-slate-900 border p-6 flex flex-col justify-between gap-5 ${
                isCurrent
                  ? 'border-sky-500'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-3">
                {/* Clean Unboxed Metadata Line (Zero-Pill Rule) */}
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  <span className="text-sky-600 dark:text-sky-400 font-semibold">
                    {tpl.paradigm.toUpperCase()}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>{tpl.deploymentStrategy}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums">
                    {tpl.nodes.length} nodes / {tpl.edges.length} links
                  </span>
                </div>

                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {tpl.name}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {tpl.description}
                  </p>
                </div>

                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  Targets: {providers.join(' · ')}
                  {runtimes.length > 0 ? ` | Runtimes: ${runtimes.join(' · ')}` : ''}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                      Architectural Strengths
                    </div>
                    <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                      {tpl.tradeoffs.strengths.map((s, i) => (
                        <li key={i}>• {s}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                      Design Trade-offs
                    </div>
                    <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                      {tpl.tradeoffs.constraints.map((c, i) => (
                        <li key={i}>• {c}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {isCurrent ? 'Currently active in Studio' : 'Ready for 2D/3D synthesis'}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectTemplate(structuredClone(tpl))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  Load into Studio
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
