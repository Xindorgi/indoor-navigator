// Регрессии конкретного плана. Эти примеры выполняются отдельно от импорта зданий.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Floor } from '../src/navigation/floor.mjs';
import { readPlan } from '../src/navigation/read-plan.mjs';
import { inspect } from '../scripts/navigation.mjs';
import { isWalkable, walkableNeighbors, walkableTransitions } from '../src/navigation/walkability.mjs';

const dir = fileURLToPath(new URL('../data/buildings/tulsu/', import.meta.url));
const plan = readPlan(dir);
const models = [30, 60].map(step => inspect(dir, step));

function hasPassage(floor, start, end) {
  if (!isWalkable(floor, start) || !isWalkable(floor, end)) return false;
  const visited = new Uint8Array(floor.cells.length);
  const queue = [start];
  visited[start] = 1;
  for (let i = 0; i < queue.length; i++) {
    if (queue[i] === end) return true;
    for (const next of walkableNeighbors(floor, queue[i])) {
      if (visited[next]) continue;
      visited[next] = 1;
      queue.push(next);
    }
  }
  return false;
}

for (const model of models) {
  test('9-102 → 9-110 и 9-102 → лестница → 9-202, шаг ' + model.step, () => {
    const levels = new Map(plan.floorGeometries.map(g => [g.name, new Floor(g, model.step)]));
    function endpoint(name, floor) {
      const room = model.catalog.find(r => r.name === name && r.floor === floor);
      assert.ok(room?.approach, name);
      return levels.get(floor).index(room.approach);
    }
    const start = endpoint('9-102', '1');
    assert.ok(hasPassage(levels.get('1'), start, endpoint('9-110', '1')));
    const point = [2076, 25669];
    const stairs = model.transitions.filter(t => t.from === '1' && t.to === '2'
      && t.type === 'Лестницы' && t.point.every((v,i) => v === point[i]));
    const [link] = walkableTransitions(levels, stairs);
    assert.ok(link, 'Обе площадки контрольной лестницы доступны');
    assert.ok(hasPassage(link.lower, start, link.start));
    assert.ok(hasPassage(link.upper, link.end, endpoint('9-202', '2')));
  });
}

test('Каталог Главного и 9-го корпусов сохраняет согласованные уточнения', () => {
  const [model, coarse] = models;
  assert.equal(model.catalog.length, 370);
  const statuses = m => m.catalog.filter(r => r.floor !== '0').map(r => [r.id, r.status]);
  assert.deepEqual(statuses(model), statuses(coarse));
  const room = name => model.catalog.find(r => r.name === name);
  for (const name of ['Гл.-103','Гл.-024','Гл.-029','Гл.-135','Гл.-126','Гл.-135а','9-114','Универсальный читательный зал','9-312']) {
    assert.equal(room(name)?.status, 'approximate', name);
  }
  assert.equal(room('Гл.-425')?.building, 'Главный корпус');
  for (const name of ['9-602','9-604']) assert.match(room(name).description, /служба технической поддержки/);
});
