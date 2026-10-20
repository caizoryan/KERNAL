// The keyframes Display: a timeline on the node body. A ruler (click or drag to seek the Clock), a
// row of diamonds per track, the selected track's value curve under them, and a playhead at the
// time the node is reading. Every edit goes through `editFields`: live while a key is dragged, one
// Transaction on release. Pointer and ⌫ events stop here, so they never pan the Board or delete the node.
// While `tracks` is wired the timeline shows the tracks that arrive and edits nothing: keys can be
// selected and the ruler still seeks, but nothing is added, moved, renamed or deleted.

import h from "solid-js/h";
import { Show, createSignal } from "solid-js";
// The app's own Clock, by absolute path: a reloaded component's relative import would get a fresh
// copy of the module, whose time is not the one the transport moves.
import { clock } from "/app/clock.js";
import { snap } from "../../core/clock-step.js";
import { EASINGS, fitRange, linearEasing, tracksFrom, valueAt, wrapTime } from "./curve.js";
import { addKey, addTrack, changeKey, removeKey, removeTrack, renameTrack } from "./tracks.js";

const CUSTOM = "\0custom"; // the ease menu's "custom linear(…)…" entry

const SAMPLES = 160;
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const replaceAt = (list, index, item) => list.map((old, i) => (i === index ? item : old));
const show = (n) => (Number.isFinite(n) ? String(Number(n.toFixed(2))) : "–");
// A time label on the ruler every `step` seconds, at most four steps to a timeline, so labels keep
// clear of each other on a narrow node.
const tickStep = (duration) => [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 300].find((step) => duration / step <= 4) ?? 600;
const ticks = (duration) => {
	const step = tickStep(duration);
	const marks = [];
	for (let t = 0; t <= duration + 1e-9; t += step) marks.push(Number(t.toFixed(6)));
	return marks;
};

export function KeyframesDisplay({ data, result, editFields, outgoing }) {
	const [track, setTrack] = createSignal(0); // the selected track, by place in the list
	const [selected, setSelected] = createSignal(null); // the selected key, by place in its track
	const [frozen, setFrozen] = createSignal(null); // the curve's range while a key is dragged

	const locked = () => !!result()?.wired?.includes("tracks");
	const tracks = () => tracksFrom(locked() ? result()?.inputs?.tracks : data().tracks);
	const duration = () => (data().duration > 0 ? data().duration : 1);
	const options = () => ({ duration: duration(), after: data().after });
	const index = () => Math.min(track(), tracks().length - 1);
	const current = () => tracks()[index()];
	const keysOf = (item) => (Array.isArray(item?.keys) ? item.keys : []);
	const range = () => frozen() ?? fitRange(keysOf(current()));
	const percent = (t) => (t / duration()) * 100;

	// The time the node is reading: the Clock's, or the one wired into `time`.
	const now = () => {
		const read = result();
		return read?.wired?.includes("time") && Number.isFinite(read.inputs?.time) ? read.inputs.time : clock.time();
	};
	const playhead = () => clamp(wrapTime(now(), options()), 0, duration());

	// Times are whole frames while the Clock steps in frames, else milliseconds.
	const quantize = (t) => clamp(clock.step() === "frames" ? snap(t, clock.fps()) : Math.round(t * 1000) / 1000, 0, duration());

	const setTracks = (next, live, extra) => !locked() && editFields({ tracks: next }, live, extra);
	const setKeys = (ti, keys, live) => setTracks(replaceAt(tracks(), ti, { ...tracks()[ti], keys }), live);

	let lanes; // the column holding the ruler, rows and curve: its width is the timeline
	let curve;
	const timeAt = (event) => {
		const box = lanes.getBoundingClientRect();
		return clamp((event.clientX - box.left) / box.width, 0, 1) * duration();
	};

	// A press that moves goes on until release, however the pointer leaves the Display.
	const follow = (event, { move, end }) => {
		const start = { x: event.clientX, y: event.clientY };
		let moved = false;
		const onMove = (e) => {
			moved ||= Math.hypot(e.clientX - start.x, e.clientY - start.y) > 2;
			if (moved) move(e.clientX - start.x, e.clientY - start.y, e);
		};
		const onUp = (e) => {
			removeEventListener("pointermove", onMove);
			removeEventListener("pointerup", onUp);
			removeEventListener("pointercancel", onUp);
			end(moved, e);
		};
		addEventListener("pointermove", onMove);
		addEventListener("pointerup", onUp);
		addEventListener("pointercancel", onUp);
	};

	const press = (event) => {
		event.stopPropagation();
		if (!event.target.closest("input, select, button")) root.focus();
	};

	const seek = (event) => clock.seek(timeAt(event));
	const onRulerDown = (event) => {
		if (event.button !== 0) return;
		press(event);
		event.preventDefault();
		seek(event);
		addEventListener("pointermove", seek);
		const stop = () => (removeEventListener("pointermove", seek), removeEventListener("pointerup", stop), removeEventListener("pointercancel", stop));
		addEventListener("pointerup", stop);
		addEventListener("pointercancel", stop);
	};

	// A key dragged sideways changes its time; on the curve, up and down changes its value too.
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
		const width = lanes.getBoundingClientRect().width;
		const { lo, hi } = fitRange(keys);
		setFrozen({ lo, hi });
		const height = curve.getBoundingClientRect().height;
		let latest = null;
		follow(event, {
			move(dx, dy) {
				const change = { t: quantize(origin.t + (dx / width) * duration()) };
				if (withValue) change.value = Number((origin.value - (dy / height) * (hi - lo)).toPrecision(6));
				latest = changeKey(keys, ki, change);
				setSelected(latest.index);
				setKeys(ti, latest.keys, true);
			},
			end(moved) {
				if (moved && latest) setKeys(ti, latest.keys, false);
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

	// A typed time or value for the selected key, as one Transaction. A time is held to the timeline
	// (and whole frames in "frames" step); something that isn't a number puts the field back.
	const setKeyField = (event, field) => {
		const key = selectedKey();
		const typed = parseFloat(event.target.value);
		if (locked() || !key || !Number.isFinite(typed)) return void (event.target.value = key ? fieldValue(key, field) : "");
		const moved = changeKey(keysOf(current()), selected(), { [field]: field === "t" ? quantize(typed) : typed });
		setSelected(moved.index);
		setKeys(index(), moved.keys, false);
		event.target.value = fieldValue(moved.keys[moved.index], field);
	};
	const fieldValue = (key, field) => String(Number(key[field].toFixed(field === "t" ? 3 : 4)));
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
				onChange: (event) => setKeyField(event, field),
				onKeyDown: (event) => event.key === "Enter" && event.target.blur(),
			}),
		);

	// The selected key's ease when it is a pasted CSS linear(…) rather than a named one.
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
		setTracks(renamed.tracks, false, renamed.operations);
	};

	const remove = (ti) => {
		if (locked()) return;
		const removed = removeTrack(tracks(), ti, outgoing());
		setSelected(null);
		setTracks(removed.tracks, false, removed.operations);
	};

	const diamond = (ti, ki, key, style, withValue) =>
		h("div.keyframes-key", {
			classList: () => ({ selected: index() === ti && selected() === ki }),
			title: () => `${show(key.t)} s · ${show(key.value)} · ${key.ease ?? "linear"}`,
			style,
			onPointerDown: (event) => dragKey(event, ti, ki, withValue),
			onDblClick: (event) => event.stopPropagation(),
		});

	const nameCell = (item, ti) => {
		const isSelected = () => index() === ti;
		return h(
			"div.keyframes-name",
			{ classList: () => ({ selected: isSelected() }), onPointerDown: () => (setTrack(ti), setSelected(null)) },
			h("input", { type: "text", value: item.name, readOnly: locked, title: "Track name: the output it feeds", onChange: (event) => rename(event, ti) }),
			h("span.keyframes-value", () => show(result()?.outputs?.[item.name])),
			() => (locked() ? null : h("button", { title: "Remove track", onClick: () => remove(ti) }, "×")),
		);
	};

	const laneCell = (item, ti) => {
		const isSelected = () => index() === ti;
		return h(
			"div.keyframes-lane",
			{
				classList: () => ({ selected: isSelected() }),
				onPointerDown: (event) => (press(event), setTrack(ti), setSelected(null)),
				onDblClick: (event) => addKeyAt(ti, timeAt(event)),
			},
			() => keysOf(item).map((key, ki) => diamond(ti, ki, key, `left:${percent(key.t)}%`, false)),
		);
	};

	const path = () => {
		const keys = keysOf(current());
		if (keys.length === 0) return "";
		const { lo, hi } = range();
		const times = new Set(Array.from({ length: SAMPLES + 1 }, (_, i) => (duration() * i) / SAMPLES));
		for (const { t } of keys) if (t >= 0 && t <= duration()) times.add(t), t > 1e-6 && times.add(t - 1e-6); // a step is vertical
		return [...times]
			.sort((a, b) => a - b)
			.map((t, i) => `${i ? "L" : "M"} ${(t / duration()) * 1000} ${((hi - valueAt(keys, t, options())) / (hi - lo)) * 100}`)
			.join(" ");
	};
	const down = (value) => ((range().hi - value) / (range().hi - range().lo)) * 100;

	const root = h(
		"div.keyframes",
		{
			tabIndex: 0,
			onPointerDown: press,
			// ⌫ and Delete are for the selected key; with the timeline focused they never reach the Board's delete.
			onKeyDown: (event) => {
				if (event.target.closest("input, select, textarea") || (event.key !== "Backspace" && event.key !== "Delete")) return;
				event.preventDefault();
				event.stopPropagation();
				deleteKey();
			},
		},
		h(
			"div.keyframes-bar",
			h("button", { onClick: () => addKeyAt(index(), playhead()), disabled: () => locked() || !current(), title: "Add a keyframe at the playhead" }, "Key"),
			h(
				"select",
				{
					disabled: () => locked() || selected() === null,
					title: "How the selected keyframe travels to the next",
					onChange: (event) => {
						// "custom" asks for a CSS linear(…) easing, pasted as it is.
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
			h("button", { onClick: deleteKey, disabled: () => locked() || selected() === null, title: "Delete the selected keyframe" }, "Delete"),
			h("button", { onClick: newTrack, disabled: locked, title: "Add a track" }, "+ Track"),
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
					{ onPointerDown: onRulerDown },
					// A label at the end hangs to the left of its line, so it never runs past the timeline.
					() => ticks(duration()).map((t) => h("span.keyframes-tick", { style: `left:${percent(t)}%`, classList: { "keyframes-tick-end": percent(t) > 90 } }, show(t))),
				),
				() => tracks().map(laneCell),
				(curve = h(
					"div.keyframes-curve",
					{
						onPointerDown: (event) => press(event),
						onDblClick: (event) => current() && addKeyAt(index(), timeAt(event)),
					},
					h("svg", { viewBox: "0 0 1000 100", preserveAspectRatio: "none" }, h("path", { d: path })),
					() => {
						const { lo, hi } = range();
						return lo < 0 && hi > 0 ? h("div.keyframes-zero", { style: `top:${down(0)}%` }) : null;
					},
					() =>
						keysOf(current()).map((key, ki) => diamond(index(), ki, key, `left:${percent(key.t)}%;top:${down(key.value)}%`, true)),
				)()),
				h("div.keyframes-playhead", { style: () => `left:${percent(playhead())}%` }),
			)()),
		),
	)();
	return root;
}
