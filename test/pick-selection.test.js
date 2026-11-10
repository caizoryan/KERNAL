import { test } from 'node:test';
import { deepStrictEqual } from 'node:assert';
import { pickSelection } from '../core/view-state.js';

const selected = { nodes: ['a', 'b'], edges: ['e'], ties: ['t'] };
test('plain pick replaces; modified empty pick preserves selection', () => {
 deepStrictEqual(pickSelection(selected, { nodes: ['a'] }), { nodes: ['a'], edges: [], ties: [] });
 deepStrictEqual(pickSelection(selected, {}, { add: true }), selected);
});
test('modified picks toggle nodes without losing Edges or Ties; region adds', () => {
 deepStrictEqual(pickSelection(selected, { nodes: ['a'] }, { toggle: true }), { nodes: ['b'], edges: ['e'], ties: ['t'] });
 deepStrictEqual(pickSelection(selected, { nodes: ['b', 'c'], edges: ['f'] }, { add: true }), { nodes: ['a', 'b', 'c'], edges: ['e', 'f'], ties: ['t'] });
});
