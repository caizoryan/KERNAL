export const id = "horizontal-line";
export const icon = "./icons/horizontal-line.svg";
export const schema = {
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 10, group: "transform" },
	length: { kind: "number", default: 100, group: "transform" },
	stroke: { kind: "colour", default: "black", group: "style" },
	strokeWeight: { kind: "number", default: 5, group: "style" },
	taper: { kind: "number", default: 0, min: 0, max: 100, group: "style" },
};
export const inputs = {
	x: { kind: "number" },
	y: { kind: "number" },
	length: { kind: "number" },
	stroke: { kind: "colour" },
	strokeWeight: { kind: "number" },
	taper: { kind: "number" },
};
export const outputs = { marks: { kind: "marks" } };
export const transform = (props) => {
	const taper = Math.min(100, Math.max(0, props.taper ?? 0));
	if (taper === 0) {
		return {
			marks: [
				{
					type: "line",
					points: [
						{ x: props.x, y: props.y },
						{ x: props.x + props.length, y: props.y },
					],
					stroke: props.stroke,
					strokeWeight: props.strokeWeight,
				},
			],
		};
	}

	const end = props.x + props.length;
	const middle = props.x + props.length / 2;
	const halfWeight = props.strokeWeight / 2;
	const endHalfWeight = halfWeight * (1 - taper / 100);
	return {
		marks: [
			{
				type: "polygon",
				points: [
					{ x: props.x, y: props.y - endHalfWeight },
					{ x: middle, y: props.y - halfWeight },
					{ x: end, y: props.y - endHalfWeight },
					{ x: end, y: props.y + endHalfWeight },
					{ x: middle, y: props.y + halfWeight },
					{ x: props.x, y: props.y + endHalfWeight },
				],
				fill: props.stroke,
				stroke: null,
			},
		],
	};
};
