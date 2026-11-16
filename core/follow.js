// Following someone's view, DOM-free. Following tracks another person's camera (pan and zoom only):
// the room relays it to followers as `camera` messages, and the Board applies it to its own view.

export const cameraOf = (view) => (view?.pan && Number.isFinite(view.zoom) ? { pan: { x: view.pan.x, y: view.pan.y }, zoom: view.zoom } : null);

export const sameCamera = (a, b) => Boolean(a && b) && a.zoom === b.zoom && a.pan.x === b.pan.x && a.pan.y === b.pan.y;

// Whether to keep following `username`: only while they are still here.
export const stillHere = (username, people) => Boolean(username) && people.some((person) => person.username === username);

// Following stops when my camera is no longer the one last set from theirs (I panned or zoomed myself).
export const tookOver = (applied, mine) => applied !== null && !sameCamera(applied, mine);
