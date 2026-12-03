// The gradient's middle stops in order (shared by gradient.js and its Display).

const present = (value) => value != null && value !== "";
const percent = (value) => (present(value) && Number.isFinite(Number(value)) ? Math.min(100, Math.max(0, Number(value))) : 50);

// The middle stops in order of position: via (index "via") and each of `stops` (index 0, 1, ...),
// as { colour, at, index }. Entries with no colour are left out.
export function middleStops({ via, viaAt, stops }) {
	const list = present(via) ? [{ colour: via, at: percent(viaAt), index: "via" }] : [];
	(Array.isArray(stops) ? stops : []).forEach((stop, index) => {
		if (present(stop?.colour)) list.push({ colour: stop.colour, at: percent(stop.at), index });
	});
	// Stable: equal positions keep via first, then the list's order.
	return list.sort((a, b) => a.at - b.at);
}
