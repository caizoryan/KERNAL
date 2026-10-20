// Pinned nodes: shown at a fixed place on screen, at their own size, whatever the Board's pan and zoom.
// Where a pinned node is lives in view state as a screen position (pixels from the Board's top-left
// corner); the Board still needs it in Board units to draw the wires that reach it. DOM-free.

// A point in Board units → its place on screen, under `view` ({ pan, zoom }).
export const boardToScreen = ({ x, y }, { pan, zoom }) => ({ x: x * zoom + pan.x, y: y * zoom + pan.y });

// A point on screen → the Board units under it.
export const screenToBoard = ({ x, y }, { pan, zoom }) => ({ x: (x - pan.x) / zoom, y: (y - pan.y) / zoom });

// Where a port of a pinned node is, in Board units. The node isn't scaled, so its port's offset from
// the node's corner (in pixels) counts as screen distance, and so shrinks in Board units as you zoom in.
export const pinnedPort = (screen, offset, view) => screenToBoard({ x: screen.x + offset.x, y: screen.y + offset.y }, view);
