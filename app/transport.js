// The Clock's controls: play or pause, scrub to a time, and the current time in seconds.

import h from "solid-js/h";
import { clock } from "./clock.js";

const SPAN = 10; // seconds the scrubber covers, growing as playback passes it

export function Transport() {
	const span = () => Math.max(SPAN, Math.ceil(clock.time()));
	return h(
		"div.transport",
		h("button", { onClick: () => (clock.playing() ? clock.pause() : clock.play()) }, () => (clock.playing() ? "pause" : "play")),
		h("input", {
			type: "range",
			min: 0,
			step: 0.01,
			max: span,
			value: () => clock.time(),
			onInput: (event) => clock.seek(Number(event.target.value)),
		}),
		h("span.transport-time", () => `${clock.time().toFixed(2)} s`),
	);
}
