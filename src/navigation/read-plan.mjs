import fs from 'node:fs';
import path from 'node:path';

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
