// A sequence of arrow presses previews one Move and commits it as one Nudge (or steps selected sliders),
// Escape steps out of groups / Tune mode / selection, and ⌘⌥⇧⏎ resets Focus.
import { groupMoveFields } from "../sdk/handle-movement.js";
import { filterView, modeView, selectView } from "../engine/view-state.js";
import { clock } from "./clock.js";
import { handleEdit } from "./handle-edit.js";
import { framePlacements, moveParticipants } from "./frame-placements.js";

const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const placementsOf = (evaluation) => Object.values(evaluation()?.results ?? {}).flatMap(framePlacements);
const SLIDER = "core/slider";

export function frameKeys(store, evaluation) {
	const edit = handleEdit(store, evaluation, "nudge");
	let active;
	let timer;

	function finish(cancel = false) {
		if (!active) return;
		clearTimeout(timer);
		const { participants, fields, dx, dy } = active;
		active = undefined;
		const next = cancel ? {} : fields ?? groupMoveFields(participants, dx, dy);
		edit(next, { cancel, commit: !cancel });
	}

	return {
		press(event) {
			const view = store.view();
			const selection = view.selection.nodes;
			const placements = placementsOf(evaluation);
			if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && event.altKey && event.shiftKey) {
				store.updateView((current) => filterView(current, { focus: "all" }));
				return true;
			}
			if (event.key === "Escape") {
				if (selection.length) {
					finish(true);
					const parents = new Set();
					for (const placement of placements) if (placement.parent && selection.includes(placement.node)) parents.add(placement.parent.node);
					if (parents.size) {
						store.updateView((current) => selectView(current, { nodes: [...parents], edges: [] }));
						return true;
					}
					if (view.mode === "tune") {
						store.updateView((current) => modeView(current, "graph"));
						return true;
					}
					store.updateView((current) => selectView(current, { nodes: [], edges: [] }));
					return true;
				}
				if (view.mode === "tune") {
					store.updateView((current) => modeView(current, "graph"));
					return true;
				}
			}
			const step = direction[event.key];
			if (!step || event.altKey || event.metaKey || event.ctrlKey || !store.canEdit()) return false;
			if (active?.selection !== selection) finish();
			const stride = event.shiftKey ? 10 : 1;
			if (!active && view.mode === "graph") {
				const participants = moveParticipants(placements, selection, evaluation(), store.document(), { playing: clock.playing() });
				if (participants.length) active = { kind: "move", participants, selection, dx: 0, dy: 0 };
			}
			if (!active) {
				const doc = store.document();
				const sliders = selection.filter((id) => doc?.nodes[id]?.component === SLIDER && !(evaluation()?.results[id]?.wired ?? []).includes("value"));
				if (!sliders.length) return false;
				const origins = Object.fromEntries(sliders.map((id) => {
					const r = evaluation()?.results[id];
					const d = { ...r?.data, ...r?.inputs };
					return [id, { value: Number(d.value ?? 0.5), min: Number(d.min ?? 0), max: Number(d.max ?? 1), step: Number(d.step ?? 0.01) }];
				}));
				active = { kind: "slider", origins, selection, count: 0 };
			}
			if (active.kind === "move") {
				active.dx += stride * step[0];
				active.dy += stride * step[1];
				edit(groupMoveFields(active.participants, active.dx, active.dy));
			} else {
				const sign = step[0] || -step[1];
				active.count += sign * stride;
				active.fields = Object.fromEntries(Object.entries(active.origins).map(([id, s]) => [
					id,
					{ value: Number(Math.min(s.max, Math.max(s.min, s.value + active.count * s.step)).toFixed(6)) },
				]));
				edit(active.fields);
			}
			clearTimeout(timer);
			timer = setTimeout(finish, 450);
			return true;
		},
		dispose: () => finish(true),
	};
}
