// The Clock's controls: play or pause, scrub to a time, whether time runs in seconds or in frames
// (and at how many a second), and the current time.

import h from "solid-js/h";
import { STEPS, clock } from "./clock.js";
import { withSteppers } from "./controls.js";

const SPAN = 10; // seconds the scrubber covers, growing as playback passes it

export function Transport() {
	const span = () => Math.max(SPAN, Math.ceil(clock.time()));
	return h(
		"div.transport",
		h("button", { onClick: () => (clock.playing() ? clock.pause() : clock.play()) }, () => (clock.playing() ? "pause" : "play")),
		h("input", {
			type: "range",
			min: 0,
			step: () => (clock.step() === "frames" ? 1 / clock.fps() : 0.01),
			max: span,
			value: () => clock.time(),
			onInput: (event) => clock.seek(Number(event.target.value)),
		}),
		h("span.transport-time", () => (clock.step() === "frames" ? `${Math.round(clock.time() * clock.fps())} f` : `${clock.time().toFixed(2)} s`)),
		h(
			"select",
			{ value: () => clock.step(), onChange: (event) => clock.setStep(event.target.value) },
			STEPS.map((step) => h("option", { value: step, selected: () => clock.step() === step }, step)),
		),
		() =>
			clock.step() === "frames"
				? withSteppers(h("input.transport-fps", { type: "number", min: 1, step: 1, value: () => clock.fps(), onChange: (event) => clock.setFps(Number(event.target.value)), title: "frames a second" })())
				: null,
	);
}
