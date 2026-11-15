// Small line icons for the Inspector, on a 16 × 16 grid, stroked in the text colour around them.

import h from "solid-js/h";

export const glyph = (body) => () =>
	h("span.glyph", {
		"aria-hidden": "true",
		innerHTML: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5">${body}</svg>`,
	});

const ends = `<circle cx="3" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="13" cy="4" r="2" fill="currentColor" stroke="none"/>`;
// An edge drawn between two ports, and the same edge dashed away to a Reference.
export const EDGE = glyph(`${ends}<path d="M3 12 C8 12 8 4 13 4" stroke-width="2"/>`);
export const REFERENCE = glyph(`${ends}<path d="M3 12 C8 12 8 4 13 4" stroke-width="2" stroke-dasharray="2 2"/>`);

const letter = `<path d="M5 12 8 4l3 8M6.2 9h3.6"/>`;
export const LINE_HEIGHT = glyph(`<path d="M2 2h12M2 14h12"/>${letter}`);
export const LETTER_SPACING = glyph(`<path d="M2 3v10M14 3v10"/>${letter}`);
export const CHEVRON = glyph(`<path d="M4.5 6.5 8 10l3.5-3.5"/>`);
export const ALIGN = {
	left: glyph(`<path d="M2 4h12M2 8h8M2 12h10"/>`),
	center: glyph(`<path d="M2 4h12M4 8h8M3 12h10"/>`),
	right: glyph(`<path d="M2 4h12M6 8h8M4 12h10"/>`),
	justify: glyph(`<path d="M2 4h12M2 8h12M2 12h12"/>`),
};

// The Board's corner buttons: save a preview image, and the Spotlight's lock, shut and open.
export const CAMERA = glyph(`<path d="M2 5.5h3l1.2-2h3.6l1.2 2h3v7.5H2z"/><circle cx="8" cy="9" r="2.3"/>`);
export const LOCKED = glyph(`<rect x="3" y="7" width="10" height="7" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>`);
export const UNLOCKED = glyph(`<rect x="3" y="7" width="10" height="7" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0"/>`);

// A node's pin: a push pin, outlined while the node stays on the Board, filled once pinned to the screen.
const pinHead = `M5.5 2h5M6.5 2l-.5 4.5L3.5 9h9L10 6.5 9.5 2`;
export const PIN = glyph(`<path d="${pinHead}" stroke-linejoin="round"/><path d="M8 9v5"/>`);
export const PINNED = glyph(`<path d="${pinHead}" fill="currentColor" stroke-linejoin="round"/><path d="M8 9v5"/>`);

// The corner's other two: back to the Documents page, and + for the command bar.
export const BACK = glyph(`<path d="M10 3.5 5.5 8l4.5 4.5"/>`);
export const PLUS = glyph(`<path d="M8 3v10M3 8h10"/>`);
