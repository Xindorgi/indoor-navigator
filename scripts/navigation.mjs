// Импорт плана Floors и проверка пешеходной связности в локальных координатах здания.
import fs from 'node:fs';
import path from 'node:path';

function contains(ring, [x, y]) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, ay] = [ring[i], ring[i + 1]];
    const [bx, by] = [ring[j], ring[j + 1]];
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside;
  }
  return inside;
}

// Для объединённого исходника принадлежность помещений и подписей задаёт 2ГИС.
export function readPlan(dir) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir,'building.json')));
  const source = meta.source ? path.join(dir,'..',meta.source) : dir;
  const plan = JSON.parse(fs.readFileSync(path.join(source,'plan.json')));
  if (!meta.buildingId) return plan;
  const floorGeometries = [];
  for (const floor of plan.floorGeometries) {
    const rooms = floor.rooms.filter(room => room.buildingId === meta.buildingId);
    if (!rooms.length) continue;
    const outline = floor.rooms.filter(r => r.sublayer === 'Floor').flatMap(r => r.area.flat());
    const origin = [0,1].map(axis => Math.min(...outline.filter((_,i) => i%2 === axis)));
    floorGeometries.push({name:floor.name, rooms, origin});
  }
  return {floorGeometries, entities:plan.entities.filter(e => e.buildingId === meta.buildingId)};
}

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

function flood(floor, starts, value, visited, visit) {
  const queue = [];
  for (const n of starts) {
    if (floor.cells[n] === value && !visited[n]) { visited[n] = 1; queue.push(n); }
  }
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i];
    if (visit?.(n)) return true;
    for (const m of [n-1,n+1,n-floor.width,n+floor.width]) {
      if (floor.cells[m] === value && !visited[m]) { visited[m] = 1; queue.push(m); }
    }
  }
  return false;
}

export function access(floor, origin, publicCells) {
  const start = floor.index(origin);
  const room = floor.cells[start];
  if (room === 0) return publicCells[start] ? floor.point(start) : null;
  if (!(room > 0)) return null;
  let approach = null;
  flood(floor,[start],room,new Uint8Array(floor.cells.length), n => {
    for (const m of [n-1,n+1,n-floor.width,n+floor.width]) {
      if (publicCells[m]) { approach = floor.point(m); return true; }
    }
    return false;
  });
  return approach;
}

function nearest(floor, origin, publicCells) {
  let best = Infinity, result = null;
  for (let i = 0; i < publicCells.length; i++) {
    if (!publicCells[i]) continue;
    const point = floor.point(i);
    const distance = Math.hypot(point[0]-origin[0],point[1]-origin[1]);
    if (distance < best) { best = distance; result = point; }
  }
  return result;
}

// Дополнительная проверка различает изолированную геометрию и транзит через помещения.
function diagnose(floor, origin) {
  const start = floor.index(origin);
  if (floor.cells[start] < 0) return 'label-on-obstacle';
  const queue = [start], visited = new Uint8Array(floor.cells.length);
  visited[start] = 1;
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i];
    if (floor.public[n]) return 'requires-room-transit';
    for (const m of [n-1,n+1,n-floor.width,n+floor.width]) {
      if (floor.cells[m] >= 0 && !visited[m]) { visited[m] = 1; queue.push(m); }
    }
  }
  return 'disconnected-on-grid';
}

export function inspect(dir, step) {
  const read = name => JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
  const plan = readPlan(dir);
  const corrections = fs.existsSync(path.join(dir,'corrections.json')) ? read('corrections.json') : {};
  const floors = plan.floorGeometries.map(g => new Floor(g,step));
  const catalog = [], transitions = [], tests = [];
  for (const f of floors) {
    f.entities = plan.entities.filter(e => e.floorName === f.name);
    f.public = new Uint8Array(f.cells.length);
    f.sights = f.entities.filter(e => /^(Лестницы|Лифты)\./u.test(e.text));
    const starts = f.entities.filter(e => e.sublayer === 's_floorentrance' && e.text === 'Вход');
    // Контрольная точка для этого набора — вход первого этажа.
    if (f.name === '1') flood(f,starts.map(e=>f.index(e.coordinates)),0,f.public);
  }
  for (const f of floors) {
    const next = floors.find(g => Number(g.name) === Number(f.name)+1);
    if (!next) continue;
    for (const a of f.sights) {
      const b = next.sights.find(e => e.text.split('.')[0] === a.text.split('.')[0]
        && e.coordinates.every((v,i)=>v === a.coordinates[i]));
      if (b) transitions.push({a:f,b:next,point:a.coordinates,type:a.text.split('.')[0]});
    }
  }
  let changed;
  do {
    changed = false;
    for (const {a,b,point} of transitions) {
      for (const [from,to] of [[a,b],[b,a]]) {
        const dest = to.index(point);
        if (from.public[from.index(point)] && to.cells[dest] === 0 && !to.public[dest]) {
          flood(to,[dest],0,to.public); changed = true;
        }
      }
    }
  } while (changed);
  // Без отмеченного входа ищем подход из помещения в любой коридор.
  // При запросе маршрута сервер отдельно проверяет связность конкретной пары.
  if (!floors.some(f => f.public.includes(1))) {
    for (const f of floors) for (let i=0;i<f.cells.length;i++) f.public[i]=Number(f.cells[i]===0);
  }
  for (const f of floors) {
    for (const e of f.entities.filter(e=>e.sublayer === 'Cabinet_caption' || e.sublayer === 'Cabinet_caption_underground')) {
      const patch = corrections[e.id] ?? {};
      const rooms = f.rooms.filter(r=>r.area.some(ring=>contains(ring,e.coordinates))).map(r=>r.id);
      const origin = patch.inside ?? e.coordinates;
      let corridors = f.public;
      if (patch.corridor) {
        corridors = new Uint8Array(f.cells.length);
        flood(f,[f.index(patch.corridor)],0,corridors);
      }
      let point = access(f,origin,corridors), status = point ? 'reachable' : 'unresolved';
      const diagnostic = point ? undefined : diagnose(f,e.coordinates);
      if (patch.approach === 'approximate') {
        point = nearest(f,e.coordinates,f.public); status = point ? 'approximate' : 'unresolved';
      }
      if (patch.approach === 'unconfirmed') { point = null; status = 'unconfirmed'; }
      catalog.push({id:e.id,name:patch.name ?? e.text.replace(/\s+/g,' ').trim(),floor:f.name,
        description:patch.description,building:patch.building,label:e.coordinates,rooms,approach:point,status,diagnostic});
    }
  }
  // Для контрольных пар проверяем проход по коридору между реальными точками подхода.
  const find = name => catalog.find(e=>e.name === name);
  const source = find('9-102');
  if (source?.approach) {
    const first = floors.find(f=>f.name === source.floor);
    const local = new Uint8Array(first.cells.length);
    flood(first,[first.index(source.approach)],0,local);
    const same = find('9-110'), upper = find('9-202');
    tests.push({route:'9-102 → 9-110',passed:!!(same?.approach && local[first.index(same.approach)])});
    const link = transitions.find(t=>t.a === first && t.b.name === upper?.floor && t.type === 'Лестницы'
      && t.point[0] === 2076 && t.point[1] === 25669);
    const upstairs = link && new Uint8Array(link.b.cells.length);
    if (link) flood(link.b,[link.b.index(link.point)],0,upstairs);
    tests.push({route:'9-102 → лестница → 9-202',passed:!!(link && local[first.index(link.point)]
      && upper.approach && upstairs[link.b.index(upper.approach)])});
  }
  return {step,floors:floors.map(f=>f.name),catalog,tests,transitions:transitions.map(t=>({
    from:t.a.name,to:t.b.name,type:t.type,point:t.point,source:'coordinate-match'}))};
}
