import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  DeploymentEnvironment,
  EdgeProtocol,
  LanguageRuntime,
  NodeCategory,
  SoftwareParadigm,
} from '../types/architecture';

export type SupportedSourceLanguageId =
  | 'python'
  | 'rust'
  | 'typescript'
  | 'javascript'
  | 'html'
  | 'css'
  | 'go'
  | 'c'
  | 'cpp'
  | 'lean4'
  | 'java'
  | 'kotlin'
  | 'csharp'
  | 'ruby'
  | 'php'
  | 'scala'
  | 'swift'
  | 'elixir'
  | 'sql'
  | 'hcl'
  | 'yaml'
  | 'shell';

export interface SourceCodeFileInput {
  path: string;
  content: string;
}

export interface DetectedFileAnalysis {
  path: string;
  serviceSlug: string;
  serviceTitle: string;
  languageId: SupportedSourceLanguageId;
  languageLabel: string;
  runtime: LanguageRuntime;
  lineCount: number;
  nonEmptyLineCount: number;
  inferredCategory: NodeCategory;
  inferredProvider: DeploymentEnvironment;
  detectedFrameworks: string[];
  detectedSymbols: string[];
  referencedTargets: string[];
  inferredStores: Array<'postgres' | 'redis' | 'kafka' | 's3'>;
  prefersGrpc: boolean;
  prefersEventStream: boolean;
}

export interface LanguageBreakdownStat {
  languageId: SupportedSourceLanguageId;
  languageLabel: string;
  fileCount: number;
  lineCount: number;
  sharePct: number;
}

export interface SourceCodeScanReport {
  blueprint: ArchitectureBlueprint;
  filesAnalyzed: DetectedFileAnalysis[];
  languageBreakdown: LanguageBreakdownStat[];
  totalFiles: number;
  totalLinesOfCode: number;
  detectedSymbolsCount: number;
  detectedFrameworks: string[];
}

export interface PolyglotScanPreset {
  id: string;
  label: string;
  blueprintName: string;
  description: string;
  files: SourceCodeFileInput[];
}

export const SUPPORTED_SCANNER_LANGUAGES: ReadonlyArray<{
  id: SupportedSourceLanguageId;
  label: string;
  extensions: string[];
  runtime: LanguageRuntime;
}> = [
  { id: 'python', label: 'Python', extensions: ['.py', 'pyproject.toml', 'requirements.txt'], runtime: 'python' },
  { id: 'rust', label: 'Rust', extensions: ['.rs', 'Cargo.toml'], runtime: 'rust' },
  { id: 'typescript', label: 'TypeScript', extensions: ['.ts', '.tsx', 'tsconfig.json'], runtime: 'typescript' },
  { id: 'javascript', label: 'JavaScript', extensions: ['.js', '.jsx', '.mjs', 'package.json'], runtime: 'javascript' },
  { id: 'html', label: 'HTML', extensions: ['.html', '.htm'], runtime: 'html' },
  { id: 'css', label: 'CSS', extensions: ['.css', '.scss', '.less'], runtime: 'css' },
  { id: 'go', label: 'Go', extensions: ['.go', 'go.mod'], runtime: 'go' },
  { id: 'c', label: 'C', extensions: ['.c', '.h'], runtime: 'cpp' },
  { id: 'cpp', label: 'C++', extensions: ['.cpp', '.cc', '.cxx', '.hpp', 'CMakeLists.txt'], runtime: 'cpp' },
  { id: 'lean4', label: 'Lean4', extensions: ['.lean', 'lakefile.lean', 'lakefile.toml', 'lean-toolchain'], runtime: 'lean4' },
  { id: 'java', label: 'Java', extensions: ['.java', 'pom.xml', 'build.gradle'], runtime: 'java' },
  { id: 'kotlin', label: 'Kotlin', extensions: ['.kt', '.kts'], runtime: 'kotlin' },
  { id: 'csharp', label: 'C# / .NET', extensions: ['.cs', '.csproj'], runtime: 'csharp' },
  { id: 'ruby', label: 'Ruby', extensions: ['.rb', 'Gemfile'], runtime: 'ruby' },
  { id: 'php', label: 'PHP', extensions: ['.php', 'composer.json'], runtime: 'php' },
  { id: 'scala', label: 'Scala', extensions: ['.scala', 'build.sbt'], runtime: 'java' },
  { id: 'swift', label: 'Swift', extensions: ['.swift', 'Package.swift'], runtime: 'cpp' },
  { id: 'elixir', label: 'Elixir', extensions: ['.ex', '.exs'], runtime: 'managed' },
  { id: 'sql', label: 'SQL', extensions: ['.sql'], runtime: 'sql' },
  { id: 'hcl', label: 'Terraform / HCL', extensions: ['.tf', '.tfvars'], runtime: 'managed' },
  { id: 'yaml', label: 'YAML / Docker', extensions: ['.yml', '.yaml', 'Dockerfile'], runtime: 'managed' },
  { id: 'shell', label: 'Shell', extensions: ['.sh', '.bash'], runtime: 'managed' },
];

const LANGUAGE_META_BY_ID = new Map(
  SUPPORTED_SCANNER_LANGUAGES.map((l) => [l.id, l]),
);

export function detectSourceLanguage(
  filePath: string,
  content: string,
): { languageId: SupportedSourceLanguageId; languageLabel: string; runtime: LanguageRuntime } {
  const cleanPath = filePath.trim();
  const lowerPath = cleanPath.toLowerCase();
  const baseName = lowerPath.split('/').pop() ?? lowerPath;

  const pick = (id: SupportedSourceLanguageId) => {
    const meta = LANGUAGE_META_BY_ID.get(id)!;
    return { languageId: meta.id, languageLabel: meta.label, runtime: meta.runtime };
  };

  // 1. Exact manifest / build file names
  if (baseName === 'lakefile.lean' || baseName === 'lakefile.toml' || baseName === 'lean-toolchain' || lowerPath.endsWith('.lean')) {
    return pick('lean4');
  }
  if (baseName === 'cargo.toml' || lowerPath.endsWith('.rs')) return pick('rust');
  if (baseName === 'pyproject.toml' || baseName === 'requirements.txt' || lowerPath.endsWith('.py')) {
    return pick('python');
  }
  if (baseName === 'go.mod' || baseName === 'go.sum' || lowerPath.endsWith('.go')) return pick('go');
  if (baseName === 'cmakelists.txt' || lowerPath.endsWith('.cpp') || lowerPath.endsWith('.cc') || lowerPath.endsWith('.cxx') || lowerPath.endsWith('.hpp') || lowerPath.endsWith('.hh')) {
    return pick('cpp');
  }
  if (lowerPath.endsWith('.c')) return pick('c');
  if (lowerPath.endsWith('.h')) {
    if (/\b(namespace|template\s*<|class\s+[A-Za-z_]|std::)\b/.test(content)) return pick('cpp');
    return pick('c');
  }
  if (baseName === 'tsconfig.json' || lowerPath.endsWith('.ts') || lowerPath.endsWith('.tsx')) {
    return pick('typescript');
  }
  if (baseName === 'package.json' || lowerPath.endsWith('.js') || lowerPath.endsWith('.jsx') || lowerPath.endsWith('.mjs') || lowerPath.endsWith('.cjs')) {
    return pick('javascript');
  }
  if (lowerPath.endsWith('.html') || lowerPath.endsWith('.htm')) return pick('html');
  if (lowerPath.endsWith('.css') || lowerPath.endsWith('.scss') || lowerPath.endsWith('.less')) {
    return pick('css');
  }
  if (baseName === 'pom.xml' || baseName === 'build.gradle' || lowerPath.endsWith('.java')) {
    return pick('java');
  }
  if (lowerPath.endsWith('.kt') || lowerPath.endsWith('.kts')) return pick('kotlin');
  if (lowerPath.endsWith('.cs') || lowerPath.endsWith('.csproj')) return pick('csharp');
  if (baseName === 'gemfile' || lowerPath.endsWith('.rb')) return pick('ruby');
  if (baseName === 'composer.json' || lowerPath.endsWith('.php')) return pick('php');
  if (baseName === 'build.sbt' || lowerPath.endsWith('.scala')) return pick('scala');
  if (baseName === 'package.swift' || lowerPath.endsWith('.swift')) return pick('swift');
  if (lowerPath.endsWith('.ex') || lowerPath.endsWith('.exs')) return pick('elixir');
  if (lowerPath.endsWith('.sql')) return pick('sql');
  if (lowerPath.endsWith('.tf') || lowerPath.endsWith('.tfvars')) return pick('hcl');
  if (baseName === 'dockerfile' || lowerPath.endsWith('.yml') || lowerPath.endsWith('.yaml')) {
    return pick('yaml');
  }
  if (lowerPath.endsWith('.sh') || lowerPath.endsWith('.bash')) return pick('shell');

  // 2. Content-based syntax heuristics when pasting raw code without a known file extension
  if (/\b(theorem|lemma|inductive|structure)\s+[A-Za-z0-9_']+[\s\S]*?:=\s*(by\b|where\b)?/m.test(content) || /^import\s+Mathlib\b/m.test(content)) {
    return pick('lean4');
  }
  if (/\b(fn\s+main\s*\(|use\s+(tokio|axum|serde|std)::|#\[derive\()/m.test(content)) {
    return pick('rust');
  }
  if (/^#include\s*[<"][^>"]+[>"]/m.test(content)) {
    if (/\b(std::|namespace\s+\w+|template\s*<|class\s+\w+|iostream)\b/.test(content)) {
      return pick('cpp');
    }
    return pick('c');
  }
  if (/^package\s+[a-zA-Z0-9_]+/m.test(content) && /\bfunc\s+[A-Za-z0-9_]+\s*\(/.test(content)) {
    return pick('go');
  }
  if (/\b(@SpringBootApplication|@RestController|public\s+class\s+\w+|System\.out\.println)\b/.test(content)) {
    return pick('java');
  }
  if (/<!DOCTYPE\s+html>|<html[\s>]|<body[\s>]|<div\s+id=/i.test(content)) {
    return pick('html');
  }
  if (/(@import\s+["']tailwindcss["']|:[a-z-]+\s*\{[\s\S]*?(display|color|background|grid-template):)/i.test(content)) {
    return pick('css');
  }
  if (/\b(interface\s+[A-Z]\w*|type\s+[A-Z]\w*\s*=|:\s*(string|number|boolean|Promise<))\b/.test(content)) {
    return pick('typescript');
  }
  if (/\b(CREATE\s+TABLE|SELECT\s+.+\s+FROM|ALTER\s+TABLE)\b/i.test(content)) {
    return pick('sql');
  }
  if (/^\s*(from\s+[\w.]+\s+import|def\s+\w+\s*\(|async\s+def\s+\w+)/m.test(content)) {
    return pick('python');
  }
  if (/\b(const|let|function|export\s+default|require\()\b/.test(content)) {
    return pick('javascript');
  }

  return pick('typescript');
}

function extractSymbolsFromSource(
  languageId: SupportedSourceLanguageId,
  content: string,
): string[] {
  const symbols = new Set<string>();
  const collect = (regex: RegExp, groupIdx = 1) => {
    let match: RegExpExecArray | null;
    const globalRe = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
    while ((match = globalRe.exec(content)) !== null) {
      const sym = match[groupIdx]?.trim();
      if (sym && sym.length >= 2 && sym.length <= 48) {
        symbols.add(sym);
      }
      if (symbols.size >= 10) break;
    }
  };

  switch (languageId) {
    case 'python':
      collect(/^\s*(?:async\s+)?def\s+([a-zA-Z_][a-zA-Z0-9_]*)/gm);
      collect(/^\s*class\s+([a-zA-Z_][a-zA-Z0-9_]*)/gm);
      break;
    case 'rust':
      collect(/\b(?:pub\s+)?(?:async\s+)?fn\s+([a-zA-Z_][a-zA-Z0-9_]*)/g);
      collect(/\b(?:pub\s+)?(?:struct|enum|trait)\s+([a-zA-Z_][a-zA-Z0-9_]*)/g);
      break;
    case 'typescript':
    case 'javascript':
      collect(/\b(?:export\s+)?(?:async\s+)?function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g);
      collect(/\b(?:export\s+)?(?:class|interface|type)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g);
      collect(/\bconst\s+([A-Z][a-zA-Z0-9_$]*)\s*=/g);
      break;
    case 'html':
      collect(/<([a-zA-Z][a-zA-Z0-9-]*)\s+[^>]*(?:id|data-component)=["']([^"']+)["']/g, 2);
      collect(/<title>([^<]+)<\/title>/gi);
      break;
    case 'css':
      collect(/\.([a-zA-Z_-][a-zA-Z0-9_-]{2,30})\s*\{/g);
      collect(/--([a-zA-Z0-9_-]{2,30})\s*:/g);
      break;
    case 'go':
      collect(/\bfunc\s+(?:\([^)]+\)\s*)?([a-zA-Z_][a-zA-Z0-9_]*)/g);
      collect(/\btype\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+(?:struct|interface)/g);
      break;
    case 'c':
    case 'cpp':
      collect(/\b(?:class|struct|namespace)\s+([a-zA-Z_][a-zA-Z0-9_]*)/g);
      collect(/(?:void|int|bool|double|float|size_t|auto|std::\w+)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\([^;]*\)\s*\{/g);
      break;
    case 'lean4':
      collect(/\b(?:theorem|lemma|def|inductive|structure|abbrev)\s+([a-zA-Z0-9_'.]+)/g);
      break;
    case 'java':
    case 'kotlin':
    case 'csharp':
    case 'scala':
      collect(/\b(?:class|interface|record|object)\s+([a-zA-Z_][a-zA-Z0-9_]*)/g);
      collect(/\b(?:public|private|protected|fun)\s+(?:static\s+)?(?:[\w<>[\]]+\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g);
      break;
    case 'sql':
      collect(/\bCREATE\s+(?:TABLE|VIEW|INDEX)\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_.]+)/gi);
      break;
    default:
      collect(/\b(?:resource|module|service)\s+"?([a-zA-Z0-9_-]+)"?/g);
      break;
  }

  return Array.from(symbols).slice(0, 8);
}

function detectFrameworksAndCapabilities(
  languageId: SupportedSourceLanguageId,
  content: string,
  pathLower: string,
): {
  frameworks: string[];
  category: NodeCategory;
  provider: DeploymentEnvironment;
  stores: Array<'postgres' | 'redis' | 'kafka' | 's3'>;
  prefersGrpc: boolean;
  prefersEventStream: boolean;
} {
  const lower = `${pathLower}\n${content.toLowerCase()}`;
  const frameworks = new Set<string>();
  const stores = new Set<'postgres' | 'redis' | 'kafka' | 's3'>();

  // Language-specific ecosystem detection
  if (languageId === 'python') {
    if (lower.includes('fastapi')) frameworks.add('fastapi');
    if (lower.includes('flask')) frameworks.add('flask');
    if (lower.includes('django')) frameworks.add('django');
    if (lower.includes('pydantic')) frameworks.add('pydantic');
    if (lower.includes('sqlalchemy') || lower.includes('asyncpg') || lower.includes('psycopg')) {
      frameworks.add('sqlalchemy');
      stores.add('postgres');
    }
    if (lower.includes('celery') || lower.includes('aiokafka')) {
      frameworks.add('celery');
      stores.add('kafka');
    }
    if (lower.includes('torch') || lower.includes('polars') || lower.includes('numpy')) {
      frameworks.add('pytorch');
    }
    if (frameworks.size === 0) frameworks.add('python-stdlib');
  } else if (languageId === 'rust') {
    if (lower.includes('axum')) frameworks.add('axum');
    if (lower.includes('actix')) frameworks.add('actix-web');
    if (lower.includes('tokio')) frameworks.add('tokio');
    if (lower.includes('tonic') || lower.includes('prost')) frameworks.add('tonic-grpc');
    if (lower.includes('sqlx') || lower.includes('diesel') || lower.includes('sea-orm')) {
      frameworks.add('sqlx');
      stores.add('postgres');
    }
    if (lower.includes('rdkafka')) {
      frameworks.add('rdkafka');
      stores.add('kafka');
    }
    if (frameworks.size === 0) frameworks.add('cargo-std');
  } else if (languageId === 'typescript' || languageId === 'javascript') {
    if (lower.includes('react') || pathLower.endsWith('.tsx') || pathLower.endsWith('.jsx')) frameworks.add('react');
    if (lower.includes('next')) frameworks.add('nextjs');
    if (lower.includes('express')) frameworks.add('express');
    if (lower.includes('@nestjs') || lower.includes('nestjs')) frameworks.add('nestjs');
    if (lower.includes('fastify')) frameworks.add('fastify');
    if (lower.includes('prisma') || lower.includes('drizzle') || lower.includes('pg')) {
      frameworks.add('prisma-orm');
      stores.add('postgres');
    }
    if (lower.includes('ioredis') || lower.includes('redis') || lower.includes('bullmq')) {
      frameworks.add('ioredis');
      stores.add('redis');
    }
    if (frameworks.size === 0) frameworks.add(languageId === 'typescript' ? 'tsx-node' : 'nodejs');
  } else if (languageId === 'html') {
    frameworks.add('html5-dom');
    if (lower.includes('vite') || lower.includes('type="module"')) frameworks.add('vite-esm');
  } else if (languageId === 'css') {
    if (lower.includes('tailwind')) frameworks.add('tailwindcss');
    else frameworks.add('css3-design-tokens');
  } else if (languageId === 'go') {
    if (lower.includes('chi')) frameworks.add('go-chi');
    if (lower.includes('gin')) frameworks.add('gin');
    if (lower.includes('fiber')) frameworks.add('fiber');
    if (lower.includes('google.golang.org/grpc')) frameworks.add('grpc-go');
    if (lower.includes('pgx') || lower.includes('gorm')) {
      frameworks.add('pgx');
      stores.add('postgres');
    }
    if (lower.includes('otel') || lower.includes('opentelemetry')) frameworks.add('otel-go');
    if (frameworks.size === 0) frameworks.add('net-http');
  } else if (languageId === 'c' || languageId === 'cpp') {
    if (lower.includes('boost')) frameworks.add('boost-asio');
    if (lower.includes('grpc++') || lower.includes('grpcpp')) frameworks.add('grpc-cpp');
    if (lower.includes('openssl')) frameworks.add('openssl');
    if (lower.includes('cuda') || lower.includes('avx') || lower.includes('simd')) frameworks.add('simd-kernel');
    if (lower.includes('libpq') || lower.includes('sqlite')) {
      frameworks.add('libpq');
      stores.add('postgres');
    }
    if (frameworks.size === 0) frameworks.add(languageId === 'cpp' ? 'cpp20-stl' : 'posix-c17');
  } else if (languageId === 'lean4') {
    if (lower.includes('mathlib')) frameworks.add('mathlib4');
    if (lower.includes('@[extern]') || lower.includes('ffi')) frameworks.add('lean4-c-ffi');
    frameworks.add('lean4-kernel');
  } else if (languageId === 'java' || languageId === 'kotlin') {
    if (lower.includes('springframework') || lower.includes('@restcontroller') || lower.includes('@springbootapplication')) {
      frameworks.add('spring-boot');
    }
    if (lower.includes('quarkus')) frameworks.add('quarkus');
    if (lower.includes('jakarta.persistence') || lower.includes('hibernate') || lower.includes('jdbc')) {
      frameworks.add('hibernate-jpa');
      stores.add('postgres');
    }
    if (lower.includes('kafkalistener') || lower.includes('kafka')) {
      frameworks.add('spring-kafka');
      stores.add('kafka');
    }
    if (frameworks.size === 0) frameworks.add(languageId === 'kotlin' ? 'ktor-jvm' : 'jvm-21');
  } else if (languageId === 'csharp') {
    frameworks.add('aspnet-core');
    if (lower.includes('entityframework') || lower.includes('dbcontext')) stores.add('postgres');
  } else if (languageId === 'ruby') {
    frameworks.add(lower.includes('rails') ? 'ruby-on-rails' : 'rack');
  } else if (languageId === 'php') {
    frameworks.add(lower.includes('laravel') ? 'laravel' : 'symfony');
  } else if (languageId === 'sql') {
    frameworks.add('postgresql-ddl');
  } else {
    frameworks.add(languageId);
  }

  // Cross-language data store hints
  if (lower.includes('redis') || lower.includes('valkey')) stores.add('redis');
  if (lower.includes('kafka') || lower.includes('pubsub') || lower.includes('eventbridge') || lower.includes('nats')) {
    stores.add('kafka');
  }
  if (lower.includes('s3://') || lower.includes('boto3') || lower.includes('aws-sdk/client-s3') || lower.includes('gcs')) {
    stores.add('s3');
  }

  // Infer NodeCategory (check pathLower for gateway/router role so backend `axum::Router` stays compute)
  let category: NodeCategory = 'compute';
  if (
    languageId === 'html' ||
    languageId === 'css' ||
    pathLower.endsWith('.tsx') ||
    pathLower.endsWith('.jsx') ||
    pathLower.includes('gateway') ||
    pathLower.includes('ingress') ||
    pathLower.includes('router') ||
    pathLower.includes('frontdoor') ||
    pathLower.includes('frontend') ||
    pathLower.includes('portal')
  ) {
    category = 'ingress';
  } else if (
    languageId === 'sql' ||
    lower.includes('schema.sql') ||
    lower.includes('migration') ||
    lower.includes('postgres') && (languageId === 'yaml' || languageId === 'hcl')
  ) {
    category = 'database';
  } else if (
    (languageId === 'yaml' || languageId === 'hcl') &&
    (lower.includes('kafka') || lower.includes('eventbridge') || lower.includes('pubsub') || lower.includes('queue'))
  ) {
    category = 'messaging';
  } else if (lower.includes('otel') && (lower.includes('collector') || lower.includes('telemetry'))) {
    category = 'observability';
  } else if (
    languageId === 'lean4' ||
    lower.includes('auth') ||
    lower.includes('kms') ||
    lower.includes('vault') ||
    lower.includes('verifier')
  ) {
    category = languageId === 'lean4' ? 'compute' : 'security';
  }

  // Infer DeploymentEnvironment
  let provider: DeploymentEnvironment = 'aws';
  if (lower.includes('gcp') || lower.includes('google.cloud') || lower.includes('spanner') || lower.includes('cloud-run')) {
    provider = 'gcp';
  } else if (lower.includes('azure') || lower.includes('cosmos') || lower.includes('aks')) {
    provider = 'azure';
  } else if (
    languageId === 'c' ||
    languageId === 'cpp' ||
    languageId === 'lean4' ||
    lower.includes('on-prem') ||
    lower.includes('bare-metal')
  ) {
    provider = languageId === 'lean4' ? 'gcp' : 'on-prem';
  } else if (languageId === 'html' || languageId === 'css' || lower.includes('cloudflare') || lower.includes('anycast')) {
    provider = 'hybrid';
  }

  const prefersGrpc =
    lower.includes('grpc') ||
    lower.includes('tonic') ||
    lower.includes('protobuf') ||
    languageId === 'cpp' ||
    languageId === 'rust' ||
    languageId === 'go';

  const prefersEventStream =
    lower.includes('kafka') || lower.includes('pubsub') || lower.includes('eventstream') || lower.includes('celery');

  return {
    frameworks: Array.from(frameworks),
    category,
    provider,
    stores: Array.from(stores),
    prefersGrpc,
    prefersEventStream,
  };
}

function deriveServiceIdentityFromPath(filePath: string, index: number): {
  slug: string;
  title: string;
} {
  const normalized = filePath.trim().replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  const genericFilenames = new Set([
    'main',
    'index',
    'app',
    'server',
    'service',
    'handler',
    'mod',
    'lib',
    'cargo.toml',
    'pyproject.toml',
    'package.json',
    'tsconfig.json',
    'go.mod',
    'pom.xml',
    'build.gradle',
    'cmakelists.txt',
    'lakefile.lean',
    'lakefile.toml',
    'dockerfile',
    'styles',
    'global',
  ]);
  const genericDirs = new Set([
    'src',
    'cmd',
    'pkg',
    'internal',
    'app',
    'lib',
    'include',
    'services',
    'packages',
    'apps',
    'crates',
    'modules',
    'frontend',
    'backend',
    'web',
  ]);

  const rawFile = segments[segments.length - 1] ?? `module-${index + 1}`;
  const stem = rawFile.replace(/\.[a-zA-Z0-9]+$/, '');

  let chosen = stem;
  if (genericFilenames.has(rawFile.toLowerCase()) || genericFilenames.has(stem.toLowerCase())) {
    // Walk upward to find the enclosing service directory name
    for (let i = segments.length - 2; i >= 0; i--) {
      const candidate = segments[i];
      if (!genericDirs.has(candidate.toLowerCase())) {
        chosen = candidate;
        break;
      }
    }
    if (genericFilenames.has(chosen.toLowerCase()) && segments.length >= 2) {
      chosen = segments[segments.length - 2];
    }
  }

  const slug = chosen
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `component-${index + 1}`;

  const title = slug
    .split('-')
    .map((part) => {
      if (
        part === 'ui' ||
        part === 'api' ||
        part === 'sql' ||
        part === 'cpp' ||
        part === 'ffi' ||
        part === 'jwt' ||
        part === 'simd' ||
        part === 'hal'
      ) {
        return part.toUpperCase();
      }
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');

  return { slug, title };
}

function extractReferencedServiceTokens(content: string): string[] {
  const refs = new Set<string>();
  // Match URLs like http://ledger-engine:8080, grpc://risk-scorer, /api/orders, FFI externs, imports
  const urlRe = /(?:https?|grpc|ws|wss):\/\/([a-zA-Z0-9_-]{3,40})/gi;
  let m: RegExpExecArray | null;
  while ((m = urlRe.exec(content)) !== null) {
    const host = m[1].toLowerCase();
    if (host !== 'localhost' && host !== '127') refs.add(host);
  }

  const envTargetRe = /([A-Z0-9_]{3,32})_(?:URL|HOST|ENDPOINT|ADDR|SERVICE)\b/g;
  while ((m = envTargetRe.exec(content)) !== null) {
    refs.add(m[1].toLowerCase().replace(/_/g, '-'));
  }

  const externOrImportRe = /(?:@\[extern\s+"([^"]+)"\]|#include\s+"([^"]+)"|from\s+['"]\.\/([^'"]+)['"]|href=["']([^"']+\.css)["']|src=["']([^"']+\.(?:ts|tsx|js|jsx))["'])/g;
  while ((m = externOrImportRe.exec(content)) !== null) {
    const raw = (m[1] || m[2] || m[3] || m[4] || m[5] || '').trim();
    if (raw) {
      const base = raw.split('/').pop()?.replace(/\.[a-zA-Z0-9]+$/, '') ?? raw;
      if (base.length >= 2) refs.add(base.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    }
  }

  return Array.from(refs);
}

/**
 * Parses a multi-file raw paste block (supporting `# === path/to/file.ext ===` or `// --- file.rs ---` headers)
 * into discrete SourceCodeFileInput entries.
 */
export function parseRawBundleIntoSourceFiles(
  rawText: string,
  fallbackFilename = 'snippet.ts',
): SourceCodeFileInput[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const headerRegex = /^(?:#|\/\/|--|\/\*)\s*(?:={2,}|-{2,}|FILE:)\s*([^\n=*]+?)(?:\s*(?:={2,}|-{2,}|\*\/))?\s*$/gim;
  const matches = Array.from(normalized.matchAll(headerRegex));

  if (matches.length === 0) {
    const guessed = detectSourceLanguage(fallbackFilename, normalized);
    const extMap: Record<SupportedSourceLanguageId, string> = {
      python: 'service.py',
      rust: 'main.rs',
      typescript: 'app.ts',
      javascript: 'index.js',
      html: 'index.html',
      css: 'styles.css',
      go: 'main.go',
      c: 'kernel.c',
      cpp: 'engine.cpp',
      lean4: 'SpecInvariants.lean',
      java: 'Application.java',
      kotlin: 'Service.kt',
      csharp: 'Program.cs',
      ruby: 'app.rb',
      php: 'index.php',
      scala: 'Main.scala',
      swift: 'Server.swift',
      elixir: 'router.ex',
      sql: 'schema.sql',
      hcl: 'main.tf',
      yaml: 'deploy.yaml',
      shell: 'bootstrap.sh',
    };
    const path = fallbackFilename !== 'snippet.ts' ? fallbackFilename : extMap[guessed.languageId];
    return [{ path, content: normalized }];
  }

  const results: SourceCodeFileInput[] = [];
  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const startIdx = (current.index ?? 0) + current[0].length;
    const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? normalized.length) : normalized.length;
    const path = current[1].trim();
    const content = normalized.slice(startIdx, endIdx).trim();
    if (path && content) {
      results.push({ path, content });
    }
  }
  return results;
}

/**
 * Scans multiple polyglot source code files (Python, Rust, TypeScript, JavaScript, HTML, CSS,
 * Go, C, C++, Lean4, Java, SQL, etc.) into a full ArchitectureBlueprint + rich AST/symbol telemetry report.
 */
export function scanSourceCodeFilesToBlueprint(
  files: SourceCodeFileInput[],
  blueprintName = 'Scanned Polyglot Architecture',
): SourceCodeScanReport {
  const validFiles = files.filter((f) => f.path.trim().length > 0 && f.content.trim().length > 0);

  const filesAnalyzed: DetectedFileAnalysis[] = validFiles.map((file, idx) => {
    const lang = detectSourceLanguage(file.path, file.content);
    const lines = file.content.replace(/\r\n/g, '\n').split('\n');
    const nonEmptyLineCount = lines.filter((l) => l.trim().length > 0).length;
    const { slug, title } = deriveServiceIdentityFromPath(file.path, idx);
    const caps = detectFrameworksAndCapabilities(lang.languageId, file.content, file.path.toLowerCase());
    const symbols = extractSymbolsFromSource(lang.languageId, file.content);
    const refs = extractReferencedServiceTokens(file.content);

    return {
      path: file.path.trim(),
      serviceSlug: slug,
      serviceTitle: title,
      languageId: lang.languageId,
      languageLabel: lang.languageLabel,
      runtime: lang.runtime,
      lineCount: lines.length,
      nonEmptyLineCount,
      inferredCategory: caps.category,
      inferredProvider: caps.provider,
      detectedFrameworks: caps.frameworks,
      detectedSymbols: symbols,
      referencedTargets: refs,
      inferredStores: caps.stores,
      prefersGrpc: caps.prefersGrpc,
      prefersEventStream: caps.prefersEventStream,
    };
  });

  // Compute language breakdown across all analyzed files
  const langAgg = new Map<SupportedSourceLanguageId, { label: string; files: number; lines: number }>();
  let totalLinesOfCode = 0;
  let detectedSymbolsCount = 0;
  const allFrameworks = new Set<string>();

  for (const item of filesAnalyzed) {
    totalLinesOfCode += item.lineCount;
    detectedSymbolsCount += item.detectedSymbols.length;
    for (const fw of item.detectedFrameworks) allFrameworks.add(fw);

    const prev = langAgg.get(item.languageId);
    if (prev) {
      prev.files += 1;
      prev.lines += item.lineCount;
    } else {
      langAgg.set(item.languageId, {
        label: item.languageLabel,
        files: 1,
        lines: item.lineCount,
      });
    }
  }

  const languageBreakdown: LanguageBreakdownStat[] = Array.from(langAgg.entries())
    .map(([languageId, stat]) => ({
      languageId,
      languageLabel: stat.label,
      fileCount: stat.files,
      lineCount: stat.lines,
      sharePct:
        totalLinesOfCode > 0 ? Number(((stat.lines / totalLinesOfCode) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.lineCount - a.lineCount);

  // Group files belonging to the same serviceSlug UNLESS they have distinct architectural roles
  // (e.g. HTML + CSS in `web-portal` stay distinct if named distinctly, or merge cleanly while preserving both languages in metadata)
  const serviceGroups = new Map<string, DetectedFileAnalysis[]>();
  for (const f of filesAnalyzed) {
    // Keep HTML, CSS, Lean4, SQL, and distinct service folders visible as first-class components when distinct
    const groupKey = `${f.serviceSlug}::${f.languageId}`;
    const list = serviceGroups.get(groupKey) ?? [];
    list.push(f);
    serviceGroups.set(groupKey, list);
  }

  const nodes: ArchNode[] = [];
  const nodeIdsBySlug = new Map<string, string[]>();
  const analysisByNodeId = new Map<string, DetectedFileAnalysis>();

  let idx = 0;
  for (const [, group] of serviceGroups.entries()) {
    idx += 1;
    const primary = group[0];
    const totalLoc = group.reduce((sum, g) => sum + g.lineCount, 0);
    const mergedLibs = Array.from(new Set(group.flatMap((g) => g.detectedFrameworks))).slice(0, 6);
    const mergedSymbols = Array.from(new Set(group.flatMap((g) => g.detectedSymbols))).slice(0, 5);

    const tier: 0 | 1 | 2 | 3 =
      primary.inferredCategory === 'ingress'
        ? 0
        : primary.inferredCategory === 'compute' || primary.inferredCategory === 'security'
          ? 1
          : primary.inferredCategory === 'messaging' || primary.inferredCategory === 'observability'
            ? 2
            : 3;

    const regionByProvider: Record<DeploymentEnvironment, string> = {
      aws: 'us-east-1',
      gcp: 'europe-west1',
      azure: 'eastus2',
      'on-prem': 'dc-frankfurt-01',
      hybrid: 'global-anycast',
    };

    const latencyByLang: Partial<Record<SupportedSourceLanguageId, number>> = {
      c: 3,
      cpp: 4,
      rust: 5,
      go: 7,
      lean4: 6,
      java: 10,
      kotlin: 10,
      csharp: 9,
      typescript: 11,
      javascript: 12,
      python: 14,
      html: 4,
      css: 2,
      sql: 6,
    };

    const rpsByLang: Partial<Record<SupportedSourceLanguageId, number>> = {
      c: 4200,
      cpp: 3800,
      rust: 3200,
      go: 2600,
      lean4: 1800,
      java: 2200,
      typescript: 1900,
      javascript: 1750,
      python: 1350,
      html: 6000,
      css: 8000,
      sql: 2400,
    };

    const nodeId = `code-n-${idx}`;
    const displayTitle =
      primary.languageId === 'lean4' && !primary.serviceTitle.toLowerCase().includes('lean')
        ? `${primary.serviceTitle} (Lean4 Verifier)`
        : primary.languageId === 'css' && !primary.serviceTitle.toLowerCase().includes('css')
          ? `${primary.serviceTitle} Styles`
          : primary.serviceTitle;

    const serviceTypeLabel =
      primary.languageId === 'lean4'
        ? 'Formal Verification Proof Kernel'
        : primary.languageId === 'html'
          ? 'Web Application Shell (HTML5)'
          : primary.languageId === 'css'
            ? 'Design System Asset Pipeline (CSS)'
            : primary.languageId === 'c' || primary.languageId === 'cpp'
              ? `Native ${primary.languageLabel} Engine`
              : `${primary.languageLabel} ${primary.inferredCategory.charAt(0).toUpperCase() + primary.inferredCategory.slice(1)}`;

    const metadataTags: Record<string, string> = {
      language: primary.languageId,
      loc: String(totalLoc),
    };
    if (mergedSymbols.length > 0) {
      metadataTags.entrypoint = mergedSymbols[0].replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 32) || 'main';
    }

    nodes.push({
      id: nodeId,
      name: displayTitle,
      provider: primary.inferredProvider,
      category: primary.inferredCategory,
      serviceType: serviceTypeLabel,
      runtime: primary.runtime,
      libraries: mergedLibs,
      region: regionByProvider[primary.inferredProvider],
      replicas: primary.inferredCategory === 'compute' ? 3 : 2,
      cpuCores: primary.languageId === 'cpp' || primary.languageId === 'rust' || primary.languageId === 'java' ? 8 : 4,
      memoryGb: primary.languageId === 'java' || primary.inferredCategory === 'database' ? 16 : 8,
      baseLatencyMs: latencyByLang[primary.languageId] ?? 9,
      maxRpsPerReplica: rpsByLang[primary.languageId] ?? 2000,
      monthlyCostPerReplica: primary.inferredCategory === 'database' ? 260 : 120,
      x: 120,
      y: 120,
      tier,
      environmentStage: 'production',
      metadataTags,
    });

    const slugList = nodeIdsBySlug.get(primary.serviceSlug) ?? [];
    slugList.push(nodeId);
    nodeIdsBySlug.set(primary.serviceSlug, slugList);
    analysisByNodeId.set(nodeId, primary);
  }

  // Synthesize inferred backing data stores if referenced by ORM/driver imports and no explicit database/messaging node exists
  const hasExplicitDb = nodes.some((n) => n.category === 'database');
  const needsPostgres = filesAnalyzed.some((f) => f.inferredStores.includes('postgres'));
  let inferredPgId: string | null = null;
  if (needsPostgres && !hasExplicitDb) {
    inferredPgId = `code-store-pg`;
    nodes.push({
      id: inferredPgId,
      name: 'Primary Relational Store',
      provider: 'aws',
      category: 'database',
      serviceType: 'PostgreSQL Cluster (Inferred)',
      runtime: 'sql',
      libraries: ['postgresql-16', 'pgbouncer'],
      region: 'us-east-1',
      replicas: 2,
      cpuCores: 8,
      memoryGb: 32,
      baseLatencyMs: 6,
      maxRpsPerReplica: 2600,
      monthlyCostPerReplica: 290,
      x: 920,
      y: 180,
      tier: 3,
      environmentStage: 'production',
      metadataTags: { inferred_from: 'orm-imports' },
    });
  }

  const hasExplicitBus = nodes.some((n) => n.category === 'messaging');
  const needsKafka = filesAnalyzed.some((f) => f.inferredStores.includes('kafka'));
  let inferredBusId: string | null = null;
  if (needsKafka && !hasExplicitBus) {
    inferredBusId = `code-store-bus`;
    nodes.push({
      id: inferredBusId,
      name: 'Event Streaming Bus',
      provider: 'gcp',
      category: 'messaging',
      serviceType: 'Kafka / PubSub Mesh (Inferred)',
      runtime: 'managed',
      libraries: ['kafka-protocol', 'cloudevents'],
      region: 'europe-west1',
      replicas: 3,
      cpuCores: 4,
      memoryGb: 16,
      baseLatencyMs: 5,
      maxRpsPerReplica: 4500,
      monthlyCostPerReplica: 140,
      x: 680,
      y: 340,
      tier: 2,
      environmentStage: 'production',
      metadataTags: { inferred_from: 'stream-consumers' },
    });
  }

  // Position nodes cleanly by tier (0 -> 3), grouping by provider with extra vertical margin between provider zones
  const tiers: Array<0 | 1 | 2 | 3> = [0, 1, 2, 3];
  for (const t of tiers) {
    const tierNodes = nodes
      .filter((n) => n.tier === t)
      .sort((a, b) => a.provider.localeCompare(b.provider));
    let cursorY = 96;
    tierNodes.forEach((n, rowIdx) => {
      if (rowIdx > 0) {
        const prevProvider = tierNodes[rowIdx - 1].provider;
        cursorY += prevProvider !== n.provider ? 196 : 148;
      }
      n.x = 96 + t * 310;
      n.y = cursorY;
    });
  }

  // Wire edges from explicit cross-file references + architectural tier flow
  const edges: ArchEdge[] = [];
  const edgeKeySet = new Set<string>();
  const addEdge = (source: string, target: string, protocol: EdgeProtocol) => {
    if (source === target) return;
    const key = `${source}->${target}`;
    if (edgeKeySet.has(key)) return;
    edgeKeySet.add(key);
    edges.push({
      id: `code-e-${edges.length + 1}`,
      source,
      target,
      protocol,
      sync: protocol !== 'EventStream',
      trafficWeight: protocol === 'EventStream' ? 0.55 : 0.78,
      latencyOverheadMs: protocol === 'gRPC' ? 2 : 3,
    });
  };

  // 1. Explicit symbol/host/import references
  for (const [srcNodeId, analysis] of analysisByNodeId.entries()) {
    for (const ref of analysis.referencedTargets) {
      for (const [slug, targetIds] of nodeIdsBySlug.entries()) {
        if (slug.includes(ref) || ref.includes(slug)) {
          for (const targetId of targetIds) {
            const proto: EdgeProtocol = analysis.prefersGrpc ? 'gRPC' : 'HTTP/2';
            addEdge(srcNodeId, targetId, proto);
          }
        }
      }
    }

    // Link HTML shell -> CSS asset pipeline & TypeScript/JavaScript frontend bundles
    if (analysis.languageId === 'html') {
      for (const [otherId, otherAnalysis] of analysisByNodeId.entries()) {
        if (otherAnalysis.languageId === 'css' || otherAnalysis.languageId === 'typescript' || otherAnalysis.languageId === 'javascript') {
          addEdge(srcNodeId, otherId, 'HTTP/2');
        }
      }
    }

    // Link Lean4 formal specs -> Rust / C / C++ / Go execution kernels
    if (analysis.languageId === 'lean4') {
      for (const [otherId, otherAnalysis] of analysisByNodeId.entries()) {
        if (otherAnalysis.languageId === 'rust' || otherAnalysis.languageId === 'cpp' || otherAnalysis.languageId === 'c') {
          addEdge(srcNodeId, otherId, 'gRPC');
        }
      }
    }

    // Link ORM/SQL users to database nodes
    if (analysis.inferredStores.includes('postgres')) {
      const dbTargets = nodes.filter((n) => n.category === 'database');
      for (const db of dbTargets) {
        addEdge(srcNodeId, db.id, 'SQL/TLS');
      }
    }

    // Link Kafka/EventStream users to messaging bus
    if (analysis.inferredStores.includes('kafka')) {
      const busTargets = nodes.filter((n) => n.category === 'messaging');
      for (const bus of busTargets) {
        addEdge(srcNodeId, bus.id, 'EventStream');
      }
    }
  }

  // 2. Ensure Tier 0 ingress connects into Tier 1 compute services so traffic simulation flows end-to-end
  const ingressNodes = nodes.filter((n) => n.tier === 0);
  const computeNodes = nodes.filter((n) => n.tier === 1);
  const dbAndMsgNodes = nodes.filter((n) => n.tier >= 2);

  if (ingressNodes.length > 0 && computeNodes.length > 0) {
    const primaryIngress = ingressNodes[0];
    for (const comp of computeNodes) {
      const alreadyIncoming = edges.some((e) => e.target === comp.id);
      if (!alreadyIncoming) {
        const compAnalysis = analysisByNodeId.get(comp.id);
        addEdge(primaryIngress.id, comp.id, compAnalysis?.prefersGrpc ? 'gRPC' : 'HTTP/2');
      }
    }
  }

  // Ensure standalone database/messaging nodes receive at least one link from compute
  if (computeNodes.length > 0 && dbAndMsgNodes.length > 0) {
    const primaryCompute = computeNodes[0];
    for (const target of dbAndMsgNodes) {
      const alreadyIncoming = edges.some((e) => e.target === target.id);
      if (!alreadyIncoming) {
        addEdge(
          primaryCompute.id,
          target.id,
          target.category === 'database' ? 'SQL/TLS' : 'EventStream',
        );
      }
    }
  }

  // Fallback linear chain if all nodes ended up in a single tier without edges
  if (edges.length === 0 && nodes.length >= 2) {
    for (let i = 0; i < nodes.length - 1; i++) {
      addEdge(nodes[i].id, nodes[i + 1].id, 'gRPC');
    }
  }

  const hasFunctional = filesAnalyzed.some((f) => f.languageId === 'lean4' || f.languageId === 'elixir');
  const paradigm: SoftwareParadigm =
    nodes.length <= 2 ? 'monolithic' : hasFunctional && nodes.length <= 5 ? 'functional' : 'microservices';

  const langSummaryText = languageBreakdown
    .slice(0, 6)
    .map((l) => `${l.languageLabel} (${l.sharePct}%)`)
    .join(', ');

  const blueprint: ArchitectureBlueprint = {
    id: `polyglot-scan-${Date.now().toString(36)}`,
    name: blueprintName.trim() || 'Scanned Polyglot Architecture',
    subtitle: `Synthesized from ${filesAnalyzed.length} source files (${totalLinesOfCode} LOC) across ${languageBreakdown.length} languages`,
    paradigm,
    deploymentStrategy: 'Active-Active Multi-Cloud',
    description: `Reverse-engineered directly from source code imports, symbols, and ecosystem manifests across ${langSummaryText || 'polyglot modules'}.`,
    tradeoffs: {
      strengths: [
        `Auto-detected ${languageBreakdown.length} programming languages (${detectedSymbolsCount} symbols & entrypoints)`,
        'Maps frontend assets (HTML/CSS/TS), backend runtimes (Rust/Go/Java/Python/C++), and formal specs (Lean4) into unified tiers',
      ],
      constraints: [
        'Static source analysis estimates baseline RPS capacities from language runtime profiles; calibrate with production OTel traces',
      ],
    },
    nodes,
    edges,
  };

  return {
    blueprint,
    filesAnalyzed,
    languageBreakdown,
    totalFiles: filesAnalyzed.length,
    totalLinesOfCode,
    detectedSymbolsCount,
    detectedFrameworks: Array.from(allFrameworks),
  };
}

export const POLYGLOT_SOURCE_SCAN_PRESETS: readonly PolyglotScanPreset[] = [
  {
    id: 'verified-polyglot-trading-stack',
    label: 'Verified Polyglot Stack (Lean4 + Rust + C++ + Go + Python + Java + TS/JS/HTML/CSS)',
    blueprintName: 'Formally Verified Polyglot Clearing Platform',
    description:
      'Full-spectrum 10-language codebase combining HTML/CSS/TS/JS operator UI, Go API gateway, Rust & C++ matching engines, Lean4 formal invariants, Java settlement ledger, and Python ML risk scoring.',
    files: [
      {
        path: 'web/operator-portal/index.html',
        content: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Clearing Desk Console</title>
    <link rel="stylesheet" href="./design-tokens.css" />
  </head>
  <body>
    <div id="clearing-console-root" data-component="OperatorShell"></div>
    <script type="module" src="./portal-client.tsx"></script>
  </body>
</html>`,
      },
      {
        path: 'web/operator-portal/design-tokens.css',
        content: `@import "tailwindcss";

:root {
  --surface-canvas: #0f172a;
  --accent-primary: #0284c7;
}

.clearing-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
}`,
      },
      {
        path: 'web/portal-bff/portal-client.tsx',
        content: `import React from 'react';

export interface OrderTicket {
  orderId: string;
  notionalUsd: number;
}

export async function submitOrderTicket(ticket: OrderTicket): Promise<Response> {
  return fetch('https://edge-gateway:8443/v1/orders', {
    method: 'POST',
    body: JSON.stringify(ticket),
  });
}`,
      },
      {
        path: 'web/realtime-ticker/stream-worker.js',
        content: `import Redis from 'ioredis';

const subscriber = new Redis(process.env.EDGE_GATEWAY_URL || 'redis://localhost:6379');

export function broadcastBookTick(channel, payload) {
  return subscriber.publish(channel, JSON.stringify(payload));
}`,
      },
      {
        path: 'gateway/edge-gateway/main.go',
        content: `package main

import (
  "net/http"
  "github.com/go-chi/chi/v5"
  "google.golang.org/grpc"
)

type GatewayRouter struct {
  OrderEngineAddr string
}

func StartGatewayServer() error {
  r := chi.NewRouter()
  _, _ = grpc.Dial("grpc://order-matcher:9090")
  _, _ = grpc.Dial("grpc://risk-scorer:8081")
  return http.ListenAndServe(":8443", r)
}`,
      },
      {
        path: 'proofs/ledger-invariants/SpecInvariants.lean',
        content: `import Mathlib

namespace ClearingInvariants

structure LedgerBalance where
  debits  : Nat
  credits : Nat

@[extern "rust_order_matcher_verify"]
def verifyConservation (b : LedgerBalance) : Bool :=
  b.debits == b.credits

theorem double_entry_conserved (n : Nat) :
    verifyConservation { debits := n, credits := n } = true := by
  simp [verifyConservation]

end ClearingInvariants`,
      },
      {
        path: 'services/order-matcher/src/main.rs',
        content: `use axum::{routing::post, Router};
use sqlx::PgPool;
use tonic::transport::Channel;

pub struct OrderMatcherEngine {
    pub pool: PgPool,
    pub simd_channel: Channel,
}

#[tokio::main]
pub async fn main() {
    let _cpp_feed = "grpc://simd-book-kernel:9100";
    let _app: Router = Router::new().route("/match", post(|| async { "ok" }));
}`,
      },
      {
        path: 'engines/simd-book-kernel/orderbook_simd.cpp',
        content: `#include <immintrin.h>
#include <vector>
#include <cstdint>

namespace matching {
class SimdOrderBookKernel {
public:
  double computeBestBidSpread(const std::vector<double>& levels) {
    return levels.empty() ? 0.0 : levels.front();
  }
};
}`,
      },
      {
        path: 'services/settlement-core/SettlementController.java',
        content: `package io.strataarch.settlement;

import org.springframework.web.bind.annotation.RestController;
import org.springframework.kafka.annotation.KafkaListener;
import jakarta.persistence.EntityManager;

@RestController
public class SettlementController {
    private EntityManager entityManager;

    @KafkaListener(topics = "cleared-trades")
    public void settleTradeBatch(String payload) {
        System.out.println("Settling trade into PostgreSQL ledger: " + payload);
    }
}`,
      },
      {
        path: 'services/risk-scorer/anomaly_service.py',
        content: `from fastapi import FastAPI
from pydantic import BaseModel
import torch
import aiokafka

app = FastAPI()

class TradeRiskRequest(BaseModel):
    account_id: str
    exposure_usd: float

async def evaluate_margin_risk(req: TradeRiskRequest) -> dict:
    return {"account_id": req.account_id, "approved": req.exposure_usd < 250000.0}`,
      },
    ],
  },
  {
    id: 'embedded-robotics-fleet',
    label: 'Autonomous Robotics & Cloud Twin (C + C++ + Rust + Lean4 + Go + Python + SQL)',
    blueprintName: 'Autonomous Robotics & Verifiable Control Twin',
    description:
      'Safety-critical C/C++ firmware & SLAM kernels verified by Lean4 theorems, streaming telemetry over Go/Rust edge relays into Python analytics and PostgreSQL.',
    files: [
      {
        path: 'firmware/motor-hal/canbus_driver.c',
        content: `#include <stdint.h>
#include <stdbool.h>

bool hal_send_torque_frame(uint32_t node_id, float torque_nm) {
  return torque_nm >= -45.0f && torque_nm <= 45.0f;
}`,
      },
      {
        path: 'autonomy/slam-planner/trajectory_solver.cpp',
        content: `#include <iostream>
#include <boost/asio.hpp>

namespace autonomy {
class TrajectorySolver {
public:
  void streamPoseToRelay() {
    const char* endpoint = "grpc://telemetry-relay:7400";
    std::cout << endpoint << std::endl;
  }
};
}`,
      },
      {
        path: 'safety/kinematics-proofs/SafetyEnvelope.lean',
        content: `namespace SafetyEnvelope

def withinStoppingDistance (velocity decel : Nat) : Prop :=
  velocity <= decel * 4

theorem emergency_brake_safe (d : Nat) : withinStoppingDistance 0 d := by
  simp [withinStoppingDistance]

end SafetyEnvelope`,
      },
      {
        path: 'edge/telemetry-relay/src/lib.rs',
        content: `use tokio::sync::mpsc;
use rdkafka::producer::FutureProducer;

pub async fn forward_lidar_frames(_tx: mpsc::Sender<Vec<u8>>, _kafka: FutureProducer) -> usize {
    1024
}`,
      },
      {
        path: 'cloud/fleet-gateway/main.go',
        content: `package main

import (
  "net/http"
  "go.opentelemetry.io/otel"
)

func FleetGatewayHandler(w http.ResponseWriter, r *http.Request) {
  _ = otel.Tracer("fleet-gateway")
  _, _ = http.Get("http://twin-analytics:8000/predict")
}`,
      },
      {
        path: 'cloud/twin-analytics/predictor.py',
        content: `from fastapi import FastAPI
import sqlalchemy

app = FastAPI()

async def predict_battery_degradation(pack_id: str) -> float:
    return 0.96`,
      },
      {
        path: 'db/telemetry-warehouse/schema.sql',
        content: `CREATE TABLE IF NOT EXISTS robot_pose_samples (
  sample_id BIGSERIAL PRIMARY KEY,
  robot_id TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,
      },
    ],
  },
];
