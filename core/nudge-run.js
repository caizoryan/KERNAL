import { groupMoveFields, nudgeStep } from "./handles.js";

// The caller supplies the participants and edit gesture at the start of a run.
export function nudgeRun({ participants, edit, quiet = 450, setTimer = setTimeout, clearTimer = clearTimeout }) {
	let dx = 0, dy = 0, timer = null, active = false;
	const commit = () => {
		if (!active) return;
		active = false;
		clearTimer(timer);
		edit(groupMoveFields(participants, dx, dy), false);
	};
	return {
		press(key, shift) {
			const step = nudgeStep(key, shift);
			if (!step) return false;
			dx += step[0]; dy += step[1]; active = true;
			edit(groupMoveFields(participants, dx, dy), true);
			clearTimer(timer);
			timer = setTimer(commit, quiet);
			return true;
		},
		commit,
	};
}
