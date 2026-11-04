import { test } from "node:test";
import assert from "node:assert/strict";
import * as accordion from "../components/accordion/accordion.js";
import { CLOSED, easings, foldForReach, foldForSpan, foldPanels, panelFolds, panelWidths, reach, span } from "../components/accordion/accordion-geometry.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≉ ${b}`);

test("a sheet is cut into equal panels, the last taking what is left", () => {
	assert.deepEqual(panelWidths(1000, 200), [200, 200, 200, 200, 200]);
	assert.deepEqual(panelWidths(1050, 200), [200, 200, 200, 200, 200, 50]);
	assert.deepEqual(panelWidths(0, 200), []);
});

test("flat, the panels lie end to end along x, centred", () => {
	const panels = foldPanels({ length: 600, panelWidth: 200, fold: 0 });
	assert.deepEqual(
		panels.map((p) => [p.from.x, p.to.x, p.from.z, p.to.z]),
		[[-300, -100, 0, 0], [-100, 100, 0, 0], [100, 300, 0, 0]],
	);
});

test("folded, the panels zigzag and keep their width, spanning length · cos(fold · 90°)", () => {
	const panels = foldPanels({ length: 800, panelWidth: 200, fold: 0.5 });
	for (const p of panels) close(Math.hypot(p.to.x - p.from.x, p.to.z - p.from.z), 200);
	close(panels.at(-1).to.x - panels[0].from.x, span(800, 0.5));
	// Alternate panels lean opposite ways, so every other fold edge is back at the same depth.
	close(panels[0].from.z, panels[1].to.z);
	assert.ok(panels[0].to.z !== panels[0].from.z);
});

test("foldForSpan inverts span", () => {
	for (const fold of [0, 0.2, 0.5, 0.9]) close(foldForSpan(1200, span(1200, fold)), fold);
	assert.equal(foldForSpan(1200, 5000), 0);
	assert.equal(foldForSpan(1200, -10), 1);
});

test("with no stagger every panel folds alike, by the fold eased", () => {
	for (const f of panelFolds(4, { fold: 0.3 })) close(f, 0.3 * CLOSED);
	for (const f of panelFolds(3, { fold: 0.5, easing: "ease-in" })) close(f, 0.125 * CLOSED);
});

test("staggered, the fold travels from the last panel to the first", () => {
	// Linear at stagger 0.5, midway: the first panel open, the middle half folded, the last closed.
	const mid = panelFolds(5, { fold: 0.5, stagger: 0.5 });
	for (const [got, want] of mid.map((f, i) => [f, [0, 0.25, 0.5, 0.75, 1][i]])) close(got, want * CLOSED);
	for (const easing of Object.keys(easings))
		for (const stagger of [0, 0.3, 0.5, 1]) {
			assert.deepEqual(panelFolds(6, { fold: 0, stagger, easing }), [0, 0, 0, 0, 0, 0]);
			// At 1 every panel is as closed as it goes: just short of shut, so faces never coincide.
			assert.deepEqual(panelFolds(6, { fold: 1, stagger, easing }), Array(6).fill(CLOSED));
			// Later panels are always at least as folded as earlier ones.
			for (const fold of [0.2, 0.5, 0.8]) {
				const folds = panelFolds(6, { fold, stagger, easing });
				for (let i = 1; i < folds.length; i++) assert.ok(folds[i] >= folds[i - 1] - 1e-12);
			}
		}
	// Eased, a panel's share is no longer even.
	const eased = panelFolds(5, { fold: 0.5, stagger: 0.5, easing: "ease-in-out" });
	assert.ok(eased[1] < 0.25 * CLOSED && eased[3] > 0.75 * CLOSED);
	close(eased[2], 0.5 * CLOSED);
});

test("staggered panels keep their width and lean by their own fold", () => {
	const p = { length: 1000, panelWidth: 200, fold: 0.5, stagger: 0.5, easing: "sine" };
	const panels = foldPanels(p);
	for (const panel of panels) close(Math.hypot(panel.to.x - panel.from.x, panel.to.z - panel.from.z), 200);
	close(panels[0].to.z - panels[0].from.z, 0); // the first still lies flat
	close(panels.at(-1).to.x - panels.at(-1).from.x, 200 * Math.cos((CLOSED * Math.PI) / 2)); // the last is as closed as it goes
	close(panels.at(-1).to.x - panels[0].from.x, reach(p));
});

test("foldForReach inverts reach", () => {
	const p = { length: 1200, panelWidth: 200, stagger: 0.4, easing: "ease-in-out" };
	for (const fold of [0, 0.2, 0.5, 0.9]) assert.ok(Math.abs(foldForReach(p, reach({ ...p, fold })) - fold) < 1e-6);
	close(reach({ ...p, fold: 0.3, stagger: 0, easing: "linear" }), span(1200, 0.3));
});

test("each wire's marks go on its own panel, clipped to it; 'sheet' lays them as they come", () => {
	const dot = (x) => ({ type: "circle", x, y: 10, radius: 4 });
	const packets = [{ marks: [dot(5)] }, { marks: [dot(6)] }];
	const data = { length: 500, panelWidth: 200, height: 100, fold: 0, layout: "panels" };
	const out = accordion.transform({}, data, { packets });
	assert.equal(out.panels, 3);
	assert.deepEqual(out.sheet.map((m) => [m.type, m.x, m.clip[0].width]), [["group", 0, 200], ["group", 200, 200], ["group", 400, 100]]);
	assert.equal(out.folded.length, 3);
	assert.ok(!Object.keys(out).includes("folded"));
	const sheet = accordion.transform({}, { ...data, layout: "sheet" }, { packets });
	assert.deepEqual(sheet.sheet, [dot(5), dot(6)]);
});

test("wires repeat across the panels: one fills them all, several alternate", () => {
	const dot = { type: "circle", x: 5, y: 10, radius: 4 };
	const data = { length: 500, panelWidth: 200, height: 100, fold: 0, layout: "panels" };
	const out = accordion.transform({}, data, { packets: [{ marks: [dot] }] });
	assert.deepEqual(out.sheet.map((m) => [m.x, m.clip[0].width, m.marks]), [[0, 200, [dot]], [200, 200, [dot]], [400, 100, [dot]]]);
});

test("two wires alternate along the panels", () => {
	const a = { type: "circle", x: 1, y: 1, radius: 1 };
	const b = { type: "circle", x: 2, y: 2, radius: 1 };
	const data = { length: 1000, panelWidth: 200, height: 100, fold: 0, layout: "panels" };
	const out = accordion.transform({}, data, { packets: [{ marks: [a] }, { marks: [b] }] });
	assert.deepEqual(out.sheet.map((m) => m.marks[0]), [a, b, a, b, a]);
});

test("without a browser the scene isn't drawn: marks is empty, sheet still laid out", () => {
	const data = { length: 400, panelWidth: 200, height: 100, fold: 0, layout: "panels" };
	const out = accordion.transform({}, data, { packets: [{ marks: [{ type: "rect", x: 0, y: 0, width: 5, height: 5 }] }] });
	assert.deepEqual(out.marks, []);
	assert.equal(out.sheet.length, 2);
});
