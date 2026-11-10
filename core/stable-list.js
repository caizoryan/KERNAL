// A list of ids keeps its identity while its members and their order are unchanged, so a reader of
// the list (a <For>, a count) does not re-run when only a node's contents changed.
export const sameList = (a, b) => a === b || (a.length === b.length && a.every((item, i) => item === b[i]));

// Hands back `previous` when `next` holds the same items in the same order.
export const stableList = (previous, next) => (previous && sameList(previous, next) ? previous : next);
