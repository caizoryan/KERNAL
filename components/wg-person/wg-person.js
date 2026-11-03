import { loadDisplay } from "../../core/display.js";
import { draw } from "./person-geometry.js";

// A person with their arms out, as one closed outline `d` to wire into a path. The shoulder line
// runs along y = 0 and the torso hangs from it, `torsoWidth` wide, down to `height`. Unraised, the
// left hand is at x = 0. To stand people side by side, wire their paths into `columns`; for a
// random person, wire random numbers into the fields.
//
// Each arm (fields prefixed `left` or `right`) is drawn level, then raised:
// - `reach`: how far the hand is from the torso's side.
// - `stub`: how tall the arm's end is at the hand; 0 brings the hand to a point.
// - `armpit`: how far down the torso's side the arm's underside meets it. With `stub` equal, the
//   arm is a straight bar; deeper, the underside slopes down to the armpit.
// - `curve`: bends the underside, from -1 (swollen, towards the outer corner) through 0 (straight)
//   to 1 (hollowed, towards the inner corner).
// - `angle`: degrees the arm is raised about its armpit (negative lowers it). Its top edge is cut
//   off where it crosses the shoulder line, or where it meets the other arm's.
//
// `handRadius` rounds the hands' corners. `head` adds a circle of `headRadius` over the torso's
// centre (moved by `headOffset`), `headGap` above the shoulder line; `body` is the outline alone.
//
// Its Display (wg-person-display.js) edits the person by dragging dots on it; the maths is in
// person-geometry.js, and what each dot sets in person-drag.js.

export const id = "wg-person";
export const icon = "../icons/wg-person.svg";
export const display = await loadDisplay(() => import("./wg-person-display.js"), "PersonDisplay");

const armFields = (side, group) => ({
	[`${side}Reach`]: { kind: "number", default: 35, min: 0, group },
	[`${side}Stub`]: { kind: "number", default: 30, min: 0, group },
	[`${side}Armpit`]: { kind: "number", default: 30, min: 0, group },
	[`${side}Curve`]: { kind: "number", default: 0, min: -1, max: 1, step: 0.05, group },
	[`${side}Angle`]: { kind: "number", default: 0, min: -90, max: 90, group },
});

export const schema = {
	torsoWidth: { kind: "number", default: 60, min: 0 },
	height: { kind: "number", default: 95, min: 0 },
	handRadius: { kind: "number", default: 0, min: 0 },
	...armFields("left", "left arm"),
	...armFields("right", "right arm"),
	head: { kind: "choice", options: ["yes", "no"], default: "yes", group: "head" },
	headRadius: { kind: "number", default: 20, min: 0, group: "head" },
	headGap: { kind: "number", default: 4, group: "head" },
	headOffset: { kind: "number", default: 0, group: "head" },
};

export const inputs = Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }]));
export const outputs = { d: { kind: "string" }, body: { kind: "string" }, torso: { kind: "object" }, torsoCentre: { kind: "number" } };

// `torso` is the torso's box from the shoulder line down; `torsoCentre` its middle on x.
export function transform(data) {
	const { d, body, torso, torsoCentre } = draw(data);
	return { d, body, torso, torsoCentre };
}
