// Fold geometry preserved from the reference implementation. Pure: all points are newly allocated.
let v = (x, y) => ({ x, y });
let vdup = (v) => ({ x: v.x, y: v.y });

export function letter(x, y, w, h, code, transforms, stroke = "blue", fill = [100, 0, 0, 0], strokeWeight = 2, bounding = 0) {
	let spread = [];
	let { points, box } = letterPoints({ x, y, width: w, height: h, code, transforms });

	points.forEach((quad) => {
		spread.push({
			type: "quad",
			lineJoin: "round",
			points: quad,
			fill,
			stroke,
			strokeWeight,
			// transform: {
			// 	translate: [diffX, di]
			// }
		});
	});

	if (bounding) {
		spread.push({
			type: "rect",
			stroke: "black",
			fill: "#fff0",
			strokeWeight: 1,
			x: box.x,
			y: box.y,
			width: box.width,
			height: box.height,
		});
	}

	return spread;
}

function letterPoints({ x, y, width, height, code, transforms }) {
	let w = width;
	let h = height;

	let mainrect = [v(x, y), v(x + w, y), v(x + w, y + h), v(x, y + h)];

	let points = [];

	let baselines = [];
	code.forEach((points) => {
		baselines.push([v(x, y + points[0]), v(x + w, y + points[1])]);
	});

	baselines.push([vdup(mainrect[3]), vdup(mainrect[2])]);
	let lines = baselines;

	function rotateVector(vector, center, angleDeg) {
		const angleRad = angleDeg * (Math.PI / 180);

		const cos = Math.cos(angleRad);
		const sin = Math.sin(angleRad);

		// Translate point to origin
		const dx = vector.x - center.x;
		const dy = vector.y - center.y;

		// Rotate
		const rotatedX = dx * cos - dy * sin;
		const rotatedY = dx * sin + dy * cos;

		// Translate back
		return {
			x: rotatedX + center.x,
			y: rotatedY + center.y,
		};
	}

	function scaleVector(vector, center, scale) {
		// Translate point to origin
		const dx = vector.x - center.x;
		const dy = vector.y - center.y;

		// Scale
		const scaledX = dx * scale;
		const scaledY = dy * scale;

		// Translate back
		return {
			x: scaledX + center.x,
			y: scaledY + center.y,
		};
	}

	if (transforms.rotate) {
		lines = lines.map(([a, b]) => {
			let pointA = rotateVector(a, { x, y }, transforms.rotate[0]);
			let pointB = rotateVector(b, { x, y }, transforms.rotate[0]);

			return [pointA, pointB];
		});

		mainrect = mainrect.map((e) => rotateVector(e, { x, y }, transforms.rotate[0]));
	}

	// console.log('GOT', transforms.scale)

	if (transforms.scale) {
		lines = lines.map(([a, b]) => {
			let pointA = scaleVector(a, { x, y }, transforms.scale[0]);
			let pointB = scaleVector(b, { x, y }, transforms.scale[0]);

			return [pointA, pointB];
		});

		mainrect = mainrect.map((e) => scaleVector(e, { x, y }, transforms.scale[0]));
	}

	let _index = 0;

	let firstQuad = [vdup(mainrect[0]), vdup(mainrect[1]), lines[0][1], lines[0][0]];

	points.push(firstQuad);

	while (lines.length > 1) {
		let popped = lines.shift();
		let mirrorline = [popped[0], popped[1]];
		let f = [mirrorline[0], mirrorline[1], lines[0][1], lines[0][0]].reduce((acc, e) => {
			let otherside = mirror(e, mirrorline);
			acc.push(otherside);
			return acc;
		}, []);

		lines = lines.reduce((acc, e) => {
			// let otherside = mirror(e, mirrorline)
			acc.push([mirror(e[0], mirrorline), mirror(e[1], mirrorline)]);
			return acc;
		}, []);

		points.push(f);

		_index++;
	}

	let box = getBounds(points.flat());

	let diffX = x - box.x; //+ random(35)
	let diffY = y - box.y; //+ random(35)

	box.x = box.x + diffX;
	box.y = box.y + diffY;

	points = points.map((quad) => quad.map((e) => ({ x: e.x + diffX, y: e.y + diffY })));

	return { points, box };
}

export const word = (
	w,
	x,
	y,
	map,
	scale = 1,
	tracking = 0,
	stroke = "blue",
	fill = [100, 0, 0, 0],
	strokeWeight = 2,
	bounding = 0,
	spaceWidth = 25
) => {
	let og_x = x;
	let og_y = y;
	let width,
		height = 0;
	let letters = w
		.split("")
		.map((e) => ({
			letter: e,
			data: map[e],
		}))
		.map((e, i) => {
			if (e.letter == " ") {
				x += spaceWidth;
				return;
			}

			if (!e.data) return;
			e = e.data;
			let w = e.width;
			//w += (Math.random() * 5 - 2.5)
			let { points, box } = letterPoints({
				x,
				y,
				width: w,
				height: e.height,
				code: e.lines,
				transforms: {
					rotate: [e.rotate],
					scale: [scale],
				},
			});

			height = Math.max(box.height, height);

			let lett = letter(x, y, w, e.height, e.lines, { rotate: [e.rotate], scale: [scale] }, stroke, fill, strokeWeight, bounding);

			x += box.width + tracking;
			width = x - og_x;

			return lett;
		});
	return {
		marks: letters.flat(),
		x: og_x,
		y: og_y,
		width,
		height,
	};
};

function mirror(p, m) {
	let dx, dy, a, b;
	let x2, y2;

	let x0 = m[0].x;
	let x1 = m[1].x;
	let y0 = m[0].y;
	let y1 = m[1].y;

	dx = x1 - x0;
	dy = y1 - y0;

	a = (dx * dx - dy * dy) / (dx * dx + dy * dy);
	b = (2 * dx * dy) / (dx * dx + dy * dy);

	x2 = a * (p.x - x0) + b * (p.y - y0) + x0;
	y2 = b * (p.x - x0) - a * (p.y - y0) + y0;

	return v(x2, y2);
}

function getBounds(points) {
	if (!points.length) {
		return { x: 0, y: 0, width: 0, height: 0 };
	}

	let minX = points[0].x;
	let maxX = points[0].x;
	let minY = points[0].y;
	let maxY = points[0].y;

	for (const p of points) {
		if (p.x < minX) minX = p.x;
		if (p.x > maxX) maxX = p.x;
		if (p.y < minY) minY = p.y;
		if (p.y > maxY) maxY = p.y;
	}

	return {
		x: minX,
		y: minY,
		width: maxX - minX,
		height: maxY - minY,
	};
}
