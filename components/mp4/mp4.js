import { loadDisplay } from "../../core/display.js";

// MP4: records the marks it receives as video frames and renders them to an MP4 file. Its Display
// has a record / pause button: while recording, every new set of marks that arrives is drawn at
// width × height points (one point a pixel, on white) and kept in browser memory as one video
// frame. Pausing keeps them; recording again adds to them. Render encodes the kept frames as H.264
// at the Clock's frames a second and downloads the file. Frames are never part of the Document.
// `width` and `height` may be wired in; unwired, they are node data. The marks pass through.
// A wired `time` replaces the Clock's spacing: each frame is placed in the video at the time it was
// recorded at (the earliest at 0), a frame is kept only when that time changes, and recording at a
// time already kept replaces that frame. So slowed or remapped time plays back exactly as timed.
// It has no schema field, so unwired it stays undefined.

export const id = "mp4";
export const icon = "./mp4.svg";

export const display = await loadDisplay(() => import("./mp4-display.js"), "Mp4Display");

export const schema = {
	width: { kind: "number", default: 300, min: 2, group: "transform" },
	height: { kind: "number", default: 300, min: 2, group: "transform" },
};

export const inputs = {
	width: { kind: "number" },
	height: { kind: "number" },
	marks: { kind: "marks", collect: true },
	time: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs) => ({ marks: (inputs.marks ?? []).flat(Infinity) });
