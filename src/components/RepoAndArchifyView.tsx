import React, { useMemo, useState } from 'react';
import { ArchitectureBlueprint } from '../types/architecture';
import { generateRepositoryLayout } from '../engine/repoGenerator';
import { SourceCodeScannerPanel } from './SourceCodeScannerPanel';
import { Check, Copy, FileCode2, FolderGit2 } from 'lucide-react';

interface RepoAndArchifyViewProps {
  blueprint: ArchitectureBlueprint;
  onLoadScannedBlueprint: (bp: ArchitectureBlueprint) => void;
}

export const RepoAndArchifyView: React.FC<RepoAndArchifyViewProps> = ({
  blueprint,
  onLoadScannedBlueprint,
}) => {
  const files = useMemo(() => generateRepositoryLayout(blueprint), [blueprint]);
  const [selectedPath, setSelectedPath] = useState<string>('ARCHIFY.md');
  const [mode, setMode] = useState<'scaffold' | 'reverse-scan'>('scaffold');
  const [copied, setCopied] = useState<boolean>(false);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleCopyFile = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-950 overflow-hidden">
      {/* Sub-view Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            01. Codebase Layout, Polyglot Source Code Scanner &amp; Archify Synthesis
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Synchronizes {blueprint.paradigm} repository scaffolding and scans polyglot source files (Python, Rust, TypeScript, JavaScript, HTML, CSS, Go, C/C++, Lean4, Java, SQL).
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            data-testid="tab-repo-scaffold"
            onClick={() => setMode('scaffold')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              mode === 'scaffold'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Generated Repository ({files.length} files)
          </button>
          <button
            type="button"
            data-testid="tab-polyglot-source-scanner"
            onClick={() => setMode('reverse-scan')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              mode === 'reverse-scan'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Polyglot Source Code Scanner
          </button>
        </div>
      </div>

      {mode === 'scaffold' ? (
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* Left File Explorer */}
          <div className="w-full lg:w-[320px] shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-y-auto">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <FolderGit2 className="w-3.5 h-3.5 text-sky-500" />
              <span>{blueprint.id}/</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {files.map((file) => {
                const isSelected = activeFile?.path === file.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={`w-full text-left px-4 py-2.5 transition-colors flex items-start gap-2.5 ${
                      isSelected
                        ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <FileCode2 className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-medium truncate">{file.path}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {file.summary}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Source Code & Markdown Viewer */}
          <div className="flex-1 flex flex-col overflow-hidden bg-slate-950">
            {activeFile && (
              <>
                <div className="flex items-center justify-between px-5 py-2.5 border-b border-slate-800 bg-slate-900 text-xs">
                  <div className="text-slate-300 font-mono truncate">
                    <span>{activeFile.path}</span>
                    <span aria-hidden="true" className="mx-2 text-slate-600">
                      ·
                    </span>
                    <span className="text-slate-400 font-sans">{activeFile.summary}</span>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyFile}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copied ? 'Copied File' : 'Copy File'}
                  </button>
                </div>

                <pre className="flex-1 overflow-auto p-5 text-xs font-mono text-slate-200 leading-relaxed">
                  <code>{activeFile.content}</code>
                </pre>
              </>
            )}
          </div>
        </div>
      ) : (
        <SourceCodeScannerPanel onLoadScannedBlueprint={onLoadScannedBlueprint} />
      )}
    </div>
  );
};
