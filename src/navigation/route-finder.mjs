// Поиск кратчайшего пути в сетке корпуса. Каждый шаг или переход на другой этаж — одно ребро.
import { walkableNeighbors, walkableTransitions } from './walkability.mjs';

export function createRouteFinder(floors, transitions) {
  const levels = new Map(floors.map(floor => [floor.name, floor]));
  const offsets = new Map();
  let size = 0;
  for (const floor of floors) {
    offsets.set(floor, size);
    size += floor.cells.length;
  }

  const links = new Map();
  for (const {lower, start, upper, end, type} of walkableTransitions(levels, transitions)) {
    const a = offsets.get(lower) + start;
    const b = offsets.get(upper) + end;
    for (const [from, to] of [[a, b], [b, a]]) {
      if (!links.has(from)) links.set(from, []);
      links.get(from).push({id: to, type});
    }
  }

  // Буферы принадлежат модели корпуса и используются последовательно между запросами.
  const parent = new Int32Array(size);
  const queue = new Int32Array(size);
  function floorOf(id) {
    return floors.find(floor => id >= offsets.get(floor) && id < offsets.get(floor) + floor.cells.length);
  }

  function restore(first, last) {
    const path = [last];
    while (path.at(-1) !== first) path.push(parent[path.at(-1)]);
    const segments = [];
    for (const id of path.reverse()) {
      const floor = floorOf(id);
      let segment = segments.at(-1);
      if (segment?.floor !== floor.name) {
        if (segment) segment.exit = links.get(parent[id]).find(edge => edge.id === id).type;
        segment = {floor: floor.name, points: []};
        segments.push(segment);
      }
      // На прямом участке линии достаточно оставить начало и конец.
      const point = floor.point(id - offsets.get(floor));
      const points = segment.points;
      const a = points.at(-2), b = points.at(-1);
      if (a && ((a[0] === b[0] && b[0] === point[0]) || (a[1] === b[1] && b[1] === point[1]))) {
        points.pop();
      }
      points.push(point);
    }
    return segments;
  }

  return function findRoute(from, to) {
    let floor = levels.get(from.floor);
    const destination = levels.get(to.floor);
    const first = offsets.get(floor) + floor.index(from.approach);
    const last = offsets.get(destination) + destination.index(to.approach);
    parent.fill(-1);
    parent[first] = first;
    queue[0] = first;
    let head = 0, tail = 1;
    function enqueue(id, previous) {
      if (parent[id] !== -1) return;
      parent[id] = previous;
      queue[tail++] = id;
    }
    while (head < tail && parent[last] === -1) {
      const id = queue[head++];
      let offset = offsets.get(floor);
      if (id < offset || id >= offset + floor.cells.length) {
        floor = floorOf(id);
        offset = offsets.get(floor);
      }
      for (const next of walkableNeighbors(floor, id - offset)) enqueue(offset + next, id);
      for (const edge of links.get(id) ?? []) enqueue(edge.id, id);
    }
    return parent[last] === -1 ? null : restore(first, last);
  };
}
