import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeOf } from './refactor/snapshot.js';

test('snapshot shapes: list items merge as a union, null or an empty list never hides a fuller shape', () => {
  const shape = shapeOf([{ actions: null, id: 'a' }, { actions: [{ label: 'Go' }], id: 'b' }, { actions: [], id: 'c', extra: 1 }]);
  assert.deepEqual(shape, [{ actions: [{ label: 'string' }], extra: 'number', id: 'string' }]);
  assert.deepEqual(shapeOf([{ a: null }]), [{ a: 'null' }], 'null is kept when nothing fuller exists');
  assert.deepEqual(shapeOf([]), []);
  assert.deepEqual(shapeOf([1, 2]), ['number']);
});
