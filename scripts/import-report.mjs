// Диагностика использует ту же сетку и те же точки площадок, что и маршрутизатор.
import { Floor } from '../src/navigation/floor.mjs';
import { landingPoint } from './navigation.mjs';

export function importReport(plan, model, audit) {
  const connected = audit.pairs - audit.failed;
  const levels = plan.floorGeometries.map(geometry => {
    const floor = new Floor(geometry, model.step);
    const issues = model.catalog.filter(r=>r.floor===floor.name && !r.approach)
      .map(r=>'Нет подхода к помещению «'+r.name+'»');
    const landings = new Set();
    for (const t of model.transitions) {
      if (t.from===floor.name) landings.add(t.type+':'+t.point);
      if (t.to===floor.name) landings.add(t.type+':'+(t.endPoint ?? t.point));
    }
    for (const e of plan.entities.filter(e=>e.floorName===floor.name)) {
      const type = e.text?.split('.')[0];
      if (type!=='Лифты' && type!=='Эскалаторы') continue;
      const point = landingPoint(floor,e.coordinates,type);
      const label = (type==='Лифты'?'Лифт':'Эскалатор')+' ('+e.coordinates.join(', ')+')';
      if (!point) issues.push(label+' — нет подхода к площадке');
      else if (!landings.has(type+':'+point)) issues.push(label+' — нет связанного межэтажного перехода');
    }
    return {floor:floor.name,issues};
  });
  return {sourceName:plan.name,address:plan.address,connected,pairs:audit.pairs,
    percent:audit.pairs ? 100*connected/audit.pairs : 0,levels};
}
