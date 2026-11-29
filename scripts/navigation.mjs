// Импорт плана Floors и проверка пешеходной связности в локальных координатах здания.
import fs from 'node:fs';
import path from 'node:path';
import { Floor } from '../src/navigation/floor.mjs';
import { readPlan } from '../src/navigation/read-plan.mjs';

function contains(ring, [x, y]) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, ay] = [ring[i], ring[i + 1]];
    const [bx, by] = [ring[j], ring[j + 1]];
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside;
  }
  return inside;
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

export function inspect(dir, step, { includeBusinesses = false } = {}) {
  const read = name => JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
  const plan = readPlan(dir);
  const corrections = fs.existsSync(path.join(dir,'corrections.json')) ? read('corrections.json') : {};
  const floors = plan.floorGeometries.map(g => new Floor(g,step));
  const catalog = [], transitions = [];
  for (const f of floors) {
    f.entities = plan.entities.filter(e => e.floorName === f.name);
    f.public = new Uint8Array(f.cells.length);
    f.sights = f.entities.filter(e => /^(Лестницы|Лифты|Эскалаторы)\./u.test(e.text));
    const starts = f.entities.filter(e => e.sublayer === 's_floorentrance' && e.text === 'Вход');
    // Контрольная точка для этого набора — вход первого этажа.
    if (f.name === '1') flood(f,starts.map(e=>f.index(e.coordinates)),0,f.public);
  }
  for (const f of floors) {
    const next = floors.find(g => Number(g.name) === Number(f.name)+1);
    if (!next) continue;
    for (const a of f.sights) {
      const type = a.text.split('.')[0];
      let b;
      if (type === 'Эскалаторы') {
        if (a.humanReadableIconId !== 'escalator_up') continue;
        const ups = f.sights.filter(e=>e.humanReadableIconId==='escalator_up');
        const downs = next.sights.filter(e=>e.humanReadableIconId==='escalator_down');
        b = nearestLanding(a,downs);
        if (!b || nearestLanding(b,ups)!==a) continue;
      } else b = next.sights.find(e => e.text.split('.')[0] === type
        && e.coordinates.every((v,i)=>v === a.coordinates[i]));
      if (!b) continue;
      const point = landingPoint(f,a.coordinates,type);
      const endPoint = landingPoint(next,b.coordinates,type);
      if (point && endPoint) transitions.push({a:f,b:next,point,endPoint,type});
    }
  }
  let changed;
  do {
    changed = false;
    for (const {a,b,point,endPoint} of transitions) {
      for (const [from,to,start,end] of [[a,b,point,endPoint],[b,a,endPoint,point]]) {
        const dest = to.index(end);
        if (from.public[from.index(start)] && to.cells[dest] === 0 && !to.public[dest]) {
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
    const destinations = f.entities.filter(e=>e.sublayer === 'Cabinet_caption' || e.sublayer === 'Cabinet_caption_underground');
    if (includeBusinesses) {
      // У организации может быть несколько филиалов или подписей на разных этажах.
      f.entities.forEach((e, index) => {
        if (e.sublayer === 'Anchor' && e.firmId && e.text?.trim()) {
          destinations.push({...e, id: `firm-${f.name}-${index}`});
        }
      });
    }
    for (const e of destinations) {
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
  return {step,floors:floors.map(f=>f.name),catalog,transitions:transitions.map(t=>({
    from:t.a.name,to:t.b.name,type:t.type,point:t.point,endPoint:t.endPoint,
    source:t.type==='Эскалаторы'?'paired-landings':'coordinate-match'}))};
}

// У наклонного пролёта площадки смещены. Предел в координатах Floors
// покрывает пролёты Гостиного двора (до 3471), исключая соседние группы.
function nearestLanding(entity, candidates) {
  let best, distance = 4000;
  for (const candidate of candidates) {
    const d = Math.hypot(...candidate.coordinates.map((v,i)=>v-entity.coordinates[i]));
    if (d < distance) { best = candidate; distance = d; }
    else if (d === distance) best = undefined;
  }
  return best;
}

export function landingPoint(floor, point, type) {
  if (floor.cells[floor.index(point)]===0) return point;
  if (type!=='Лифты' || !floor.rooms.some(r=>r.id===floor.cells[floor.index(point)] && r.sublayer==='Atrium')) return null;
  // Значок на границе атриума привязываем только к соседней ячейке коридора.
  let best, distance = 2*floor.step;
  for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]) {
    const index = floor.index([point[0]+dx*floor.step,point[1]+dy*floor.step]);
    if (floor.cells[index]!==0) continue;
    const candidate = floor.point(index);
    const d = Math.hypot(candidate[0]-point[0],candidate[1]-point[1]);
    if (d<distance) {best=candidate; distance=d;}
  }
  return best;
}
