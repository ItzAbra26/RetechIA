import { useCallback, useRef, useState } from "react";
import type { Plan } from "../domain/types";
export function useProjectHistory(initial: () => Plan) {
  const [state, setState] = useState(() => ({
    past: [] as Plan[],
    present: initial(),
    future: [] as Plan[],
    label: "Proyecto inicial",
  }));
  const current = useRef(state);
  current.current = state;
  const commit = useCallback(
    (plan: Plan, label = "Editar proyecto") =>
      setState((s) =>
        plan === s.present
          ? s
          : {
              past: [...s.past, s.present].slice(-50),
              present: plan,
              future: [],
              label,
            },
      ),
    [],
  );
  const reset = useCallback(
    (plan: Plan) =>
      setState({
        past: [],
        present: plan,
        future: [],
        label: "Proyecto abierto",
      }),
    [],
  );
  const undo = useCallback(
    () =>
      setState((s) =>
        s.past.length
          ? {
              past: s.past.slice(0, -1),
              present: s.past.at(-1)!,
              future: [s.present, ...s.future].slice(0, 50),
              label: "Deshacer",
            }
          : s,
      ),
    [],
  );
  const redo = useCallback(
    () =>
      setState((s) =>
        s.future.length
          ? {
              past: [...s.past, s.present].slice(-50),
              present: s.future[0],
              future: s.future.slice(1),
              label: "Rehacer",
            }
          : s,
      ),
    [],
  );
  return {
    plan: state.present,
    commit,
    reset,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    label: state.label,
  };
}
