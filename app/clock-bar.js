// Board transport for the same Clock used by Frames and animation components.
import h from "solid-js/h";
import { clock } from "./clock.js";
import { el } from "./ui/el.js";

export function ClockBar() {
	return el("div.clock-bar.card",
		h("button.tool", { type: "button", "on:click": () => clock.playing() ? clock.pause() : clock.play() }, () => clock.playing() ? "Pause" : "Play"),
		h("input", {
			type: "range", min: 0, max: () => Math.max(10, Math.ceil(clock.time())), value: clock.time, step: 1 / 60,
			"aria-label": "Clock time", "on:input": (event) => { clock.pause(); clock.seek(event.target.valueAsNumber); },
		}),
		h("output", () => `${clock.time().toFixed(2)} s`),
		h("button.tool", { type: "button", "on:click": () => clock.step() }, "Step"),
	);
}
