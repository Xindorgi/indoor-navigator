// Правила движения по подготовленной сетке. Индексы ячеек локальны для этажа.
export function isWalkable(floor, index) {
  return floor.cells[index] === 0;
}

export function* walkableNeighbors(floor, index) {
  const column = index % floor.width;
  if (column > 0 && isWalkable(floor, index - 1)) yield index - 1;
  if (column + 1 < floor.width && isWalkable(floor, index + 1)) yield index + 1;
  if (isWalkable(floor, index - floor.width)) yield index - floor.width;
  if (isWalkable(floor, index + floor.width)) yield index + floor.width;
}

// Каждая пара площадок задаёт одну двустороннюю связь. Метка нужна для инструкции посетителю.
export function* walkableTransitions(levels, transitions) {
  for (const {from, to, point, endPoint = point, type} of transitions) {
    const lower = levels.get(from), upper = levels.get(to);
    const start = lower.index(point), end = upper.index(endPoint);
    if (isWalkable(lower, start) && isWalkable(upper, end)) {
      yield {lower, start, upper, end, type};
    }
  }
}
