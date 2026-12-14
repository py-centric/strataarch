import { ArchitectureBlueprint } from '../types/architecture';

export interface BlueprintHistoryEntry {
  blueprint: ArchitectureBlueprint;
  label: string;
  timestamp: number;
  coalesceKey?: string;
}

export interface BlueprintHistoryState {
  past: BlueprintHistoryEntry[];
  present: BlueprintHistoryEntry;
  future: BlueprintHistoryEntry[];
  maxDepth: number;
}

export interface CommitHistoryOptions {
  coalesceKey?: string;
  coalesceWindowMs?: number;
  now?: number;
}

export function cloneBlueprint(blueprint: ArchitectureBlueprint): ArchitectureBlueprint {
  return structuredClone(blueprint);
}

export function areBlueprintsEqual(
  a: ArchitectureBlueprint,
  b: ArchitectureBlueprint,
): boolean {
  if (a === b) return true;
  if (
    a.id !== b.id ||
    a.name !== b.name ||
    a.paradigm !== b.paradigm ||
    a.deploymentStrategy !== b.deploymentStrategy ||
    a.nodes.length !== b.nodes.length ||
    a.edges.length !== b.edges.length
  ) {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export function createBlueprintHistory(
  initialBlueprint: ArchitectureBlueprint,
  maxDepth = 50,
  now = Date.now(),
): BlueprintHistoryState {
  return {
    past: [],
    present: {
      blueprint: cloneBlueprint(initialBlueprint),
      label: 'Initial architecture',
      timestamp: now,
    },
    future: [],
    maxDepth: Math.max(1, maxDepth),
  };
}

export function commitBlueprintChange(
  state: BlueprintHistoryState,
  nextBlueprint: ArchitectureBlueprint,
  label = 'Update architecture',
  options: CommitHistoryOptions = {},
): BlueprintHistoryState {
  if (areBlueprintsEqual(state.present.blueprint, nextBlueprint)) {
    return state;
  }

  const now = options.now ?? Date.now();
  const nextSnapshot: BlueprintHistoryEntry = {
    blueprint: cloneBlueprint(nextBlueprint),
    label,
    timestamp: now,
    coalesceKey: options.coalesceKey,
  };

  const canCoalesce =
    Boolean(options.coalesceKey) &&
    state.present.coalesceKey === options.coalesceKey &&
    state.past.length > 0 &&
    (options.coalesceWindowMs === undefined ||
      now - state.present.timestamp <= options.coalesceWindowMs);

  if (canCoalesce) {
    return {
      ...state,
      present: nextSnapshot,
      future: [],
    };
  }

  const cleanPreviousPresent: BlueprintHistoryEntry = {
    blueprint: state.present.blueprint,
    label: state.present.label,
    timestamp: state.present.timestamp,
  };

  const nextPast = [...state.past, cleanPreviousPresent];
  const trimmedPast =
    nextPast.length > state.maxDepth
      ? nextPast.slice(nextPast.length - state.maxDepth)
      : nextPast;

  return {
    ...state,
    past: trimmedPast,
    present: nextSnapshot,
    future: [],
  };
}

export function undoBlueprint(state: BlueprintHistoryState): BlueprintHistoryState {
  if (state.past.length === 0) {
    return state;
  }

  const previous = state.past[state.past.length - 1];
  const remainingPast = state.past.slice(0, -1);
  const detachedPresent: BlueprintHistoryEntry = {
    blueprint: state.present.blueprint,
    label: state.present.label,
    timestamp: state.present.timestamp,
  };

  return {
    ...state,
    past: remainingPast,
    present: {
      blueprint: cloneBlueprint(previous.blueprint),
      label: previous.label,
      timestamp: previous.timestamp,
    },
    future: [detachedPresent, ...state.future],
  };
}

export function redoBlueprint(state: BlueprintHistoryState): BlueprintHistoryState {
  if (state.future.length === 0) {
    return state;
  }

  const [next, ...remainingFuture] = state.future;
  const detachedPresent: BlueprintHistoryEntry = {
    blueprint: state.present.blueprint,
    label: state.present.label,
    timestamp: state.present.timestamp,
  };

  const nextPast = [...state.past, detachedPresent];
  const trimmedPast =
    nextPast.length > state.maxDepth
      ? nextPast.slice(nextPast.length - state.maxDepth)
      : nextPast;

  return {
    ...state,
    past: trimmedPast,
    present: {
      blueprint: cloneBlueprint(next.blueprint),
      label: next.label,
      timestamp: next.timestamp,
    },
    future: remainingFuture,
  };
}
