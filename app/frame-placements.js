// A Frame places nested Handles in its own points and derives entry depth from the selection.
import { IDENTITY, applyMatrix, invert, multiply } from "../sdk/geometry.js";
import { blockedHandleInputs } from "../engine/handles.js";

const innerMatrix = ({ handle, matrix }) => handle.matrix ? multiply(matrix, handle.matrix) : matrix;
export { innerMatrix };

export function framePlacements(result) {
	const own = result?.handles?.find(({ handle }) => handle.frame);
	if (!own || own.handle.editable === false) return [];
	const placements = [];
	const walk = (list, parent, matrix, prefix, results) => {
		for (const [i, entry] of (list ?? []).entries()) {
			const { node, handle } = entry;
			const key = JSON.stringify([prefix, entry.key ?? i, node]);
			if (handle.passThrough) {
				walk(handle.children, parent, innerMatrix({ handle, matrix }), key, handle.results ?? results);
			} else {
				const placement = { node, handle, matrix, key, parent, results, depth: (parent?.depth ?? -1) + 1 };
				placements.push(placement);
				walk(handle.children, placement, innerMatrix(placement), key, results);
			}
		}
	};
	walk(own.handle.children, null, IDENTITY, "", null);
	return placements;
}

const hit = (placement, at) => {
	const inverse = invert(placement.matrix);
	return inverse && placement.handle.hit?.(applyMatrix(inverse, at));
};

export function enteredGroups(placements, selection) {
	const chosen = new Set(selection);
	const groups = new Set();
	for (const placement of placements) {
		if (!chosen.has(placement.node)) continue;
		for (let up = placement.parent; up; up = up.parent) groups.add(up);
	}
	return [...groups].sort((a, b) => b.depth - a.depth);
}

const pickIn = (placements, parent, at) => placements.findLast((entry) => entry.parent === parent && hit(entry, at));

export function pickAt(placements, selection, at) {
	for (const group of [...enteredGroups(placements, selection), null]) {
		const picked = pickIn(placements, group, at);
		if (picked) return picked;
	}
	return null;
}

export function enterAt(placements, selection, at) {
	const chosen = new Set(selection);
	const groups = placements.filter((placement) => placement.handle.children?.length && chosen.has(placement.node) && hit(placement, at));
	for (const group of groups.sort((a, b) => b.depth - a.depth)) {
		const picked = pickIn(placements, group, at);
		if (picked) return picked;
	}
	return null;
}

export function placementInputs(placement, evaluation) {
	const result = (placement.results ?? evaluation?.results)?.[placement.node];
	return { ...result?.data, ...result?.inputs };
}

export function moveParticipants(placements, selection, evaluation, document, options) {
	const chosen = new Set(selection);
	const seen = new Set();
	return placements.flatMap((placement) => {
		const { node, handle, matrix } = placement;
		if (!chosen.has(node) || seen.has(node) || !handle.move || !invert(matrix)) return [];
		seen.add(node);
		return [{ node, handle, matrix, origin: placementInputs(placement, evaluation), blocked: blockedHandleInputs(evaluation, document, node, options) }];
	});
}
