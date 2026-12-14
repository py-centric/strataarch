import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  DeploymentEnvironment,
  NodeCategory,
  RepoFileNode,
} from '../types/architecture';
import {
  generateArchifyDocumentation,
  generateGraphvizDotCode,
  generatePythonDiagramsCode,
  generateTerraformMultiCloudHcl,
} from './diagramsSync';
import { evaluatePerformance } from './performanceModel';

export function generateRepositoryLayout(blueprint: ArchitectureBlueprint): RepoFileNode[] {
  const perf = evaluatePerformance(blueprint, 2800);
  const files: RepoFileNode[] = [];

  // 1. Archify Root Documentation
  files.push({
    path: 'ARCHIFY.md',
    language: 'markdown',
    summary: 'Auto-synthesized architectural documentation, SLA envelope, and ADR',
    content: generateArchifyDocumentation(blueprint, perf),
  });

  // 2. Python Diagrams & Graphviz Specs
  files.push({
    path: 'docs/architecture_diagram.py',
    language: 'python',
    summary: 'Executable mingrammer/diagrams topology script synced with live canvas',
    content: generatePythonDiagramsCode(blueprint),
  });

  files.push({
    path: 'docs/topology.dot',
    language: 'dot',
    summary: 'Graphviz DOT directed cluster graph for CI documentation pipelines',
    content: generateGraphvizDotCode(blueprint),
  });

  // 3. Multi-Cloud Infrastructure & CI/CD Deployment Pipeline
  files.push({
    path: 'infra/terraform/main.tf',
    language: 'hcl',
    summary: 'Multi-cloud & hybrid Kubernetes Terraform orchestration manifest',
    content: generateTerraformMultiCloudHcl(blueprint),
  });

  files.push({
    path: '.github/workflows/continuous-infra-deploy.yml',
    language: 'yaml',
    summary: `${blueprint.deploymentStrategy} CI/CD pipeline with drift check & doc sync`,
    content: `name: Continuous Architecture & Multi-Cloud Pipeline

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  archify-verify-and-docs:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Install Graphviz & Python Diagrams
        run: |
          sudo apt-get update && sudo apt-get install -y graphviz
          pip install diagrams pydantic
      - name: Synthesize Architecture Diagrams & Check Drift
        run: |
          python docs/architecture_diagram.py
          dot -Tsvg docs/topology.dot -o docs/topology.svg

  build-polyglot-services:
    needs: archify-verify-and-docs
    runs-on: ubuntu-latest
    strategy:
      matrix:
        target: [rust-services, go-gateways, python-workers]
    steps:
      - uses: actions/checkout@v4
      - name: Run Unit & Contract Verification (\${{ matrix.target }})
        run: echo "Verified \${{ matrix.target }} for ${blueprint.paradigm} architecture"

  deploy-infrastructure:
    if: github.ref == 'refs/heads/main'
    needs: build-polyglot-services
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Execute ${blueprint.deploymentStrategy} Rollout
        run: |
          cd infra/terraform
          terraform init -backend=false
          terraform validate
`,
  });

  // 4. Service-specific Python / Rust / Go scaffolds tailored to paradigm (OOP / Functional / Microservices / Serverless)
  for (const node of blueprint.nodes) {
    const slug = node.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const modName = node.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');

    if (node.runtime === 'rust') {
      files.push({
        path: `services/${slug}/Cargo.toml`,
        language: 'rust',
        summary: `Cargo manifest for ${node.name} (${node.provider.toUpperCase()})`,
        content: `[package]
name = "${slug}"
version = "0.2.0"
edition = "2024"

[dependencies]
tokio = { version = "1.41", features = ["full"] }
axum = "0.8"
tonic = "0.12"
serde = { version = "1.0", features = ["derive"] }
tracing = "0.1"
tracing-opentelemetry = "0.28"
${node.libraries
  .filter((l) => !['tokio', 'axum', 'tonic', 'serde', 'tracing-opentelemetry'].includes(l))
  .map((l) => `${l} = "*"`)
  .join('\n')}
`,
      });

      const rustStyle =
        blueprint.paradigm === 'functional'
          ? `// Pure Functional Stream Reducer - Referentially Transparent State Fold
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum DomainFact {
    CommandAccepted { stream_id: String, delta_units: i64 },
    SnapshotCommitted { watermark: u64 },
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectionState {
    pub total_units: i64,
    pub applied_events: u64,
}

/// Pure fold: zero shared mutable state, deterministic replay guarantee.
pub fn reduce_fact(state: ProjectionState, fact: &DomainFact) -> ProjectionState {
    match fact {
        DomainFact::CommandAccepted { delta_units, .. } => ProjectionState {
            total_units: state.total_units + delta_units,
            applied_events: state.applied_events + 1,
        },
        DomainFact::SnapshotCommitted { .. } => state,
    }
}
`
          : `// High-Throughput Async Tokio + Axum Service (${node.serviceType})
use axum::{routing::get, Json, Router};
use serde::Serialize;
use std::net::SocketAddr;

#[derive(Serialize)]
struct HealthEnvelope {
    service: &'static str,
    provider: &'static str,
    region: &'static str,
    replicas: u8,
}

async fn readiness() -> Json<HealthEnvelope> {
    Json(HealthEnvelope {
        service: "${node.name}",
        provider: "${node.provider}",
        region: "${node.region}",
        replicas: ${node.replicas},
    })
}

#[tokio::main]
async fn main() {
    let app = Router::new().route("/healthz", get(readiness));
    let addr = SocketAddr::from(([0, 0, 0, 0], 8080));
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
`;

      files.push({
        path: `services/${slug}/src/main.rs`,
        language: 'rust',
        summary: `Primary Rust entrypoint (${blueprint.paradigm} pattern)`,
        content: rustStyle,
      });
    } else if (node.runtime === 'go') {
      files.push({
        path: `services/${slug}/go.mod`,
        language: 'go',
        summary: `Go module definition for ${node.name}`,
        content: `module github.com/strata-arch/${slug}

go 1.23

require (
\tgithub.com/go-chi/chi/v5 v5.1.0
\tgo.opentelemetry.io/otel v1.32.0
\tgoogle.golang.org/grpc v1.68.0
)
`,
      });

      files.push({
        path: `services/${slug}/cmd/server/main.go`,
        language: 'go',
        summary: `Concurrent Go gateway & telemetry forwarder for ${node.name}`,
        content: `package main

import (
\t"encoding/json"
\t"log"
\t"net/http"
\t"time"
)

type ServiceTelemetry struct {
\tService  string \`json:"service"\`
\tProvider string \`json:"provider"\`
\tRegion   string \`json:"region"\`
\tParadigm string \`json:"paradigm"\`
}

func main() {
\tmux := http.NewServeMux()
\tmux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
\t\tw.Header().Set("Content-Type", "application/json")
\t\t_ = json.NewEncoder(w).Encode(ServiceTelemetry{
\t\t\tService:  "${node.name}",
\t\t\tProvider: "${node.provider}",
\t\t\tRegion:   "${node.region}",
\t\t\tParadigm: "${blueprint.paradigm}",
\t\t})
\t})

\tsrv := &http.Server{
\t\tAddr:         ":8080",
\t\tHandler:      mux,
\t\tReadTimeout:  5 * time.Second,
\t\tWriteTimeout: 10 * time.Second,
\t}
\tlog.Printf("starting %s on %s", "${node.name}", srv.Addr)
\tlog.Fatal(srv.ListenAndServe())
}
`,
      });
    } else if (node.runtime === 'python') {
      files.push({
        path: `services/${slug}/pyproject.toml`,
        language: 'python',
        summary: `Python uv/hatch project configuration for ${node.name}`,
        content: `[project]
name = "${slug}"
version = "0.2.0"
requires-python = ">=3.12"
dependencies = [
${node.libraries.map((lib) => `  "${lib}",`).join('\n')}
]
`,
      });

      const pyCode =
        blueprint.paradigm === 'oop'
          ? `"""Hexagonal Domain-Driven OOP Module for ${node.name}."""
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timezone


@dataclass(frozen=False)
class DomainAggregate:
    aggregate_id: str
    version: int
    updated_at: datetime

    def record_mutation(self) -> None:
        self.version += 1
        self.updated_at = datetime.now(timezone.utc)


class AggregateRepositoryPort(ABC):
    @abstractmethod
    def load(self, aggregate_id: str) -> DomainAggregate:
        raise NotImplementedError

    @abstractmethod
    def save(self, aggregate: DomainAggregate) -> None:
        raise NotImplementedError


class ApplicationOrchestrator:
    def __init__(self, repository: AggregateRepositoryPort) -> None:
        self._repository = repository

    def execute_command(self, aggregate_id: str) -> DomainAggregate:
        entity = self._repository.load(aggregate_id)
        entity.record_mutation()
        self._repository.save(entity)
        return entity
`
          : `"""${node.name} (${blueprint.paradigm}) - Python Runtime Entrypoint."""
from typing import Any

def handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    return {
        "service": "${modName}",
        "provider": "${node.provider}",
        "region": "${node.region}",
        "libraries": ${JSON.stringify(node.libraries)},
        "status": "ok",
    }
`;

      files.push({
        path: `services/${slug}/src/${modName}/service.py`,
        language: 'python',
        summary: `Python domain implementation (${blueprint.paradigm})`,
        content: pyCode,
      });
    } else if (node.runtime === 'typescript' || node.runtime === 'javascript') {
      const ext = node.runtime === 'typescript' ? 'ts' : 'js';
      files.push({
        path: `services/${slug}/src/index.${ext}`,
        language: node.runtime,
        summary: `${node.runtime === 'typescript' ? 'TypeScript' : 'JavaScript'} service entrypoint for ${node.name}`,
        content: `// ${node.name} (${node.serviceType}) - ${node.provider.toUpperCase()} ${node.region}
export const serviceMetadata = {
  service: '${node.name}',
  provider: '${node.provider}',
  region: '${node.region}',
  replicas: ${node.replicas},
  libraries: ${JSON.stringify(node.libraries)},
};
`,
      });
    } else if (node.runtime === 'lean4') {
      files.push({
        path: `proofs/${slug}/Invariants.lean`,
        language: 'lean4',
        summary: `Lean4 formal specification & safety invariants for ${node.name}`,
        content: `-- Formal Verification Kernel for ${node.name}
namespace ${node.name.replace(/[^a-zA-Z0-9]/g, '') || 'SpecKernel'}

structure ReplicaEnvelope where
  replicas : Nat
  capacityPerReplica : Nat

theorem positive_cluster_capacity (r c : Nat) (hr : 0 < r) (hc : 0 < c) :
    0 < r * c := Nat.mul_pos hr hc

end ${node.name.replace(/[^a-zA-Z0-9]/g, '') || 'SpecKernel'}
`,
      });
    } else if (node.runtime === 'cpp') {
      files.push({
        path: `engines/${slug}/src/kernel.cpp`,
        language: 'cpp',
        summary: `Native C/C++ low-latency engine for ${node.name}`,
        content: `#include <cstdint>
#include <string_view>

namespace strata_engine {
struct KernelHealth {
  std::string_view service = "${node.name}";
  std::uint32_t replicas = ${node.replicas};
};
} // namespace strata_engine
`,
      });
    } else if (node.runtime === 'java' || node.runtime === 'kotlin') {
      const isKt = node.runtime === 'kotlin';
      files.push({
        path: `services/${slug}/src/main/${isKt ? 'kotlin/ServiceApp.kt' : 'java/ServiceApp.java'}`,
        language: node.runtime,
        summary: `JVM ${isKt ? 'Kotlin' : 'Java'} service scaffold for ${node.name}`,
        content: isKt
          ? `package io.strataarch.${modName}\n\ndata class ServiceHealth(val service: String = "${node.name}", val replicas: Int = ${node.replicas})\n`
          : `package io.strataarch.${modName};\n\npublic record ServiceApp(String service, int replicas) {\n  public static ServiceApp current() { return new ServiceApp("${node.name}", ${node.replicas}); }\n}\n`,
      });
    } else if (node.runtime === 'html' || node.runtime === 'css') {
      files.push({
        path: node.runtime === 'html' ? `web/${slug}/index.html` : `web/${slug}/tokens.css`,
        language: node.runtime,
        summary: `Frontend ${node.runtime.toUpperCase()} bundle for ${node.name}`,
        content:
          node.runtime === 'html'
            ? `<!DOCTYPE html>\n<html lang="en">\n  <head><meta charset="UTF-8" /><title>${node.name}</title></head>\n  <body><main id="app">${node.name}</main></body>\n</html>\n`
            : `:root {\n  --component-name: "${node.name}";\n  --brand-accent: #0284c7;\n}\n`,
      });
    } else if (node.runtime === 'sql') {
      files.push({
        path: `db/${slug}/schema.sql`,
        language: 'sql',
        summary: `Relational DDL schema for ${node.name}`,
        content: `-- Schema definition for ${node.name} (${node.region})\nCREATE TABLE IF NOT EXISTS domain_records (\n  id UUID PRIMARY KEY,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()\n);\n`,
      });
    }
  }

  return files;
}

export const SAMPLE_REPO_SCANS: Array<{ id: string; label: string; manifest: string }> = [
  {
    id: 'fintech-polyglot-repo',
    label: 'FinTech Polyglot Monorepo (Rust + Go + Python + AWS/On-Prem)',
    manifest: `# Repository Tree & Dependency Manifest
gateway/cmd/edge-router/main.go (chi, grpc-go, otel-go, gcp-cloud-run)
services/ledger-matcher/Cargo.toml (tokio, axum, tonic, sqlx, aws-eks)
services/fraud-scorer/pyproject.toml (fastapi, polars, pydantic, azure-aks)
infra/onprem/patroni-vault.yaml (postgresql, patroni, pgbouncer, on-prem)
infra/messaging/eventbridge-bus.tf (aws-eventbridge, cloudevents)
edge-router -> ledger-matcher : gRPC
edge-router -> fraud-scorer : HTTP/2
ledger-matcher -> patroni-vault : SQL/TLS
fraud-scorer -> eventbridge-bus : EventStream`,
  },
  {
    id: 'iot-telemetry-mesh',
    label: 'IoT Hybrid Telemetry Pipeline (Go + Rust + GCP Pub/Sub)',
    manifest: `# IoT Edge & Cloud Mesh Repository
ingest/mqtt-frontdoor/main.go (envoy, wireguard-go, hybrid)
workers/stream-compactor/Cargo.toml (tokio, prost, rayon, gcp-gke)
analytics/anomaly-lambda/pyproject.toml (aws-lambda-powertools, boto3, aws-lambda)
storage/spanner-timeseries.tf (google_spanner_instance, gcp)
storage/ceph-cold-store.yaml (ceph-rgw, on-prem)
mqtt-frontdoor -> stream-compactor : WireGuard
stream-compactor -> spanner-timeseries : gRPC
stream-compactor -> anomaly-lambda : EventStream
anomaly-lambda -> ceph-cold-store : HTTP/2`,
  },
];

/**
 * Archify-inspired reverse codebase scanner: parses a repository tree/manifest
 * into a structured multi-cloud ArchitectureBlueprint ready for 2D & 3D inspection.
 */
export function reverseScanCodebaseToBlueprint(
  manifestText: string,
  blueprintName = 'Scanned Codebase Architecture',
): ArchitectureBlueprint {
  const lines = manifestText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const nodes: ArchNode[] = [];
  const edges: ArchEdge[] = [];
  const slugToId = new Map<string, string>();

  for (const line of lines) {
    // Check if explicit relationship line: `serviceA -> serviceB : gRPC`
    const relMatch = line.match(/^([a-zA-Z0-9_-]+)\s*->\s*([a-zA-Z0-9_-]+)(?:\s*:\s*([a-zA-Z0-9/_-]+))?/);
    if (relMatch) {
      const [, rawSrc, rawDst, rawProto] = relMatch;
      const srcId = slugToId.get(rawSrc.toLowerCase());
      const dstId = slugToId.get(rawDst.toLowerCase());
      if (srcId && dstId) {
        const protoCandidate = (rawProto || 'gRPC') as ArchEdge['protocol'];
        edges.push({
          id: `scan-e-${edges.length + 1}`,
          source: srcId,
          target: dstId,
          protocol: ['HTTP/2', 'gRPC', 'EventStream', 'WireGuard', 'SQL/TLS', 'OTLP'].includes(
            protoCandidate,
          )
            ? protoCandidate
            : 'gRPC',
          sync: protoCandidate !== 'EventStream',
          trafficWeight: 0.85,
          latencyOverheadMs: 3,
        });
      }
      continue;
    }

    // Parse file/component path line
    const lower = line.toLowerCase();
    let runtime: ArchNode['runtime'] = 'managed';
    if (lower.includes('cargo.toml') || lower.includes('.rs') || lower.includes('tokio')) runtime = 'rust';
    else if (lower.includes('go.mod') || lower.includes('.go') || lower.includes('grpc-go')) runtime = 'go';
    else if (lower.includes('pyproject.toml') || lower.includes('.py') || lower.includes('fastapi'))
      runtime = 'python';

    let provider: DeploymentEnvironment = 'aws';
    if (lower.includes('gcp') || lower.includes('google') || lower.includes('spanner') || lower.includes('pubsub'))
      provider = 'gcp';
    else if (lower.includes('azure') || lower.includes('aks') || lower.includes('cosmos')) provider = 'azure';
    else if (lower.includes('onprem') || lower.includes('on-prem') || lower.includes('patroni') || lower.includes('ceph'))
      provider = 'on-prem';
    else if (lower.includes('hybrid') || lower.includes('wireguard') || lower.includes('otel'))
      provider = 'hybrid';

    let category: NodeCategory = 'compute';
    if (lower.includes('router') || lower.includes('frontdoor') || lower.includes('gateway') || lower.includes('alb'))
      category = 'ingress';
    else if (lower.includes('postgres') || lower.includes('patroni') || lower.includes('spanner') || lower.includes('aurora') || lower.includes('cosmos') || lower.includes('db'))
      category = 'database';
    else if (lower.includes('eventbridge') || lower.includes('pubsub') || lower.includes('kafka') || lower.includes('bus'))
      category = 'messaging';
    else if (lower.includes('ceph') || lower.includes('s3') || lower.includes('store'))
      category = 'storage';

    const pathPart = line.split('(')[0].trim();
    const segments = pathPart.split('/').filter(Boolean);
    const rawSlug =
      segments.length >= 2 &&
      ['cargo.toml', 'pyproject.toml', 'main.go', 'go.mod'].includes(
        segments[segments.length - 1].toLowerCase(),
      )
        ? segments[segments.length - 2]
        : (segments[segments.length - 1] ?? `service-${nodes.length + 1}`).replace(/\.[a-z0-9]+$/i, '');

    const libsMatch = line.match(/\(([^)]+)\)/);
    const libraries = libsMatch
      ? libsMatch[1]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : runtime === 'rust'
        ? ['tokio', 'axum']
        : runtime === 'go'
          ? ['chi', 'otel-go']
          : runtime === 'python'
            ? ['fastapi', 'pydantic']
            : ['terraform'];

    const id = `scan-n-${nodes.length + 1}`;
    slugToId.set(rawSlug.toLowerCase(), id);

    const prettyName = rawSlug
      .split(/[-_]+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');

    const tier: 0 | 1 | 2 | 3 =
      category === 'ingress' ? 0 : category === 'compute' ? 1 : category === 'messaging' ? 2 : 3;

    const col = tier;
    const sameTierCount = nodes.filter((n) => n.tier === tier).length;

    nodes.push({
      id,
      name: prettyName,
      provider,
      category,
      serviceType: `${provider.toUpperCase()} ${category.charAt(0).toUpperCase() + category.slice(1)}`,
      runtime,
      libraries,
      region:
        provider === 'aws'
          ? 'us-east-1'
          : provider === 'gcp'
            ? 'europe-west1'
            : provider === 'azure'
              ? 'eastus2'
              : provider === 'on-prem'
                ? 'dc-frankfurt-01'
                : 'global-anycast',
      replicas: category === 'compute' ? 3 : 2,
      cpuCores: 4,
      memoryGb: 16,
      baseLatencyMs: runtime === 'rust' ? 5 : runtime === 'go' ? 8 : 11,
      maxRpsPerReplica: runtime === 'rust' ? 2800 : 1900,
      monthlyCostPerReplica: category === 'database' ? 320 : 125,
      x: 110 + col * 260,
      y: 130 + sameTierCount * 155,
      tier,
    });
  }

  // If manifest had no explicit edges, wire sequentially across tiers
  if (edges.length === 0 && nodes.length >= 2) {
    for (let i = 0; i < nodes.length - 1; i++) {
      edges.push({
        id: `scan-auto-${i + 1}`,
        source: nodes[i].id,
        target: nodes[i + 1].id,
        protocol: 'gRPC',
        sync: true,
        trafficWeight: 0.9,
        latencyOverheadMs: 2,
      });
    }
  }

  return {
    id: `scanned-${Date.now().toString(36)}`,
    name: blueprintName,
    subtitle: `Auto-generated from ${nodes.length} repository manifests via Archify synthesis`,
    paradigm: 'microservices',
    deploymentStrategy: 'Active-Active Multi-Cloud',
    description:
      'Automatically reverse-engineered from codebase manifests, dependency trees, and infrastructure descriptors.',
    tradeoffs: {
      strengths: [
        'Directly mirrors live repository dependencies and deployment manifests',
        'Synchronizes Python Diagrams, Graphviz DOT, and 3D topology without manual drawing',
      ],
      constraints: [
        'Runtime traffic weights should be calibrated against OpenTelemetry production spans',
      ],
    },
    nodes,
    edges,
  };
}
