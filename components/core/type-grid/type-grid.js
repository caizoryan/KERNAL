// Core type-grid renders typography or supplies text to the graph.
export const icon = "./type-grid.svg";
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
const gridMarks = (props) => {
	const g = grid(props);
	const { leftPadding, topPadding } = g;
	const { spreadWidth, spreadHeight, pageWidth, pageHeight } = props;
	const crop = (x1, y1, x2, y2) => ({ type: "line", points: [{ x: x1, y: y1 }, { x: x2, y: y2 }], stroke: "black", strokeWeight: 1 });
	const column = (e) => ({ type: "rect", x: e.x, y: e.y, width: e.w, height: e.h, stroke: "black", strokeWeight: 0.1 });
	const black = (x, y, width, height) => ({ type: "rect", x, y, width, height, fill: "black" });

	const crops = [
		crop(leftPadding - 10, topPadding, leftPadding - 3, topPadding),
		crop(leftPadding, topPadding - 10, leftPadding, topPadding - 3),
		crop(leftPadding + spreadWidth + 3, topPadding, leftPadding + spreadWidth + 10, topPadding),
		crop(leftPadding + spreadWidth, topPadding - 10, leftPadding + spreadWidth, topPadding - 3),
		crop(leftPadding + spreadWidth, topPadding + spreadHeight + 3, leftPadding + spreadWidth, topPadding + spreadHeight + 10),
		crop(leftPadding + spreadWidth + 3, topPadding + spreadHeight, leftPadding + spreadWidth + 10, topPadding + spreadHeight),
		crop(leftPadding - 10, topPadding + spreadHeight, leftPadding - 3, topPadding + spreadHeight),
		crop(leftPadding, topPadding + spreadHeight + 3, leftPadding, topPadding + spreadHeight + 10),
	];
	const columns = props.drawGrid ? [...g.rectoColumns.map(column), ...g.versoColumns.map(column)] : [];
	const frame = props.frame
		? [
				black(0, 0, leftPadding, pageHeight),
				black(0, 0, pageWidth, topPadding),
				black(leftPadding + spreadWidth, 0, leftPadding, pageHeight),
				black(0, topPadding + spreadHeight, pageWidth, topPadding),
			]
		: [];
	return [...crops, ...columns, ...frame];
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

const draw = (inputs) => ({ marks: gridMarks(inputs) });

export const transform = (inputs, data, context) => draw({ ...data, ...inputs }, data, context);
