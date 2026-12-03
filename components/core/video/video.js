// Core video.
import { bitmapMark } from "@lp/sdk/media.js";

// Video: plays the video file at `src` (an MP4, or anything the browser plays) as an image mark,
// showing the frame at `time` seconds. Nothing plays on its own: the time drives it, so wire in the
// Time node's seconds to play along with the Clock, or any number to scrub. At the `end`, "loop"
// wraps a later time around to the start; "hold" keeps the last frame. A time before 0 shows the first.
// The mark's top-left is at (x, y), width points wide; its height follows the video's aspect ratio.
//
// The video element and the canvas its frame is copied onto are node resources (ADR 0009). Seeking
// is asynchronous: the node shows the last frame it drew until the seek lands, then asks to be
// evaluated again. Off the browser the node outputs no marks.

export const icon = "./video.svg";

export const schema = {
	src: { kind: "string", default: "" },
	time: { kind: "number", default: 0, min: 0 },
	end: { kind: "choice", options: ["loop", "hold"], default: "loop" },
	x: { kind: "number", default: 50, group: "transform" },
	y: { kind: "number", default: 50, group: "transform" },
	width: { kind: "number", default: 300, min: 0, group: "transform" },
};

export const inputs = {
	src: { kind: "string" },
	time: { kind: "number" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	duration: { kind: "number" },
};

const browser = typeof document !== "undefined";

const render = (inputs, data, { resource, invalidate }) => {
	if (!browser || !inputs.src) return { marks: [], duration: 0 };
	const player = resource("player", () => createPlayer(), (created) => created.dispose());
	player.redraw = invalidate;
	player.load(inputs.src);
	const duration = player.duration();
	player.seek(target(inputs.time, duration, data.end === "loop"));
	const { x, y, width } = inputs;
	return { marks: player.drawn ? [bitmapMark(player.canvas, { x, y, width })] : [], duration };
};

// Where in the video a time lands: wrapped when looping, else held at the ends. Seeking to the very
// end shows nothing in some browsers, so the end is a hair before it.
export function target(time, duration, loop) {
	if (!(duration > 0)) return 0;
	const end = Math.max(0, duration - 0.001);
	if (!Number.isFinite(time) || time <= 0) return 0;
	return loop ? time % duration : Math.min(time, end);
}

// One video element, seeking to the latest time asked for. A seek asked for while another is in
// flight waits for it; only the latest wins. Each landed seek is copied onto `canvas`.
function createPlayer() {
	const video = document.createElement("video");
	Object.assign(video, { muted: true, playsInline: true, preload: "auto", crossOrigin: "anonymous" });
	const canvas = document.createElement("canvas");
	let src = null;
	let wanted = 0;
	let shown = null;
	let seeking = false;
	let requested = null; // the time of the seek in flight; the video may land a frame-rounding off it
	const player = {
		canvas,
		drawn: false,
		redraw: () => {},
		duration: () => (Number.isFinite(video.duration) ? video.duration : 0),
		load(next) {
			if (next === src) return;
			src = next;
			shown = null;
			seeking = false;
			player.drawn = false;
			video.src = next;
		},
		seek(time) {
			wanted = time;
			if (video.readyState < 1 || seeking || time === shown) return;
			seeking = true;
			requested = time;
			video.currentTime = time;
		},
		dispose() {
			video.removeAttribute("src");
			video.load();
		},
	};
	video.addEventListener("loadedmetadata", () => {
		canvas.width = video.videoWidth;
		canvas.height = video.videoHeight;
		player.seek(wanted);
		player.redraw(); // the duration is known now
	});
	video.addEventListener("seeked", () => {
		seeking = false;
		shown = requested;
		canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
		player.drawn = true;
		if (wanted !== shown) player.seek(wanted);
		player.redraw();
	});
	return player;
}

export const transform = (inputs, data, ctx) => render({ ...data, ...inputs }, data, ctx);
