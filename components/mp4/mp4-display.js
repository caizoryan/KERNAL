// The MP4 Display: a record / pause button, a small preview of the frames kept, and Render.
// While recording, each new set of marks is drawn on the coming Clock frame and kept as an
// ImageBitmap (in this Display's memory, never the Document). Paused, the preview scrubs through
// the kept frames. Render encodes them with WebCodecs at the Clock's fps and muxes an MP4.
// With `time` wired, each frame is kept with the time it was recorded at, in time order, and sits
// at that time in the video (see timing.js).

import h from "solid-js/h";
import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
// The app's own Clock, by absolute path: a reloaded component's relative import would get a fresh
// copy of the module, whose fps is not the one the transport sets.
import { clock } from "/app/clock.js";
import { renderMarks } from "../../app/renderers/canvas.js";
import { frameTiming, placeFrame, videoLength } from "./timing.js";

const NO_MARKS = [];
const PREVIEW = 160; // the preview's longer side, in CSS pixels

// H.264 wants even sides.
const even = (n) => Math.max(2, Math.ceil(Math.round(n) / 2) * 2);

// High, then Main, then Baseline, each at a level large enough for most frame sizes.
const CODECS = ["avc1.640033", "avc1.640028", "avc1.4d0033", "avc1.4d0028", "avc1.42003e", "avc1.42001f"];

export function Mp4Display({ data, result }) {
	const marks = createMemo(() => result()?.outputs?.marks ?? NO_MARKS);
	const size = createMemo(
		() => {
			const inputs = result()?.inputs;
			return { width: even(inputs?.width ?? data().width), height: even(inputs?.height ?? data().height) };
		},
		undefined,
		{ equals: (a, b) => a.width === b.width && a.height === b.height },
	);

	const [recording, setRecording] = createSignal(false);
	const [count, setCount] = createSignal(0);
	const [shown, setShown] = createSignal(0);
	const [status, setStatus] = createSignal("");
	// Recording with a wired `time`: frames are then placed by it.
	const timed = () => !!result()?.wired?.includes("time");
	let frames = []; // { time, bitmap }: in recorded order, or in time order when timed (time is null otherwise)
	const pending = new Set(); // bitmaps still being made
	let rendering = false;

	const stage = document.createElement("canvas");
	const preview = document.createElement("canvas");
	preview.className = "mp4-preview";

	const showFrame = (i) => {
		const frame = frames[i]?.bitmap;
		if (!frame) {
			preview.width = preview.height = 0;
			return;
		}
		const fit = PREVIEW / Math.max(frame.width, frame.height);
		preview.width = Math.round(frame.width * fit * devicePixelRatio);
		preview.height = Math.round(frame.height * fit * devicePixelRatio);
		preview.style.width = `${preview.width / devicePixelRatio}px`;
		preview.style.height = `${preview.height / devicePixelRatio}px`;
		preview.getContext("2d").drawImage(frame, 0, 0, preview.width, preview.height);
	};

	// Draws the marks as they are now and keeps them as a frame: the next one, or, when timed, the one
	// at the wired time (replacing a frame already at that time). The slot is taken at once, so frames
	// keep their order however long making each bitmap takes.
	const capture = () => {
		if (!recording()) return;
		const time = timed() ? result()?.inputs?.time : null;
		if (time !== null && !Number.isFinite(time)) return;
		const { width, height } = size();
		renderMarks(stage, marks(), { width, height, scale: 1, background: "white" });
		let slot;
		if (time === null) frames.push((slot = { time, bitmap: null }));
		else {
			const { index, replace } = placeFrame(frames.map((frame) => frame.time), time);
			if (replace) slot = frames[index];
			else frames.splice(index, 0, (slot = { time, bitmap: null }));
		}
		setCount(frames.length);
		const making = createImageBitmap(stage).then((bitmap) => {
			if (!frames.includes(slot)) return bitmap.close(); // cleared meanwhile
			slot.bitmap?.close();
			slot.bitmap = bitmap;
			const i = frames.indexOf(slot);
			if (recording()) setShown(i), showFrame(i);
		});
		pending.add(making);
		making.finally(() => pending.delete(making));
	};

	// Every set of marks that arrives while recording is a frame; recording starts with the marks
	// already there.
	createEffect(on([marks, recording], () => recording() && clock.next(capture)));

	createEffect(on(shown, (i) => !recording() && showFrame(i)));

	const clear = () => {
		frames.forEach((frame) => frame.bitmap?.close());
		frames = [];
		setCount(0);
		setShown(0);
		showFrame(-1);
		setStatus("");
	};
	onCleanup(() => frames.forEach((frame) => frame.bitmap?.close()));

	const toggle = () => {
		if (rendering) return;
		if (recording()) {
			setRecording(false);
			setShown(Math.max(0, count() - 1));
		} else {
			// Kept frames all share one size and one way of timing; a new size, or wiring or unwiring
			// `time`, starts a new recording.
			const first = frames.find((frame) => frame.bitmap)?.bitmap;
			if (first && (first.width !== size().width || first.height !== size().height)) clear();
			else if (frames.length && (frames[0].time === null) === timed()) clear();
			setStatus("");
			setRecording(true);
		}
	};

	const render = async () => {
		if (rendering || !count()) return;
		if (typeof VideoEncoder === "undefined") return setStatus("this browser has no WebCodecs");
		setRecording(false);
		rendering = true;
		try {
			await Promise.all(pending); // the last captures' bitmaps
			const kept = frames.filter((frame) => frame.bitmap);
			const { width, height } = kept[0].bitmap;
			const fps = clock.fps();
			const { Muxer, ArrayBufferTarget } = await import("/vendor/mp4-muxer/mp4-muxer.js");
			const config = await encoderConfig(width, height, fps);
			if (!config) throw new Error(`no H.264 encoder for ${width} × ${height}`);

			const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width, height, frameRate: fps }, fastStart: "in-memory" });
			let failure = null;
			const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (error) => (failure = error) });
			encoder.configure(config);
			const timing = frameTiming(kept.map((frame) => frame.time), fps);
			for (let i = 0; i < kept.length; i++) {
				if (failure) throw failure;
				const frame = new VideoFrame(kept[i].bitmap, timing[i]);
				encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
				frame.close();
				if (encoder.encodeQueueSize > 8) await new Promise((done) => encoder.addEventListener("dequeue", done, { once: true }));
				setStatus(`encoding ${i + 1} / ${kept.length}`);
			}
			await encoder.flush();
			encoder.close();
			if (failure) throw failure;
			muxer.finalize();
			download(new Blob([muxer.target.buffer], { type: "video/mp4" }), "video.mp4");
			setStatus(`${kept.length} frames, ${videoLength(kept.map((frame) => frame.time), fps).toFixed(2)} s`);
		} catch (error) {
			setStatus(error.message ?? String(error));
		} finally {
			rendering = false;
		}
	};

	// Read again whenever a frame is kept (`count`), since `frames` itself is not reactive.
	const seconds = () => (count(), videoLength(frames.map((frame) => frame.time), clock.fps()).toFixed(2));

	return h(
		"div.mp4",
		h(
			"div.mp4-buttons",
			h("button", { onClick: toggle, class: () => (recording() ? "mp4-recording" : "") }, () => (recording() ? "Pause" : "Record")),
			h("button", { onClick: render, disabled: () => !count() || recording() }, "Render"),
			h("button", { onClick: clear, disabled: () => !count() || recording() }, "Clear"),
		),
		preview,
		h(
			"div.mp4-scrub",
			() =>
				!recording() && count() > 1
					? h("input", { type: "range", min: 0, max: count() - 1, step: 1, value: shown, onInput: (event) => setShown(Number(event.target.value)) })
					: null,
		),
		h("div.mp4-status", () => `${count()} frames · ${seconds()} s ${timed() ? "timed by the time input" : `at ${clock.fps()} fps`} · ${size().width} × ${size().height}`),
		h("div.mp4-status", status),
	);
}

async function encoderConfig(width, height, framerate) {
	for (const codec of CODECS) {
		const config = { codec, width, height, framerate, bitrate: Math.round(width * height * framerate * 0.2), avc: { format: "avc" } };
		const { supported } = await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }));
		if (supported) return config;
	}
	return null;
}

function download(blob, filename) {
	const url = URL.createObjectURL(blob);
	const link = Object.assign(document.createElement("a"), { href: url, download: filename });
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
