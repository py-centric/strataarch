import { useCallback, useEffect, useReducer } from 'react';
import { ArchitectureBlueprint } from '../types/architecture';
import {
  BlueprintHistoryEntry,
  BlueprintHistoryState,
  commitBlueprintChange,
  CommitHistoryOptions,
  createBlueprintHistory,
  redoBlueprint,
  undoBlueprint,
} from '../engine/blueprintHistory';

type BlueprintUpdater =
  | ArchitectureBlueprint
  | ((prev: ArchitectureBlueprint) => ArchitectureBlueprint);

interface MultiProjectHistoryStore {
  activeScopeKey: string;
  maxDepth: number;
  byScope: Record<string, BlueprintHistoryState>;
}

type HistoryAction =
  | {
      type: 'COMMIT';
      updater: BlueprintUpdater;
      label: string;
      options?: CommitHistoryOptions;
    }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | {
      type: 'ACTIVATE_PROJECT_SCOPE';
      scopeKey: string;
      blueprint: ArchitectureBlueprint;
    };

function multiProjectHistoryReducer(
  store: MultiProjectHistoryStore,
  action: HistoryAction,
): MultiProjectHistoryStore {
  const currentHistory = store.byScope[store.activeScopeKey];

  switch (action.type) {
    case 'COMMIT': {
      const nextBlueprint =
        typeof action.updater === 'function'
          ? action.updater(currentHistory.present.blueprint)
          : action.updater;
      const updated = commitBlueprintChange(
        currentHistory,
        nextBlueprint,
        action.label,
        action.options,
      );
      if (updated === currentHistory) return store;
      return {
        ...store,
        byScope: {
          ...store.byScope,
          [store.activeScopeKey]: updated,
        },
      };
    }
    case 'UNDO': {
      const updated = undoBlueprint(currentHistory);
      if (updated === currentHistory) return store;
      return {
        ...store,
        byScope: {
          ...store.byScope,
          [store.activeScopeKey]: updated,
        },
      };
    }
    case 'REDO': {
      const updated = redoBlueprint(currentHistory);
      if (updated === currentHistory) return store;
      return {
        ...store,
        byScope: {
          ...store.byScope,
          [store.activeScopeKey]: updated,
        },
      };
    }
    case 'ACTIVATE_PROJECT_SCOPE': {
      const existingScope = store.byScope[action.scopeKey];
      if (existingScope) {
        return {
          ...store,
          activeScopeKey: action.scopeKey,
        };
      }
      return {
        ...store,
        activeScopeKey: action.scopeKey,
        byScope: {
          ...store.byScope,
          [action.scopeKey]: createBlueprintHistory(action.blueprint, store.maxDepth),
        },
      };
    }
    default:
      return store;
  }
}

export interface UseBlueprintHistoryResult {
  blueprint: ArchitectureBlueprint;
  activeScopeKey: string;
  pastHistory: BlueprintHistoryEntry[];
  presentEntry: BlueprintHistoryEntry;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undoLabel: string | null;
  redoLabel: string | null;
  commitBlueprint: (
    updater: BlueprintUpdater,
    label?: string,
    options?: CommitHistoryOptions,
  ) => void;
  activateProjectScope: (scopeKey: string, initialBlueprint: ArchitectureBlueprint) => void;
  undo: () => void;
  redo: () => void;
}

export function useBlueprintHistory(
  initialBlueprint: ArchitectureBlueprint,
  maxDepth = 50,
  initialScopeKey = 'default-local',
): UseBlueprintHistoryResult {
  const [store, dispatch] = useReducer(
    multiProjectHistoryReducer,
    { initialBlueprint, maxDepth, initialScopeKey },
    ({ initialBlueprint: initBp, maxDepth: depth, initialScopeKey: scope }) => ({
      activeScopeKey: scope,
      maxDepth: depth,
      byScope: {
        [scope]: createBlueprintHistory(initBp, depth),
      },
    }),
  );

  const state = store.byScope[store.activeScopeKey];

  const commitBlueprint = useCallback(
    (
      updater: BlueprintUpdater,
      label = 'Update architecture',
      options?: CommitHistoryOptions,
    ) => {
      dispatch({ type: 'COMMIT', updater, label, options });
    },
    [],
  );

  const activateProjectScope = useCallback(
    (scopeKey: string, bp: ArchitectureBlueprint) => {
      dispatch({ type: 'ACTIVATE_PROJECT_SCOPE', scopeKey, blueprint: bp });
    },
    [],
  );

  const undo = useCallback(() => {
    dispatch({ type: 'UNDO' });
  }, []);

  const redo = useCallback(() => {
    dispatch({ type: 'REDO' });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (state.past.length > 0) {
          e.preventDefault();
          dispatch({ type: 'UNDO' });
        }
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
        if (state.future.length > 0) {
          e.preventDefault();
          dispatch({ type: 'REDO' });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [state.past.length, state.future.length]);

  const canUndo = state.past.length > 0;
  const canRedo = state.future.length > 0;

  return {
    blueprint: state.present.blueprint,
    activeScopeKey: store.activeScopeKey,
    pastHistory: state.past,
    presentEntry: state.present,
    canUndo,
    canRedo,
    undoCount: state.past.length,
    redoCount: state.future.length,
    undoLabel: canUndo ? state.present.label : null,
    redoLabel: canRedo ? state.future[0]?.label ?? null : null,
    commitBlueprint,
    activateProjectScope,
    undo,
    redo,
  };
}
