// A sequence of arrow presses previews one Move and commits it as one Nudge.
import { groupMoveFields } from "../sdk/handle-movement.js";
import { selectView } from "../engine/view-state.js";
import { clock } from "./clock.js";
import { handleEdit } from "./handle-edit.js";
import { framePlacements, moveParticipants } from "./frame-placements.js";

const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const placementsOf = (evaluation) => Object.values(evaluation()?.results ?? {}).flatMap(framePlacements);

export function frameKeys(store, evaluation) {
	const edit = handleEdit(store, evaluation, "nudge");
	let active;
	let timer;

	function finish(cancel = false) {
		if (!active) return;
		clearTimeout(timer);
		const { participants, dx, dy } = active;
		active = undefined;
		edit(cancel ? {} : groupMoveFields(participants, dx, dy), { cancel, commit: !cancel });
	}

	return {
		press(event) {
			const view = store.view();
			const selection = view.selection.nodes;
			const placements = placementsOf(evaluation);
			if (event.key === "Escape" && selection.length) {
				finish(true);
				const parents = new Set();
				for (const placement of placements) if (placement.parent && selection.includes(placement.node)) parents.add(placement.parent.node);
				store.updateView((current) => selectView(current, { nodes: [...parents], edges: [] }));
				return true;
			}
			const step = direction[event.key];
			if (!step || event.altKey || event.metaKey || event.ctrlKey || view.mode !== "graph" || !store.canEdit()) return false;
			if (active?.selection !== selection) finish();
			if (!active) {
				const participants = moveParticipants(placements, selection, evaluation(), store.document(), { playing: clock.playing() });
				if (!participants.length) return false;
				active = { participants, selection, dx: 0, dy: 0 };
			}
			const stride = event.shiftKey ? 10 : 1;
			active.dx += stride * step[0];
			active.dy += stride * step[1];
			edit(groupMoveFields(active.participants, active.dx, active.dy));
			clearTimeout(timer);
			timer = setTimeout(finish, 450);
			return true;
		},
		dispose: () => finish(true),
	};
}
