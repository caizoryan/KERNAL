// Canvas renderer: draws marks (in points) through the Canvas 2D API.

const draw = {
	circle(ctx, { x, y, radius, fill, stroke, strokeWeight }) {
		ctx.beginPath();
		ctx.arc(x, y, radius, 0, 2 * Math.PI);
		paint(ctx, { fill, stroke, strokeWeight });
	},
};

function paint(ctx, { fill, stroke, strokeWeight }) {
	if (fill != null) {
		ctx.fillStyle = fill;
		ctx.fill();
	}
	if (stroke != null && strokeWeight > 0) {
		ctx.strokeStyle = stroke;
		ctx.lineWidth = strokeWeight;
		ctx.stroke();
	}
}

// scale: device pixels per point.
export function renderMarks(canvas, marks, { width, height, scale }) {
	canvas.width = Math.round(width * scale);
	canvas.height = Math.round(height * scale);
	const ctx = canvas.getContext("2d");
	ctx.setTransform(scale, 0, 0, scale, 0, 0);
	ctx.clearRect(0, 0, width, height);
	for (const mark of marks) draw[mark.type]?.(ctx, mark);
}
