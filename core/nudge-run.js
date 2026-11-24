import { groupMoveFields, nudgeStep } from "./handles.js";

// One run of arrow presses: the movable Handles in `participants` move by the summed offset, and
// each of `steppers` ({ node, step(steps) → fields }) is stepped by the summed steps, → and ↑
// counting up, ← and ↓ down (10 at a time with ⇧). Every press previews; the run commits once.
// The caller supplies the participants, steppers and edit gesture at the start of a run.
export function nudgeRun({ participants = [], steppers = [], edit, quiet = 450, setTimer = setTimeout, clearTimer = clearTimeout }) {
	let dx = 0, dy = 0, timer = null, active = false;
	const fields = () => {
		const out = groupMoveFields(participants, dx, dy);
		for (const { node, step } of steppers) {
			const stepped = step(dx - dy);
			if (stepped && Object.keys(stepped).length) out[node] = { ...out[node], ...stepped };
		}
		return out;
	};
	const commit = () => {
		if (!active) return;
		active = false;
		clearTimer(timer);
		edit(fields(), false);
	};
	return {
		press(key, shift) {
			const step = nudgeStep(key, shift);
			if (!step) return false;
			dx += step[0]; dy += step[1]; active = true;
			edit(fields(), true);
			clearTimer(timer);
			timer = setTimer(commit, quiet);
			return true;
		},
		commit,
	};
}
