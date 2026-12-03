// Board transport for the same Clock used by Frames and animation components, with seconds/frames step toggle and FPS.
import h from "solid-js/h";
import { Show } from "solid-js";
import { clock } from "./clock.js";
import { el } from "./ui/el.js";

export function ClockBar() {
	const frames = () => clock.stepMode() === "frames";
	return el(
		"div.clock-bar.card",
		h("button.tool", { type: "button", "on:click": () => (clock.playing() ? clock.pause() : clock.play()) }, () => (clock.playing() ? "Pause" : "Play")),
		h("input", {
			type: "range",
			min: 0,
			max: () => Math.max(10, Math.ceil(clock.time())),
			value: clock.time,
			step: () => (frames() ? 1 / clock.fps() : 1 / 60),
			"aria-label": "Clock time",
			"on:input": (event) => {
				clock.pause();
				clock.seek(event.target.valueAsNumber);
			},
		}),
		h("output", () => (frames() ? `F ${Math.round(clock.time() * clock.fps())}` : `${clock.time().toFixed(2)} s`)),
		h("button.tool", { type: "button", title: "Step one frame", "on:click": () => clock.step() }, "Step"),
		h(
			"button.tool",
			{
				type: "button",
				title: "Toggle seconds / frames stepping",
				"aria-pressed": frames,
				"on:click": () => clock.setStepMode(frames() ? "seconds" : "frames"),
			},
			() => (frames() ? "frames" : "sec"),
		),
		h(Show, { when: frames }, () =>
			h("input.clock-fps", {
				type: "number",
				min: 1,
				max: 120,
				value: clock.fps,
				title: "Frames per second",
				"aria-label": "FPS",
				"on:change": (event) => clock.setFps(event.currentTarget.value),
			}),
		),
	);
}
