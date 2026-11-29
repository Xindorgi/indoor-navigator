import assert from 'node:assert/strict';
import test from 'node:test';
import { cachedLoader } from '../src/server/model-cache.mjs';

test('Три модели помещаются в кеш, четвёртая вытесняет самую давнюю', () => {
  const loads = [];
  const get = cachedLoader(id => { loads.push(id); return {id}; }, 3);
  for (const id of ['A','B','C','A','D','C','A','B']) get(id);
  assert.deepEqual(loads, ['A','B','C','D','B']);
});

for (const capacity of [1, 2]) {
  test('Порядок загрузки трёх корпусов при ёмкости '+capacity, () => {
    const loads = [];
    const get = cachedLoader(id => { loads.push(id); return {id}; }, capacity);
    const first = get('A');
    assert.equal(get('A'), first);
    get('B');
    const reused = get('A');
    assert.equal(reused === first, capacity === 2);
    get('C');
    get('A');
    get('B');
    assert.deepEqual(loads, capacity === 2 ? ['A','B','C','B'] : ['A','B','A','C','A','B']);
  });
}
