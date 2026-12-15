import React, { useMemo, useRef, useState } from 'react';
import { ArchitectureBlueprint } from '../types/architecture';
import {
  reverseScanCodebaseToBlueprint,
  SAMPLE_REPO_SCANS,
} from '../engine/repoGenerator';
import {
  parseRawBundleIntoSourceFiles,
  POLYGLOT_SOURCE_SCAN_PRESETS,
  scanSourceCodeFilesToBlueprint,
  SourceCodeFileInput,
  SUPPORTED_SCANNER_LANGUAGES,
} from '../engine/sourceCodeScanner';
import {
  Code2,
  FileCode2,
  FilePlus2,
  FolderUp,
  Sparkles,
  Trash2,
} from 'lucide-react';

interface SourceCodeScannerPanelProps {
  onLoadScannedBlueprint: (bp: ArchitectureBlueprint) => void;
}

export const SourceCodeScannerPanel: React.FC<SourceCodeScannerPanelProps> = ({
  onLoadScannedBlueprint,
}) => {
  const [inputMode, setInputMode] = useState<'source-files' | 'raw-bundle' | 'manifest'>('source-files');
  const [scanName, setScanName] = useState<string>(
    POLYGLOT_SOURCE_SCAN_PRESETS[0].blueprintName,
  );
  const [sourceFiles, setSourceFiles] = useState<SourceCodeFileInput[]>(() =>
    POLYGLOT_SOURCE_SCAN_PRESETS[0].files.map((f) => ({ ...f })),
  );
  const [activeFileIndex, setActiveFileIndex] = useState<number>(0);
  const [newFilePath, setNewFilePath] = useState<string>('');
  const [rawSnippetText, setRawSnippetText] = useState<string>(
    `# === services/verifier/SafetySpec.lean ===
namespace SafetySpec
theorem bounded_queue (n : Nat) : n <= n + 1 := Nat.le_succ n
end SafetySpec

# === services/engine/matcher.rs ===
use axum::{Router, routing::post};
use sqlx::PgPool;
pub async fn run_matcher(_db: PgPool) -> Router {
    Router::new().route("/orders", post(|| async { "matched" }))
}

# === web/console/index.html ===
<!DOCTYPE html>
<html><head><link rel="stylesheet" href="./app.css" /></head>
<body><script type="module" src="./client.ts"></script></body></html>`,
  );
  const [manifestInput, setManifestInput] = useState<string>(SAMPLE_REPO_SCANS[0].manifest);
  const [validationError, setValidationError] = useState<string | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);

  const effectiveFilesForAnalysis = useMemo(() => {
    if (inputMode === 'source-files') return sourceFiles;
    if (inputMode === 'raw-bundle') return parseRawBundleIntoSourceFiles(rawSnippetText);
    return [];
  }, [inputMode, sourceFiles, rawSnippetText]);

  const liveScanReport = useMemo(() => {
    if (inputMode === 'manifest') return null;
    return scanSourceCodeFilesToBlueprint(
      effectiveFilesForAnalysis,
      scanName.trim() || 'Scanned Polyglot Architecture',
    );
  }, [effectiveFilesForAnalysis, inputMode, scanName]);

  const selectedSourceFile =
    sourceFiles[Math.min(activeFileIndex, Math.max(0, sourceFiles.length - 1))] ?? null;

  const handleLoadPolyglotPreset = (presetId: string) => {
    const preset = POLYGLOT_SOURCE_SCAN_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setInputMode('source-files');
    setSourceFiles(preset.files.map((f) => ({ ...f })));
    setScanName(preset.blueprintName);
    setActiveFileIndex(0);
    setValidationError(null);
  };

  const handleUploadLocalFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const loaded: SourceCodeFileInput[] = [];
    const maxFiles = Math.min(fileList.length, 40);
    for (let i = 0; i < maxFiles; i++) {
      const f = fileList[i];
      if (f.size > 512_000) continue; // skip large binary blobs >512KB
      try {
        const content = await f.text();
        if (content.trim().length > 0) {
          const relPath =
            (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
          loaded.push({ path: relPath, content });
        }
      } catch {
        // Ignore unreadable binary file
      }
    }

    if (loaded.length > 0) {
      setInputMode('source-files');
      setSourceFiles((prev) => [...prev, ...loaded]);
      setActiveFileIndex(sourceFiles.length);
      setValidationError(null);
    }
    e.target.value = '';
  };

  const handleAddSourceFile = () => {
    const trimmed = newFilePath.trim();
    if (!trimmed) {
      setValidationError('Enter a file path with extension (e.g. engine/solver.cpp or Spec.lean) to add a file.');
      return;
    }
    if (sourceFiles.some((f) => f.path.toLowerCase() === trimmed.toLowerCase())) {
      setValidationError(`A file at "${trimmed}" already exists in the scan workspace.`);
      return;
    }

    const starterContent = trimmed.endsWith('.lean')
      ? `namespace VerifiedModule\ntheorem invariant_holds : True := trivial\nend VerifiedModule\n`
      : trimmed.endsWith('.rs')
        ? `use tokio::net::TcpListener;\npub async fn serve() {}\n`
        : trimmed.endsWith('.cpp') || trimmed.endsWith('.c')
          ? `#include <cstdint>\nint process_batch(uint32_t count) { return static_cast<int>(count); }\n`
          : trimmed.endsWith('.go')
            ? `package main\nfunc HandleRequest() {}\n`
            : trimmed.endsWith('.java')
              ? `public class ServiceEndpoint {\n  public String health() { return "ok"; }\n}\n`
              : trimmed.endsWith('.py')
                ? `from fastapi import FastAPI\napp = FastAPI()\n`
                : trimmed.endsWith('.html')
                  ? `<!DOCTYPE html>\n<html><body><div id="app"></div></body></html>\n`
                  : trimmed.endsWith('.css')
                    ? `:root { --accent: #0284c7; }\n`
                    : `export function main() {\n  return true;\n}\n`;

    const next = [...sourceFiles, { path: trimmed, content: starterContent }];
    setSourceFiles(next);
    setActiveFileIndex(next.length - 1);
    setNewFilePath('');
    setValidationError(null);
  };

  const handleRemoveFile = (idx: number) => {
    setSourceFiles((prev) => prev.filter((_, i) => i !== idx));
    setActiveFileIndex((prev) => Math.max(0, Math.min(prev, sourceFiles.length - 2)));
  };

  const handleSynthesize = (e: React.FormEvent) => {
    e.preventDefault();
    const targetTitle = scanName.trim();
    if (!targetTitle) {
      setValidationError('Provide a Target Architecture Blueprint Name before synthesizing.');
      return;
    }

    if (inputMode === 'manifest') {
      if (!manifestInput.trim()) {
        setValidationError('Paste at least one repository manifest line before synthesizing.');
        return;
      }
      setValidationError(null);
      const bp = reverseScanCodebaseToBlueprint(manifestInput, targetTitle);
      onLoadScannedBlueprint(bp);
      return;
    }

    if (!liveScanReport || liveScanReport.blueprint.nodes.length === 0) {
      setValidationError('Add or paste at least one non-empty source code file to synthesize an architecture.');
      return;
    }

    setValidationError(null);
    onLoadScannedBlueprint(liveScanReport.blueprint);
  };

  return (
    <div
      data-testid="polyglot-source-scanner-panel"
      className="flex-1 overflow-y-auto p-6 space-y-5"
    >
      {/* Top Control & Supported Languages Strip */}
      <form
        onSubmit={handleSynthesize}
        className="max-w-7xl mx-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap xl:flex-nowrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Polyglot Source Code Scanner · Multi-Language AST &amp; Dependency Synthesis
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Scans real source files across{' '}
              <strong className="text-slate-700 dark:text-slate-300 font-medium">
                {SUPPORTED_SCANNER_LANGUAGES.slice(0, 11)
                  .map((l) => l.label)
                  .join(', ')}
              </strong>
              , Kotlin, C#, Ruby, PHP, SQL, and Terraform/HCL to extract entrypoints, theorems, ORM stores, and service topology.
            </p>
          </div>

          {/* Input Mode Switcher + File Upload */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Source Scan Input Mode"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <button
                type="button"
                data-testid="scanner-mode-files"
                aria-pressed={inputMode === 'source-files'}
                onClick={() => setInputMode('source-files')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  inputMode === 'source-files'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Multi-File Workspace ({sourceFiles.length})
              </button>
              <button
                type="button"
                data-testid="scanner-mode-bundle"
                aria-pressed={inputMode === 'raw-bundle'}
                onClick={() => setInputMode('raw-bundle')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  inputMode === 'raw-bundle'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Paste Multi-File Code
              </button>
              <button
                type="button"
                data-testid="scanner-mode-manifest"
                aria-pressed={inputMode === 'manifest'}
                onClick={() => setInputMode('manifest')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  inputMode === 'manifest'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Tree Manifest
              </button>
            </div>

            <input
              ref={fileUploadRef}
              data-testid="source-code-file-input"
              type="file"
              multiple
              accept=".py,.rs,.ts,.tsx,.js,.jsx,.mjs,.html,.htm,.css,.scss,.go,.c,.h,.cpp,.cc,.cxx,.hpp,.lean,.java,.kt,.cs,.rb,.php,.scala,.swift,.ex,.exs,.sql,.tf,.yaml,.yml,.sh,.toml,.json,.gradle,.xml"
              onChange={handleUploadLocalFiles}
              className="hidden"
            />
            <button
              type="button"
              data-testid="upload-source-files-btn"
              onClick={() => fileUploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderUp className="w-3.5 h-3.5 text-sky-500" />
              <span>Upload Source Files</span>
            </button>
          </div>
        </div>

        {/* Blueprint Title + One-Click Polyglot Presets Bar */}
        <div className="px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
            <label
              htmlFor="scan-blueprint-title"
              className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
            >
              Blueprint Name:
            </label>
            <input
              id="scan-blueprint-title"
              type="text"
              required
              value={scanName}
              onChange={(e) => setScanName(e.target.value)}
              className="w-full max-w-sm px-3 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">Presets:</span>
            {POLYGLOT_SOURCE_SCAN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`polyglot-preset-${preset.id}`}
                onClick={() => handleLoadPolyglotPreset(preset.id)}
                className="px-2.5 py-1.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                {preset.id === 'verified-polyglot-trading-stack'
                  ? '10-Language Verified Stack'
                  : 'Robotics C/C++ & Lean4 Twin'}
              </button>
            ))}
          </div>
        </div>

        {validationError && (
          <div
            role="alert"
            className="px-6 py-2.5 border-b border-red-200 dark:border-red-900/50 bg-red-50/80 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
          >
            {validationError}
          </div>
        )}

        {/* Main Workspace Body */}
        {inputMode === 'source-files' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            {/* Left File List + Add File Input (4 cols) */}
            <div className="lg:col-span-4 flex flex-col bg-white dark:bg-slate-900">
              <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <input
                  type="text"
                  aria-label="New source file path"
                  data-testid="scanner-new-file-path"
                  placeholder="Add file (e.g. proofs/Spec.lean, kernel.cpp)"
                  value={newFilePath}
                  onChange={(e) => setNewFilePath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSourceFile();
                    }
                  }}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  data-testid="scanner-add-file-btn"
                  onClick={handleAddSourceFile}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-medium whitespace-nowrap shrink-0"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[360px] overflow-y-auto">
                {sourceFiles.map((file, idx) => {
                  const fileMeta = liveScanReport?.filesAnalyzed[idx];
                  const isSelected = idx === activeFileIndex;
                  return (
                    <div
                      key={`${file.path}-${idx}`}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2.5 transition-colors ${
                        isSelected
                          ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveFileIndex(idx)}
                        className="flex items-start gap-2 min-w-0 flex-1 text-left"
                      >
                        <FileCode2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-400" />
                        <div className="min-w-0">
                          <div className="text-xs font-mono font-medium truncate">{file.path}</div>
                          {fileMeta && (
                            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                              {fileMeta.languageLabel} · {fileMeta.lineCount} LOC ·{' '}
                              {fileMeta.inferredCategory}
                            </div>
                          )}
                        </div>
                      </button>

                      {sourceFiles.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove ${file.path}`}
                          onClick={() => handleRemoveFile(idx)}
                          className="p-1 rounded text-slate-400 hover:text-red-500 transition-colors shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Center Source Code Editor (4 cols) */}
            <div className="lg:col-span-4 flex flex-col bg-slate-950">
              {selectedSourceFile ? (
                <>
                  <div className="px-4 py-2 border-b border-slate-800 bg-slate-900 flex items-center justify-between gap-2 text-xs font-mono text-slate-300">
                    <span className="truncate">{selectedSourceFile.path}</span>
                    <span className="text-[11px] text-sky-400 shrink-0">
                      {liveScanReport?.filesAnalyzed[activeFileIndex]?.languageLabel ?? 'Source'}
                    </span>
                  </div>
                  <textarea
                    aria-label={`Source code editor for ${selectedSourceFile.path}`}
                    data-testid="scanner-active-source-editor"
                    rows={15}
                    value={selectedSourceFile.content}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSourceFiles((prev) =>
                        prev.map((item, i) => (i === activeFileIndex ? { ...item, content: val } : item)),
                      );
                    }}
                    className="flex-1 w-full p-4 bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed focus:outline-none resize-none"
                  />
                </>
              ) : (
                <div className="p-6 text-xs text-slate-400 my-auto text-center">
                  Upload or add a source file to inspect and edit its contents.
                </div>
              )}
            </div>

            {/* Right Live Polyglot AST & Topology Analysis (4 cols) */}
            <div
              data-testid="source-scan-language-summary"
              className="lg:col-span-4 flex flex-col justify-between bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800"
            >
              {liveScanReport && (
                <>
                  <div className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Detected Languages ({liveScanReport.languageBreakdown.length})
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {liveScanReport.totalFiles} files · {liveScanReport.totalLinesOfCode} LOC
                      </span>
                    </div>

                    <div className="space-y-1.5 max-h-[195px] overflow-y-auto pr-1">
                      {liveScanReport.languageBreakdown.map((lang) => (
                        <div
                          key={lang.languageId}
                          data-testid={`detected-lang-${lang.languageId}`}
                          className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                        >
                          <span className="text-slate-800 dark:text-slate-200 font-medium truncate">
                            {lang.languageLabel}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 shrink-0">
                            {lang.fileCount}f · {lang.lineCount} LOC ({lang.sharePct}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="p-4 space-y-2 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Inferred Architecture Graph
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                      {liveScanReport.blueprint.nodes.length} components ·{' '}
                      {liveScanReport.blueprint.edges.length} dependency links ·{' '}
                      {liveScanReport.detectedSymbolsCount} symbols/theorems
                    </div>
                    {liveScanReport.detectedFrameworks.length > 0 && (
                      <div className="font-mono text-[11px] text-sky-700 dark:text-sky-400 leading-relaxed">
                        Ecosystems: {liveScanReport.detectedFrameworks.slice(0, 10).join(' · ')}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        ) : inputMode === 'raw-bundle' ? (
          <div className="p-6 space-y-4">
            <div>
              <label
                htmlFor="raw-polyglot-bundle-textarea"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Paste Source Code or Multi-File Bundle (Separate files with{' '}
                <code className="font-mono"># === path/file.ext ===</code>)
              </label>
              <textarea
                id="raw-polyglot-bundle-textarea"
                data-testid="raw-polyglot-bundle-textarea"
                rows={12}
                value={rawSnippetText}
                onChange={(e) => setRawSnippetText(e.target.value)}
                className="w-full p-3.5 rounded bg-slate-950 text-slate-100 border border-slate-800 font-mono text-xs leading-relaxed"
              />
            </div>

            {liveScanReport && (
              <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                Detected {liveScanReport.languageBreakdown.map((l) => l.languageLabel).join(', ') || '0 languages'}{' '}
                · {liveScanReport.blueprint.nodes.length} synthesized nodes ·{' '}
                {liveScanReport.blueprint.edges.length} edges
              </div>
            )}
          </div>
        ) : (
          <div className="p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="repo-manifest-textarea"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Repository Tree &amp; Dependency Manifest
              </label>
              <div className="flex items-center gap-2">
                {SAMPLE_REPO_SCANS.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => {
                      setManifestInput(sample.manifest);
                      setScanName(sample.label.split('(')[0].trim());
                    }}
                    className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                  >
                    Load Manifest: {sample.id === 'fintech-polyglot-repo' ? 'FinTech Monorepo' : 'IoT Hybrid Mesh'}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              id="repo-manifest-textarea"
              rows={10}
              value={manifestInput}
              onChange={(e) => setManifestInput(e.target.value)}
              className="w-full p-3 rounded bg-slate-950 text-slate-100 border border-slate-800 font-mono text-xs leading-relaxed"
            />
          </div>
        )}

        {/* Footer Submit Bar */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            Supported: Python · Rust · TypeScript · JavaScript · HTML · CSS · Go · C/C++ · Lean4 · Java · Kotlin · C# · Ruby · PHP · SQL
          </div>

          <button
            type="submit"
            data-testid="synthesize-polyglot-blueprint-btn"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Synthesize Architecture &amp; Open in Studio</span>
          </button>
        </div>
      </form>
    </div>
  );
};
