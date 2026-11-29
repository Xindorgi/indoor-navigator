// Модель этажа и растеризация геометрии в сетку проходимости.
export class Floor {
  constructor(geometry, step) {
    this.name = geometry.name;
    this.step = step;
    const outlines = geometry.rooms.filter(room => room.sublayer === 'Floor').flatMap(room => room.area);
    const coords = outlines.flat();
    const xs = coords.filter((_, i) => i % 2 === 0);
    const ys = coords.filter((_, i) => i % 2 === 1);
    // Сохраняем выравнивание проверенной сетки при выделении корпуса из общего плана.
    this.x = (geometry.origin?.[0] ?? Math.min(...xs)) - 2 * step;
    this.y = (geometry.origin?.[1] ?? Math.min(...ys)) - 2 * step;
    this.width = Math.ceil((Math.max(...xs) - this.x) / step) + 3;
    this.height = Math.ceil((Math.max(...ys) - this.y) / step) + 3;
    this.cells = new Int32Array(this.width * this.height).fill(-1);
    this.rooms = geometry.rooms.filter(room => room.sublayer !== 'Floor');
    for (const ring of outlines) this.paint(ring, 0);
    // В пересечении двух помещений принадлежность определяется отдельно для каждой цели.
    for (const room of this.rooms) for (const ring of room.area) this.paint(ring, room.id);
    for (const room of geometry.rooms) {
      for (const field of ['wallTop', 'windowTop', 'windowWallTop']) {
        for (const ring of room[field] ?? []) this.paint(ring, -1);
      }
    }
  }

  index([x, y]) {
    return Math.floor((y - this.y) / this.step) * this.width + Math.floor((x - this.x) / this.step);
  }

  point(index) {
    return [this.x + (index % this.width + 0.5) * this.step,
      this.y + (Math.floor(index / this.width) + 0.5) * this.step];
  }

  paint(ring, value) {
    if (!ring.length) return;
    const ys = ring.filter((_, i) => i % 2);
    const start = Math.max(0, Math.floor((Math.min(...ys) - this.y) / this.step));
    const end = Math.min(this.height, Math.ceil((Math.max(...ys) - this.y) / this.step));
    for (let row = start; row < end; row++) {
      const y = this.y + (row + 0.5) * this.step;
      const crossings = [];
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        if ((ring[i+1] > y) !== (ring[j+1] > y)) {
          crossings.push(ring[i] + (y-ring[i+1]) * (ring[j]-ring[i]) / (ring[j+1]-ring[i+1]));
        }
      }
      crossings.sort((a,b) => a-b);
      const column = x => Math.max(0, Math.min(this.width, Math.ceil((x-this.x)/this.step-0.5)));
      for (let i = 1; i < crossings.length; i += 2) {
        this.cells.fill(value, row*this.width+column(crossings[i-1]), row*this.width+column(crossings[i]));
      }
    }
    // Учитываем также тонкие стены, не попавшие в центры ячеек.
    if (value === -1) {
      for (let i = 0, j = ring.length-2; i < ring.length; j = i, i += 2) {
        const dx = ring[i]-ring[j], dy = ring[i+1]-ring[j+1];
        const steps = Math.max(1, Math.ceil(Math.hypot(dx,dy) * 10 / this.step));
        for (let n = 0; n <= steps; n++) this.cells[this.index([ring[j]+dx*n/steps,ring[j+1]+dy*n/steps])] = -1;
      }
    }
  }
}
