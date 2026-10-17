import { marksToCommands } from "../core/drawing.js";
export const id = "type-grid";
export const schema = {
	margin: { kind: "object", default: { top: 3, bottom: 3, inside: 3, outside: 3 } },
	columns: { kind: "number", default: 6 },
	gutter: { kind: "number", default: 3 },
	hangline: { kind: "array", default: [6] },
	spreadWidth: { kind: "number", default: 700 },
	spreadHeight: { kind: "number", default: 560 },
	pageWidth: { kind: "number", default: 792 },
	pageHeight: { kind: "number", default: 612 },
	frame: { kind: "number", default: 0 },
	drawGrid: { kind: "number", default: 1 },
};
export const inputs = {
	margin: { kind: "object" },
	columns: { kind: "number" },
	gutter: { kind: "number" },
	hangline: { kind: "array" },
	spreadWidth: { kind: "number" },
	spreadHeight: { kind: "number" },
	pageWidth: { kind: "number" },
	pageHeight: { kind: "number" },
	frame: { kind: "number" },
	drawGrid: { kind: "number" },
};
export const outputs = { marks: { kind: "marks" } };
const legacyTransform = (props, _props) => {
	let g = grid(props);
	let crops = [
		[
			"Line",
			{
				points: [
					{ x: g.leftPadding - 10, y: g.topPadding },
					{ x: g.leftPadding - 3, y: g.topPadding },
				],
				stroke: "black",
				strokeWeight: 1,
			},
		],
		[
			"Line",
			{
				points: [
					{ x: g.leftPadding, y: g.topPadding - 10 },
					{ x: g.leftPadding, y: g.topPadding - 3 },
				],
				stroke: "black",
				strokeWeight: 1,
			},
		],
		[
			"Line",
			{
				points: [
					{ x: g.leftPadding + g.props.spreadWidth + 3, y: g.topPadding },
					{ x: g.leftPadding + g.props.spreadWidth + 10, y: g.topPadding },
				],
				stroke: "black",
				strokeWeight: 1,
			},
		],
		[
			"Line",
			{
				points: [
					{ x: g.leftPadding + g.props.spreadWidth, y: g.topPadding - 10 },
					{ x: g.leftPadding + g.props.spreadWidth, y: g.topPadding - 3 },
				],
				stroke: "black",
				strokeWeight: 1,
			},
		],
		[
			"Line",
			{
				points: [
					{ x: g.leftPadding + g.props.spreadWidth, y: g.topPadding + g.props.spreadHeight + 3 },
					{ x: g.leftPadding + g.props.spreadWidth, y: g.topPadding + g.props.spreadHeight + 10 },
				],
				stroke: "black",
				strokeWeight: 1,
			},
		],
		[
			"Line",
			{
				points: [
					{ x: g.leftPadding + g.props.spreadWidth + 3, y: g.topPadding + g.props.spreadHeight },
					{ x: g.leftPadding + g.props.spreadWidth + 10, y: g.topPadding + g.props.spreadHeight },
				],
				stroke: "black",
				strokeWeight: 1,
			},
		],
		[
			"Line",
			{
				points: [
					{ x: g.leftPadding - 10, y: g.topPadding + g.props.spreadHeight },
					{ x: g.leftPadding - 3, y: g.topPadding + g.props.spreadHeight },
				],
				stroke: "black",
				strokeWeight: 1,
			},
		],
		[
			"Line",
			{
				points: [
					{ x: g.leftPadding, y: g.topPadding + g.props.spreadHeight + 3 },
					{ x: g.leftPadding, y: g.topPadding + g.props.spreadHeight + 10 },
				],
				stroke: "black",
				strokeWeight: 1,
			},
		],
	];
	let rcols = g.rectoColumns.map((e) => {
		return [
			"Rect",
			{
				x: e.x,
				y: e.y,
				width: e.w,
				height: e.h,
				stroke: "black",
				strokeWeight: 0.1,
			},
		];
	});

	let vcols = g.versoColumns.map((e) => {
		return [
			"Rect",
			{
				x: e.x,
				y: e.y,
				width: e.w,
				height: e.h,
				stroke: "black",
				strokeWeight: 0.1,
			},
		];
	});

	let frame = [
		[
			"Rect",
			{
				x: 0,
				y: 0,
				width: g.leftPadding,
				height: g.props.pageHeight,
				fill: "black",
			},
		],

		[
			"Rect",
			{
				x: 0,
				y: 0,
				width: g.props.pageWidth,
				height: g.topPadding,
				fill: "black",
			},
		],

		[
			"Rect",
			{
				x: g.leftPadding + g.props.spreadWidth,
				y: 0,
				width: g.leftPadding,
				height: g.props.pageHeight,
				fill: "black",
			},
		],

		[
			"Rect",
			{
				y: g.topPadding + g.props.spreadHeight,
				x: 0,
				width: g.props.pageWidth,
				height: g.topPadding,
				fill: "black",
			},
		],
	];

	if (!props.frame) {
		frame = [];
	}

	if (!props.drawGrid) {
		rcols = [];
		vcols = [];
	}

	let f = [
		"Group",
		{
			draw: [...crops, ...rcols, ...vcols, ...frame],
		},
	];

	return { draw: f };
};
let grid = (props) => {
	let columnWidth = (() => {
		let n = 1;
		let w = props.spreadWidth / 2 - (props.margin.inside + props.margin.outside);
		let g = (n - 1) * props.gutter;
		return ((w - props.gutter * (props.columns - 1)) / props.columns) * n + g;
	})();

	let leftPadding = (props.pageWidth - props.spreadWidth) / 2;

	let topPadding = (props.pageHeight - props.spreadHeight) / 2;

	let rectoColumns = (() => {
		const cols = [];

		for (let i = 0; i < props.columns; i++) {
			const y = topPadding + props.margin.top;
			const w = columnWidth;

			// outside + gutters + size
			const x = leftPadding + props.spreadWidth / 2 + props.margin.inside + i * props.gutter + i * columnWidth;
			const h = props.spreadHeight - (props.margin.top + props.margin.bottom);

			cols.push({ x, y, w, h });
		}

		return cols;
	})();

	let versoColumns = (() => {
		/**@type {{x:number, y:number, w:number, h: number}[]}*/
		const cols = [];

		for (let i = 0; i < props.columns; i++) {
			const y = topPadding + props.margin.top;
			const w = columnWidth;

			// outside + gutters + size
			const x = leftPadding + props.margin.outside + i * props.gutter + i * columnWidth;
			const h = props.spreadHeight - (props.margin.top + props.margin.bottom);

			cols.push({ x, y, w, h });
		}

		return cols;
	})();

	return {
		props,
		leftPadding,
		topPadding,
		hanglines: props.hanglines,
		rectoColumns,
		versoColumns,
		columns: [rectoColumns, versoColumns],
		columnWidth,
	};
};

const graphicTransform = (props) => ({
	marks: legacyTransform(props).draw[1].draw.map(([type, props]) => ({ type: type.toLowerCase(), ...props })),
});

export const transform = (inputs, data) => {
	const output = graphicTransform(inputs, data);
	const commands = marksToCommands(output.marks);
	return { ...output, draw: ["Group", { draw: commands }] };
};
