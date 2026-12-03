// The one pointer-capture drag lifecycle every Board gesture uses (pan, node move, marquee, wire drawing, Handles):
// a press, a threshold so a click stays a click, live moves for a local preview, and one end that either commits
// (the caller sends one Transaction) or cancels (the caller drops its preview). Modelled on ui-sdk's createDragSession.

const SWALLOW_MS = 50;
let active = false; // one drag at a time: a second finger or pen is ignored while one runs

// useDrag(el, down, { threshold = 3, onStart(sample), onMove(sample), onEnd(sample, { moved, canceled }) })
//  - `down` is the pointerdown that began it; `el` captures the pointer once the threshold is passed.
//  - a sample is { x, y, dx, dy, event }: the pointer in client px and its distance from the press.
//  - `onStart` returns false to give up (nothing else is called); `onEnd` runs once, with moved = false for a click.
//  - Escape, pointercancel or losing the pointer capture ends it as canceled, and the Escape goes no further so a popup around it stays open.
// Returns a stop function that ends the drag without calling `onEnd` (a no-op if another drag is running).
export function useDrag(el, down, { threshold = 3, onStart, onMove, onEnd }) {
	if (active) return () => {};
	active = true;
	const doc = el.ownerDocument;
	let moved = false;
	let done = false;
	let last = { x: down.clientX, y: down.clientY, dx: 0, dy: 0, event: down };

	const move = (event) => {
		if (event.pointerId !== down.pointerId) return;
		last = { x: event.clientX, y: event.clientY, dx: event.clientX - down.clientX, dy: event.clientY - down.clientY, event };
		if (!moved) {
			if (Math.abs(last.dx) < threshold && Math.abs(last.dy) < threshold) return;
			moved = true;
			if (onStart?.(last) === false) return stop();
			try {
				el.setPointerCapture(down.pointerId);
			} catch {
				// A synthetic press has no live pointer to capture; the document listeners still follow it.
			}
		}
		onMove?.(last);
	};
	const finish = (canceled) => {
		if (done) return;
		stop();
		if (moved && !canceled) swallowNextClick(doc);
		onEnd?.(last, { moved, canceled });
	};
	const up = (event) => {
		if (event.pointerId !== down.pointerId) return;
		last = { x: event.clientX, y: event.clientY, dx: event.clientX - down.clientX, dy: event.clientY - down.clientY, event };
		finish(false);
	};
	const cancel = (event) => event.pointerId === down.pointerId && finish(true);
	const lost = (event) => event.pointerId === down.pointerId && moved && finish(true);
	const escape = (event) => {
		if (event.key !== "Escape") return;
		event.preventDefault();
		event.stopImmediatePropagation();
		finish(true);
	};
	function stop() {
		if (done) return;
		done = true;
		active = false;
		el.removeEventListener?.("lostpointercapture", lost);
		doc.removeEventListener("pointermove", move);
		doc.removeEventListener("pointerup", up);
		doc.removeEventListener("pointercancel", cancel);
		doc.removeEventListener("keydown", escape, true);
		if (el.hasPointerCapture?.(down.pointerId)) el.releasePointerCapture(down.pointerId);
	}

	doc.addEventListener("pointermove", move);
	doc.addEventListener("pointerup", up);
	doc.addEventListener("pointercancel", cancel);
	doc.addEventListener("keydown", escape, true);
	el.addEventListener?.("lostpointercapture", lost);
	return stop;
}

// A drag that ends over a button or link would also click it; the click that follows the release is dropped.
function swallowNextClick(doc) {
	const swallow = (event) => event.stopPropagation();
	doc.addEventListener("click", swallow, { capture: true, once: true });
	setTimeout(() => doc.removeEventListener("click", swallow, { capture: true }), SWALLOW_MS);
}
