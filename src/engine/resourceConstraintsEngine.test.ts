import { describe, expect, it } from 'bun:test';
import { ARCHITECTURE_TEMPLATES } from './catalogAndTemplates.ts';
import { evaluatePerformance } from './performanceModel.ts';
import {
  applyResourceConstraintMitigation,
  buildStrataArchToArchifyIrV2Json,
  evaluateResourceConstraints,
} from './resourceConstraintsEngine.ts';

describe('StrataArch Step Functions & Cloud Resource Constraints', () => {
  it('flags Step Functions 256 KB payload, 25K history events, and 4K/s transition rate breaches on Saga template', () => {
    const sagaBp = ARCHITECTURE_TEMPLATES.find((t) => t.id === 'aws-step-functions-saga');
    expect(sagaBp).toBeDefined();
    const perf = evaluatePerformance(sagaBp!, 3200);
    const report = evaluateResourceConstraints(sagaBp!, perf, 320, {
      simulatedTransitionsPerSec: 4400,
      mode: 'interactive',
    });

    const sfEvals = report.evaluations.filter((e) => e.nodeId === 'sf-orchestrator');
    const ruleCodes = new Set(sfEvals.map((e) => e.ruleCode));
    expect(ruleCodes.has('STEPFN-256KB')).toBe(true);
    expect(ruleCodes.has('STEPFN-25K-HISTORY')).toBe(true);
    expect(ruleCodes.has('STEPFN-TRANSITION-RATE')).toBe(true);
    expect(sfEvals.every((e) => e.status === 'exceeded')).toBe(true);
    expect(report.exportBlocked).toBe(false);
  });

  it('applies one-click interactive mitigations to resolve Step Functions quota violations', () => {
    let sagaBp = ARCHITECTURE_TEMPLATES.find((t) => t.id === 'aws-step-functions-saga')!;
    const perf = evaluatePerformance(sagaBp, 3200);
    let report = evaluateResourceConstraints(sagaBp, perf, 320, {
      simulatedTransitionsPerSec: 4400,
      mode: 'interactive',
    });

    for (const ev of report.evaluations.filter((e) => e.nodeId === 'sf-orchestrator' && e.status === 'exceeded')) {
      sagaBp = applyResourceConstraintMitigation(sagaBp, ev);
    }

    report = evaluateResourceConstraints(sagaBp, perf, 320, {
      simulatedTransitionsPerSec: 4400,
      mode: 'interactive',
    });
    const remainingExceeded = report.evaluations.filter(
      (e) => e.nodeId === 'sf-orchestrator' && e.status === 'exceeded',
    );
    expect(remainingExceeded.length).toBe(0);
  });

  it('enforces strict-gate block and exports valid ArchifyIR v2 JSON once waived', () => {
    const sagaBp = ARCHITECTURE_TEMPLATES.find((t) => t.id === 'aws-step-functions-saga')!;
    const perf = evaluatePerformance(sagaBp, 3200);

    const blocked = evaluateResourceConstraints(sagaBp, perf, 320, {
      simulatedTransitionsPerSec: 4400,
      mode: 'strict-gate',
    });
    expect(blocked.exportBlocked).toBe(true);

    const waived = evaluateResourceConstraints(sagaBp, perf, 320, {
      simulatedTransitionsPerSec: 4400,
      mode: 'strict-gate',
      waivers: blocked.evaluations
        .filter((e) => e.status === 'exceeded')
        .map((e) => ({ nodeId: e.nodeId, ruleCode: e.ruleCode, reason: 'Verified in test' })),
    });
    expect(waived.exportBlocked).toBe(false);

    const irJson = JSON.parse(buildStrataArchToArchifyIrV2Json(sagaBp, waived));
    expect(irJson.schema_version).toBe('pc-sitemap.arch/v2');
    expect(irJson.source).toBe('strataarch');
    expect(irJson.nodes.length).toBe(sagaBp.nodes.length);
  });
});
