// The Keyframes Display (ported from v1 keyframes-display.js): a ruler to scrub the Clock, a row of diamonds
// per track, an interactive SVG value curve with easing selection and custom CSS linear() curves, and a live playhead.
import h from "solid-js/h";
import { Show, createSignal } from "solid-js";
import { EASINGS, fitRange, linearEasing, tracksFrom, valueAt, wrapTime } from "@lp/sdk/keyframes.js";
import { addKey, addTrack, changeKey, removeKey, removeTrack, renameTrack } from "@lp/sdk/keyframe-tracks.js";

const CUSTOM = "\0custom";
const SAMPLES = 160;
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const replaceAt = (list, index, item) => list.map((old, i) => (i === index ? item : old));
const show = (n) => (Number.isFinite(n) ? String(Number(n.toFixed(2))) : "–");
const tickStep = (duration) => [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 300].find((step) => duration / step <= 4) ?? 600;
const ticks = (duration) => {
	const step = tickStep(duration);
	const marks = [];
	for (let t = 0; t <= duration + 1e-9; t += step) marks.push(Number(t.toFixed(6)));
	return marks;
};

export function keyframeDisplay({ data, result, wired, outgoing = () => [], clock, drag, preview, commit, cancel, edit }) {
	const [track, setTrack] = createSignal(0);
	const [selected, setSelected] = createSignal(null);
	const [frozen, setFrozen] = createSignal(null);

	const locked = () => wired().includes("tracks");
	const tracks = () => tracksFrom(locked() ? result()?.inputs?.tracks : data().tracks);
	const duration = () => (data().duration > 0 ? data().duration : 1);
	const options = () => ({ duration: duration(), after: data().after });
	const index = () => Math.min(track(), Math.max(0, tracks().length - 1));
	const current = () => tracks()[index()];
	const keysOf = (item) => (Array.isArray(item?.keys) ? item.keys : []);
	const range = () => frozen() ?? fitRange(keysOf(current()));
	const percent = (t) => (t / duration()) * 100;

	const now = () => {
		const read = result();
		return read?.wired?.includes("time") && Number.isFinite(read.inputs?.time) ? read.inputs.time : clock.time();
	};
	const playhead = () => clamp(wrapTime(now(), options()), 0, duration());
	const quantize = (t) => {
		if (clock.stepMode?.() === "frames") {
			const fps = clock.fps?.() ?? 24;
			return clamp(Math.max(0, Math.round(t * fps)) / fps, 0, duration());
		}
		return clamp(Math.round(t * 1000) / 1000, 0, duration());
	};

	const setTracks = (next, live, extra = [], name = "edit keyframes") => {
		if (locked()) return;
		if (live) preview({ tracks: next });
		else if (extra.length) edit({ tracks: next }, name, extra);
		else commit({ tracks: next });
	};
	const setKeys = (ti, keys, live) => setTracks(replaceAt(tracks(), ti, { ...tracks()[ti], keys }), live);

	let lanes;
	let curve;
	let root;
	const timeAt = (event) => {
		const box = lanes.getBoundingClientRect();
		return clamp((event.clientX - box.left) / Math.max(1, box.width), 0, 1) * duration();
	};

	const press = (event) => {
		event.stopPropagation();
		if (!event.target.closest("input, select, button")) root?.focus();
	};

	const seek = (event) => {
		clock.pause();
		clock.seek(timeAt(event));
	};
	const onRulerDown = (event) => {
		if (event.button !== 0) return;
		press(event);
		event.preventDefault();
		seek(event);
		const onMove = (e) => seek(e);
		const stop = () => (globalThis.removeEventListener("pointermove", onMove), globalThis.removeEventListener("pointerup", stop), globalThis.removeEventListener("pointercancel", stop));
		globalThis.addEventListener("pointermove", onMove);
		globalThis.addEventListener("pointerup", stop);
		globalThis.addEventListener("pointercancel", stop);
	};

	const dragKey = (event, ti, ki, withValue) => {
		if (event.button !== 0) return;
		press(event);
		event.preventDefault();
		setTrack(ti);
		setSelected(ki);
		if (locked()) return;
		const start = tracks();
		const keys = keysOf(start[ti]);
		const origin = keys[ki];
		const width = Math.max(1, lanes.getBoundingClientRect().width);
		const { lo, hi } = fitRange(keys);
		setFrozen({ lo, hi });
		const height = Math.max(1, curve.getBoundingClientRect().height);
		let latest = null;
		drag(event, {
			threshold: 2,
			onMove({ dx, dy }) {
				const change = { t: quantize(origin.t + (dx / width) * duration()) };
				if (withValue) change.value = Number((origin.value - (dy / height) * (hi - lo)).toPrecision(6));
				latest = changeKey(keys, ki, change);
				setSelected(latest.index);
				setKeys(ti, latest.keys, true);
			},
			onEnd(_sample, { moved, canceled }) {
				if (!canceled && moved && latest) setKeys(ti, latest.keys, false);
				else if (canceled) cancel?.();
				setFrozen(null);
			},
		});
	};

	const addKeyAt = (ti, t) => {
		if (locked()) return;
		const item = tracks()[ti];
		if (!item) return;
		const added = addKey(keysOf(item), quantize(t), options());
		setTrack(ti);
		setSelected(added.index);
		setKeys(ti, added.keys, false);
	};

	const deleteKey = () => {
		if (locked()) return;
		const item = current();
		if (!item || selected() === null || !keysOf(item)[selected()]) return;
		const ti = index();
		const keys = removeKey(keysOf(item), selected());
		setSelected(null);
		setKeys(ti, keys, false);
	};

	const selectedKey = () => (selected() === null ? undefined : keysOf(current())[selected()]);
	const fieldValue = (key, field) => String(Number(key[field].toFixed(field === "t" ? 3 : 4)));
	const setKeyField = (event, field) => {
		const key = selectedKey();
		const typed = parseFloat(event.target.value);
		if (locked() || !key || !Number.isFinite(typed)) return void (event.target.value = key ? fieldValue(key, field) : "");
		const moved = changeKey(keysOf(current()), selected(), { [field]: field === "t" ? quantize(typed) : typed });
		setSelected(moved.index);
		setKeys(index(), moved.keys, false);
		event.target.value = fieldValue(moved.keys[moved.index], field);
	};
	const keyField = (field, label, title) =>
		h(
			"label.keyframes-field",
			{ title },
			label,
			h("input", {
				type: "number",
				step: "any",
				disabled: () => locked() || !selectedKey(),
				value: () => (selectedKey() ? fieldValue(selectedKey(), field) : ""),
				"on:change": (event) => setKeyField(event, field),
				"on:keydown": (event) => event.key === "Enter" && event.target.blur(),
			}),
		);

	const customEase = () => {
		const ease = keysOf(current())[selected()]?.ease;
		return typeof ease === "string" && !Object.hasOwn(EASINGS, ease) && linearEasing(ease) ? ease : null;
	};
	const setEase = (ease) => {
		if (locked()) return;
		const item = current();
		if (!item || selected() === null || !keysOf(item)[selected()]) return;
		setKeys(index(), changeKey(keysOf(item), selected(), { ease }).keys, false);
	};

	const newTrack = () => {
		if (locked()) return;
		const next = addTrack(tracks(), quantize(playhead()));
		setTrack(next.length - 1);
		setSelected(0);
		setTracks(next, false);
	};

	const rename = (event, ti) => {
		if (locked()) return;
		const renamed = renameTrack(tracks(), ti, event.target.value.trim(), outgoing());
		if (!renamed) return void (event.target.value = tracks()[ti].name);
		setTracks(renamed.tracks, false, renamed.operations, "rename keyframe track");
	};

	const remove = (ti) => {
		if (locked()) return;
		const removed = removeTrack(tracks(), ti, outgoing());
		setSelected(null);
		setTracks(removed.tracks, false, removed.operations, "remove keyframe track");
	};

	const diamond = (ti, ki, key, style, withValue) =>
		h("div.keyframes-key", {
			classList: () => ({ selected: index() === ti && selected() === ki }),
			title: () => `${show(key.t)} s · ${show(key.value)} · ${key.ease ?? "linear"}`,
			style,
			"on:pointerdown": (event) => dragKey(event, ti, ki, withValue),
			"on:dblclick": (event) => event.stopPropagation(),
		});

	const nameCell = (item, ti) =>
		h(
			"div.keyframes-name",
			{ classList: () => ({ selected: index() === ti }), "on:pointerdown": () => (setTrack(ti), setSelected(null)) },
			h("input", { type: "text", value: item.name, readOnly: locked, title: "Track name: the output it feeds", "on:change": (event) => rename(event, ti) }),
			h("span.keyframes-value", () => show(result()?.outputs?.[item.name])),
			() => (locked() ? null : h("button", { type: "button", title: "Remove track", "on:click": () => remove(ti) }, "×")),
		);

	const laneCell = (item, ti) =>
		h(
			"div.keyframes-lane",
			{
				classList: () => ({ selected: index() === ti }),
				"on:pointerdown": (event) => (press(event), setTrack(ti), setSelected(null)),
				"on:dblclick": (event) => addKeyAt(ti, timeAt(event)),
			},
			() => keysOf(item).map((key, ki) => diamond(ti, ki, key, `left:${percent(key.t)}%`, false)),
		);

	const path = () => {
		const keys = keysOf(current());
		if (keys.length === 0) return "";
		const { lo, hi } = range();
		const times = new Set(Array.from({ length: SAMPLES + 1 }, (_, i) => (duration() * i) / SAMPLES));
		for (const { t } of keys) if (t >= 0 && t <= duration()) times.add(t), t > 1e-6 && times.add(t - 1e-6);
		return [...times]
			.sort((a, b) => a - b)
			.map((t, i) => `${i ? "L" : "M"} ${(t / duration()) * 1000} ${((hi - valueAt(keys, t, options())) / (hi - lo)) * 100}`)
			.join(" ");
	};
	const down = (value) => ((range().hi - value) / (range().hi - range().lo)) * 100;

	return (root = h(
		"div.keyframes",
		{
			tabIndex: 0,
			"on:pointerdown": press,
			"on:keydown": (event) => {
				if (event.target.closest("input, select, textarea") || (event.key !== "Backspace" && event.key !== "Delete")) return;
				event.preventDefault();
				event.stopPropagation();
				deleteKey();
			},
		},
		h(
			"div.keyframes-bar",
			h("button.tool", { type: "button", "on:click": () => addKeyAt(index(), playhead()), disabled: () => locked() || !current(), title: "Add a keyframe at the playhead" }, "Key"),
			h(
				"select",
				{
					disabled: () => locked() || selected() === null,
					value: () => keysOf(current())[selected()]?.ease ?? "linear",
					title: "How the selected keyframe travels to the next",
					"on:change": (event) => {
						if (event.target.value !== CUSTOM) return setEase(event.target.value);
						const text = prompt("A CSS linear() easing, e.g. linear(0, 0.25 40%, 1)", customEase() ?? "linear(0, 1)");
						if (text && linearEasing(text)) setEase(text.trim());
						else event.target.value = keysOf(current())[selected()]?.ease ?? "linear";
					},
				},
				Object.keys(EASINGS).map((ease) => h("option", { value: ease, selected: () => (keysOf(current())[selected()]?.ease ?? "linear") === ease }, ease)),
				h(Show, { when: customEase }, () => h("option", { value: customEase(), selected: true, title: customEase() }, "linear(…)")),
				h("option", { value: CUSTOM }, "custom linear(…)…"),
			),
			keyField("t", "t", "The selected keyframe's time, in seconds"),
			keyField("value", "value", "The selected keyframe's value"),
			h("button.tool", { type: "button", "on:click": deleteKey, disabled: () => locked() || selected() === null, title: "Delete the selected keyframe" }, "Delete"),
			h("button.tool", { type: "button", "on:click": newTrack, disabled: locked, title: "Add a track" }, "+ Track"),
			() => (locked() ? h("span.keyframes-wired", { title: "The tracks come from the node wired into `tracks`; edit them there" }, "wired") : null),
		),
		h(
			"div.keyframes-body",
			h(
				"div.keyframes-names",
				h("div.keyframes-corner", () => `${show(playhead())} s`),
				() => tracks().map(nameCell),
				h("div.keyframes-curve-name", h("span", () => (current() ? show(range().hi) : "")), h("span", () => (current() ? show(range().lo) : ""))),
			),
			(lanes = h(
				"div.keyframes-lanes",
				h(
					"div.keyframes-ruler",
					{ "on:pointerdown": onRulerDown },
					() => ticks(duration()).map((t) => h("span.keyframes-tick", { style: `left:${percent(t)}%`, classList: { "keyframes-tick-end": percent(t) > 90 } }, show(t))),
				),
				() => tracks().map(laneCell),
				(curve = h(
					"div.keyframes-curve",
					{
						"on:pointerdown": (event) => press(event),
						"on:dblclick": (event) => current() && addKeyAt(index(), timeAt(event)),
					},
					h("svg", { viewBox: "0 0 1000 100", preserveAspectRatio: "none" }, h("path", { d: path })),
					() => {
						const { lo, hi } = range();
						return lo < 0 && hi > 0 ? h("div.keyframes-zero", { style: `top:${down(0)}%` }) : null;
					},
					() => keysOf(current()).map((key, ki) => diamond(index(), ki, key, `left:${percent(key.t)}%;top:${down(key.value)}%`, true)),
				)()),
				h("div.keyframes-playhead", { style: () => `left:${percent(playhead())}%` }),
			)()),
		),
	)());
}
