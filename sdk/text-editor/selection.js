// The active text selection, shared by a mounted text Handle and its Inspector controls.

const listeners = new Set();
let selection = null;

export const textSelection = () => selection;

export function onTextSelection(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function publishTextSelection(value) {
	selection = value;
	for (const listener of listeners) listener(value);
}

export function clearTextSelection(owner) {
	if (selection?.owner === owner) publishTextSelection(null);
}
