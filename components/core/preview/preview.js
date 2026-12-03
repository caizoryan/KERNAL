// Shows a thumbnail of incoming Marks and passes them on at their original coordinates.
import { markBounds, unionBounds } from "@lp/sdk/geometry.js";

export const icon = "./preview.svg";
export const schema = {};
export const inputs = { marks: { kind: "marks", collect: true } };
export const outputs = { marks: { kind: "marks" } };
const flatten = (marks) => (marks ?? []).flat(Infinity);
export const transform = ({ marks }) => ({ marks: flatten(marks) });
export const displayHeight = 115;
export function display(base) {
	const canvas = document.createElement("canvas");
	canvas.style.cssText = "width:100%;height:100%;object-fit:contain";
	base.track(() => {
		const marks = flatten(base.inputs().marks);
		const bounds = unionBounds(marks.map(markBounds));
		if (!bounds) {
			canvas.width = 160;
			canvas.height = 110;
			return;
		}
		const width = Math.max(1, bounds.right - bounds.left);
		const height = Math.max(1, bounds.bottom - bounds.top);
		const draw = () => base.paintMarks(canvas, [{ type: "group", x: -bounds.left, y: -bounds.top, marks }], {
			width, height, scale: Math.min(320 / width, 230 / height), background: "white", redraw: draw,
		});
		draw();
	});
	return canvas;
}
