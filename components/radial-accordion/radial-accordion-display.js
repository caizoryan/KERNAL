// radial-accordion's Display: the accordion's (accordion-display.js), with the fan's own part.
// Drag either end wedge round the apex to open or close the fan.

import * as THREE from "three";
import { SheetDisplay } from "../accordion/accordion-display.js";
import { foldForSpread, foldWedges, panelCount, sheetSize, spread } from "./radial-accordion-geometry.js";

const DEG = Math.PI / 180;
// The pointer's angle round the apex, degrees clockwise from up.
const angleAt = (point, apex) => Math.atan2(point.x - apex.x, point.y - apex.y) / DEG;

export const fanKind = {
	scene: (inputs) => {
		const { width, height } = sheetSize(inputs);
		return { ...inputs, length: width, height };
	},
	panels: foldWedges,
	// The fan lies across the view: the drag moves on a plane facing the camera.
	normal: (camera) => camera.getWorldDirection(new THREE.Vector3()),
	grab: (p, end) => {
		const { apex } = foldWedges(p);
		return { apex, angle0: angleAt(end.point, apex), half: spread(p) / 2 };
	},
	pull: (p, drag, point) => foldForSpread(p, (drag.half + (angleAt(point, drag.apex) - drag.angle0) * drag.side) * 2),
	cursor: "grab",
	label: (result, inputs) => `${result?.outputs?.panels ?? panelCount(inputs)} wedges · open ${Math.round(result?.outputs?.spread ?? spread(inputs))}° · fold ${Math.round((inputs.fold ?? 0) * 100)}%`,
};

export const RadialAccordionDisplay = (props) => SheetDisplay(props, fanKind);
