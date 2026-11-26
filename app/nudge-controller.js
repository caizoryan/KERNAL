// Reactive lifetime of a nudge gesture. `steppers(selection)` gives the selected nodes that arrow
// keys step rather than move (a slider's value), as [{ node, step(steps) → fields }].
// Geometry and accumulated fields live in core/nudge-run.
import { createMemo, createEffect, onCleanup, untrack } from "solid-js";
import { nudgeRun } from "/core/nudge-run.js";
import { nudgeStep, nudgeParticipants } from "/core/handles.js";
import { sameList } from "/core/stable-list.js";

export function nudgeController({ mode, selection, results, editMany, steppers = () => [], playing = () => false, setTimer = setTimeout, clearTimer = clearTimeout }) {
 let active = null;
 const commit = () => { const run = active; active = null; run?.commit(); };
 const scope = createMemo(() => [mode(), ...selection()], [], { equals: sameList });
 createEffect(() => { scope(); untrack(commit); });
 onCleanup(() => untrack(commit));
 return {
  commit,
  press(key, shift) {
   if (mode() !== "normal" || !nudgeStep(key, shift)) return false;
   if (!active) {
    const participants = nudgeParticipants(results(), selection(), { playing: playing() });
    const stepping = steppers(selection());
    if (!participants.length && !stepping.length) return false;
    active = nudgeRun({ participants, steppers: stepping, edit: editMany("nudge"), clearTimer, setTimer: (callback, delay) => setTimer(() => { callback(); active = null; }, delay) });
   }
   return active.press(key, shift);
  },
 };
}
