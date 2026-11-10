// One Frame Display's canvas: created on first use, kept for the Display's lifetime, redrawn in
// place. Not shared with other Displays and never used for raster export. DOM-free: the canvas
// factory, painter and Clock scheduling are injected, so allocation and staleness are testable.
//
// Every paint supersedes the callbacks (image arrivals) handed to the one before it, and so does
// `release` and `dispose`: a late callback, or one queued on the Clock, finds itself out of date and
// does nothing. Nothing paints after `dispose`.
export function canvasSurface({ create, render, schedule, scale }) {
	let canvas = null;
	let epoch = 0;
	let disposed = false;

	function paint(surface, marks, size, token) {
		if (disposed || token !== epoch) return;
		const redraw = () => schedule(() => paint(surface, marks, size, token));
		render(canvas, marks, { width: size.width, height: size.height, scale: scale(), redraw });
	}

	return {
		// Draws `marks` now, into the retained canvas, and puts that canvas in `surface`.
		draw(surface, marks, size) {
			if (disposed) return;
			if (!canvas) canvas = create();
			const token = ++epoch;
			paint(surface, marks, size, token);
			canvas.style.width = `${size.width}px`;
			canvas.style.height = `${size.height}px`;
			if (surface.firstChild !== canvas || surface.childNodes.length !== 1) surface.replaceChildren(canvas);
		},
		// Another renderer takes the surface: pending callbacks for this one are void.
		release() {
			epoch++;
		},
		dispose() {
			disposed = true;
			epoch++;
		},
		get canvas() {
			return canvas;
		},
	};
}
