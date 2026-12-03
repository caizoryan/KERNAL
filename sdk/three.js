// Browser-owned Three renderer shared by the folded sheet components.
import * as THREE from "../vendor/three/three.module.js";
import { createAccordionScene } from "./accordion-scene.js";

let sharedRenderer;
let rendererUsers = 0;

// Each scene owns its output canvas; the shared WebGL buffer is copied before another scene draws.
export function acquireRenderer() {
	if (!sharedRenderer) {
		sharedRenderer = new THREE.WebGLRenderer({ canvas: document.createElement("canvas"), antialias: true, alpha: true, preserveDrawingBuffer: true });
		sharedRenderer.setPixelRatio(1);
		sharedRenderer.setClearColor(0, 0);
	}
	const renderer = sharedRenderer;
	const canvas = document.createElement("canvas");
	rendererUsers++;
	let released = false;
	return {
		renderer, canvas,
		copy() {
			const source = renderer.domElement;
			if (canvas.width !== source.width || canvas.height !== source.height) {
				canvas.width = source.width;
				canvas.height = source.height;
			}
			const context = canvas.getContext("2d");
			context.clearRect(0, 0, canvas.width, canvas.height);
			context.drawImage(source, 0, 0);
			return canvas;
		},
		release() {
			if (released) return;
			released = true;
			if (--rendererUsers === 0) {
				renderer.dispose();
				renderer.forceContextLoss();
				sharedRenderer = undefined;
			}
		},
	};
}

export function createSheetRuntime(paintMarks) {
	const target = acquireRenderer();
	const { renderer } = target;
	const view = createAccordionScene(renderer, paintMarks);
	return {
		render({ inputs, panels, marks, redraw }) {
			const { frameWidth, frameHeight, resolution = 2 } = inputs;
			const scale = Math.min(resolution, 4096 / Math.max(frameWidth, frameHeight, 1));
			renderer.setSize(Math.max(1, Math.round(frameWidth * scale)), Math.max(1, Math.round(frameHeight * scale)), false);
			view.update({ inputs, panels, marks, redraw });
			view.aim(inputs);
			renderer.render(view.scene, view.camera);
			return target.copy();
		},
		dispose() { view.dispose(); target.release(); },
	};
}

// Show the rendered frame and let a drag change its unwired camera angles.
export function OrbitStageDisplay({ outputs, inputs, wired, edit, track, drag, preview, commit, cancel }, fields = ["yaw", "pitch"], foldGesture) {
	const canvas = document.createElement("canvas");
	canvas.style.cssText = "width:100%;height:100%;object-fit:contain;cursor:grab";
	track(() => {
		const source = outputs().marks?.[0]?.source;
		if (!source) return;
		canvas.width = source.width;
		canvas.height = source.height;
		canvas.getContext("2d").drawImage(source, 0, 0);
	});
	canvas.addEventListener("pointerdown", (event) => {
		if (event.button !== 0) return;
		const p = inputs();
		const rect = canvas.getBoundingClientRect();
		const at = (event.clientX - rect.left) / rect.width;
		const folding = foldGesture && !wired().includes("fold") && (at < 0.2 || at > 0.8);
		const values = fields.map((field) => p[field] ?? 0);
		const edits = ({ dx, dy }) => {
			if (folding) return { fold: foldGesture(p, at < 0.5 ? -1 : 1, dx / rect.width, dy / rect.height) };
			const delta = [dx, dy];
			return Object.fromEntries(fields.flatMap((field, index) => wired().includes(field) ? [] : [[field, values[index] + delta[index] * 0.5]]));
		};
		drag(event, {
			onMove: (sample) => preview(edits(sample)),
			onEnd(sample, { canceled, moved }) {
				if (canceled || !moved) cancel();
				else commit(edits(sample));
			},
		});
	});
	const wheel = (event) => {
		if (wired().includes("zoom") || !("zoom" in inputs())) return;
		event.preventDefault();
		event.stopPropagation();
		edit({ zoom: Math.max(0.05, (inputs().zoom || 1) * Math.exp(-event.deltaY * 0.001)) });
	};
	canvas.addEventListener("wheel", wheel, { passive: false });
	return canvas;
}

const sourceIds = new WeakMap();
let nextSourceId = 0;
// Retain a texture's Marks across Clock ticks when its artwork has not changed.
export function stableMarks(slot, marks) {
	const key = JSON.stringify(marks, (name, value) => {
		if (name !== "source" || !value || typeof value !== "object") return value;
		if (!sourceIds.has(value)) sourceIds.set(value, ++nextSourceId);
		return { sourceId: sourceIds.get(value), width: value.width, height: value.height, dynamic: typeof value.getContext === "function" || typeof value.play === "function" ? ++nextSourceId : 0 };
	});
	if (slot.key !== key) Object.assign(slot, { key, marks });
	return slot.marks;
}
