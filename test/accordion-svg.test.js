import { test } from "node:test";
import assert from "node:assert/strict";
import * as accordionSvg from "../components/accordion-svg/accordion-svg.js";
import { camera, faces, onPanel, project, stripTriangles, triangleMatrix } from "../components/accordion-svg/projection.js";
import { foldPanels } from "../components/accordion/accordion-geometry.js";
import { renderSVG } from "../app/renderers/svg.js";
import { markShapes } from "../core/mark-rings.js";

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const base = { length: 600, panelWidth: 200, height: 200, frameWidth: 600, frameHeight: 400, yaw: 0, pitch: 0, zoom: 1 };

test("looking straight on, the origin projects to the frame's centre and up is up", () => {
	const cam = camera(base);
	const centre = project(cam, { x: 0, y: 0, z: 0 });
	close(centre.x, 300);
	close(centre.y, 200);
	assert.ok(project(cam, { x: 0, y: 50, z: 0 }).y < 200);
	assert.ok(project(cam, { x: 50, y: 0, z: 0 }).x > 300);
	assert.equal(project(cam, { x: 0, y: 0, z: cam.position.z + 10 }), null);
});

test("panels are ordered far to near and say which side faces the camera", () => {
	const panels = foldPanels({ ...base, fold: 0.5 });
	const seen = faces(camera(base), panels, base.height);
	assert.equal(seen.length, 3);
	for (let i = 1; i < seen.length; i++) assert.ok(seen[i - 1].depth >= seen[i].depth);
	// From the front, a flat sheet shows its front; from behind, its back.
	const flat = foldPanels({ ...base, fold: 0 });
	assert.ok(faces(camera(base), flat, base.height).every((face) => face.front));
	assert.ok(faces(camera({ ...base, yaw: 180 }), flat, base.height).every((face) => !face.front));
});

test("a triangle's matrix carries its three sheet corners exactly onto the frame's", () => {
	const from = [{ x: 10, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 100 }];
	const to = [{ x: 1, y: 2 }, { x: 41, y: 12 }, { x: 37, y: 190 }];
	const m = triangleMatrix(from, to);
	const apply = ({ x, y }) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
	from.forEach((point, i) => {
		close(apply(point).x, to[i].x);
		close(apply(point).y, to[i].y);
	});
	assert.equal(triangleMatrix([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }], to), null);
});

test("neighbouring strips meet: shared corners map to the same point from both sides", () => {
	const data = { ...base, fold: 0.6, yaw: 35, pitch: 25, zoom: 2.5 };
	const cam = camera(data);
	const [panel] = foldPanels(data);
	const map = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
	const left = stripTriangles(cam, panel, 200, 0, 50);
	const right = stripTriangles(cam, panel, 200, 50, 100);
	// The shared edge u = 50, top and bottom, from the left strip's triangles and the right's.
	for (const corner of [{ x: 50, y: 0 }, { x: 50, y: 200 }]) {
		const truth = project(cam, onPanel(panel, 200, corner.x, corner.y));
		for (const { matrix } of [left[0], right[1]]) {
			const mapped = map(matrix, corner);
			close(mapped.x, truth.x);
			close(mapped.y, truth.y);
		}
	}
});

test("the scene is vector marks inside the frame, and the same scene as svg", () => {
	const dot = { type: "circle", x: 100, y: 100, radius: 30, fill: "red" };
	const out = accordionSvg.transform({}, { ...base, fold: 0.4, yaw: 20, pitch: 15, slices: 4, background: null, layout: "panels" }, { packets: [{ marks: [dot] }] });
	const [frame] = out.marks;
	assert.equal(frame.type, "group");
	const types = new Set(frame.marks.map((mark) => mark.type));
	assert.ok(!types.has("rect"), "no background rect when background is none");
	assert.ok(types.has("polygon") && types.has("group"));
	// Each strip's triangles map the sheet's marks through a matrix, clipped to the triangle.
	const strip = frame.marks.find((mark) => mark.type === "group");
	assert.equal(strip.matrix.length, 6);
	assert.equal(strip.clip[0].type, "polygon");
	assert.match(out.svg, /^<svg[^>]*viewBox="0 0 600 400"/);
	assert.match(out.svg, /matrix\(/);
	assert.equal(out.panels, 3);
	// With a background, the scene starts with it.
	const filled = accordionSvg.transform({}, { ...base, fold: 0.4, background: "#eee" }, { packets: [] });
	assert.deepEqual(filled.marks[0].marks[0], { type: "rect", x: 0, y: 0, width: 600, height: 400, fill: "#eee" });
});

test("a group's matrix maps its children in SVG and in the geometry helpers", () => {
	const square = { type: "rect", x: 0, y: 0, width: 10, height: 10 };
	const group = { type: "group", matrix: [2, 0, 0, 1, 5, 0], marks: [square] };
	assert.match(renderSVG([group], { width: 50, height: 50 }), /transform="translate\(0 0\) rotate\(0\) scale\(1\) matrix\(2 0 0 1 5 0\)"/);
	const xs = markShapes([group])[0].rings[0].map(([x]) => x);
	assert.equal(Math.min(...xs), 5);
	assert.equal(Math.max(...xs), 25);
});
