// Builds a Solid h() element now. A bare h() is lazy: its parent's insert builds it, and that insert disposes the effects
// it owns whenever it re-runs, so a For/Show/component body made that way stops updating. Use `el` at the root of every
// For/Show/component body; children inside it may stay plain h().
import h from "solid-js/h";

export const el = (...args) => h(...args)();
