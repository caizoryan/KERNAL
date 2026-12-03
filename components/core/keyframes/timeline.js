// The Keyframes Display edits a track's times and values on a scrubbed shared Clock.

import { tracksFrom } from "@lp/sdk/keyframes.js";
import { addKey, addTrack, changeKey, removeKey } from "@lp/sdk/keyframe-tracks.js";

export function keyframeDisplay({ inputs, data, edit, wired, clock, track }) {
	const root = document.createElement("div");
	root.className = "keyframe-display";
	const slider = document.createElement("input");
	Object.assign(slider, { type: "range", min: 0, step: 0.01, ariaLabel: "Keyframe time" });
	slider.addEventListener("input", () => { clock.pause(); clock.seek(Number(slider.value)); });
	const strip = document.createElement("ui-timeline");
	const controls = document.createElement("div");
	const button = (label, action) => {
		const node = document.createElement("button");
		node.type = "button";
		node.textContent = label;
		node.addEventListener("click", action);
		return node;
	};
	const value = () => tracksFrom(inputs().tracks ?? data().tracks);
	const replace = (index, keys) => edit({ tracks: value().map((track, i) => i === index ? { ...track, keys } : track) }, "edit keyframes");
	const add = button("Add track", () => edit({ tracks: addTrack(value(), Number(slider.value)) }, "add animation track"));
	const play = button("Play", () => clock.playing() ? clock.pause() : clock.play());
	controls.append(play, add);
	root.append(controls, slider, strip);
	track(() => {
		slider.max = data().duration;
		if (document.activeElement !== slider) slider.value = clock.time();
		play.textContent = clock.playing() ? "Pause" : "Play";
	});
	track(() => {
		const tracks = value();
		const readOnly = wired().includes("tracks");
		add.disabled = readOnly;
		strip.replaceChildren(...tracks.map(({ name, keys = [] }, index) => {
			const row = document.createElement("ui-timeline-item");
			const title = document.createElement("ui-timeline-title");
			title.textContent = name;
			row.append(title);
			if (!readOnly) row.append(button("Add key", () => replace(index, addKey(keys, Number(slider.value), data()).keys)));
			keys.forEach((key, i) => {
				const cell = document.createElement("label");
				const time = document.createElement("input");
				const value = document.createElement("input");
				Object.assign(time, { type: "number", min: 0, max: data().duration, step: 0.01, value: key.t, ariaLabel: `${name} key ${i + 1} time`, disabled: readOnly });
				Object.assign(value, { type: "number", step: "any", value: key.value, ariaLabel: `${name} key ${i + 1} value`, disabled: readOnly });
				time.addEventListener("change", () => Number.isFinite(time.valueAsNumber) && replace(index, changeKey(keys, i, { t: time.valueAsNumber }).keys));
				value.addEventListener("change", () => Number.isFinite(value.valueAsNumber) && replace(index, changeKey(keys, i, { value: value.valueAsNumber }).keys));
				cell.append(button("Go to key", () => { clock.pause(); clock.seek(key.t); }), time, value);
				if (!readOnly) cell.append(button("Delete key", () => replace(index, removeKey(keys, i))));
				row.append(cell);
			});
			return row;
		}));
	});
	return root;
}
