// Проверяем публикацию вместе с каталогом, сохранение исходника и откат при ошибке.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { complexId, importBuilding, resolveComplexId } from '../scripts/import-building.mjs';
import { Floor } from '../src/navigation/floor.mjs';
import { createRouteFinder } from '../src/navigation/route-finder.mjs';

test('выбор здания по ссылке или идентификатору без потери точности',()=>{
  const id = '70000000000000001';
  for (const value of [id,'https://2gis.ru/tula/geo/'+id,'https://tulsu.ru/schedule/map/?corpus='+id]) {
    assert.equal(complexId(value),id);
  }
  assert.throws(()=>complexId('https://2gis.ru/tula/firm/'+id));
});

test('ссылки из виджета этажей ведут к комплексу',async()=>{
  const full = 'https://2gis.ru/tula/firm/5067077861773810/?utm_source=floors-widget.api.2gis.ru&utm_term=5067185235966202';
  assert.equal(complexId(full),'5067185235966202');
  assert.equal(await resolveComplexId('https://go.2gis.com/Ob32F',async()=>Response.redirect(full,307)),complexId(full));
  await assert.rejects(resolveComplexId('https://go.2gis.com/expired',async()=>new Response(null,{status:404})),/не раскрылась/);
});

test('план организаций на этаже B1 публикуется только при наличии связной пары',async t=>{
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'indoor-import-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const geometry = {name:'B1',rooms:[{sublayer:'Floor',id:1,area:[[0,0,600,0,600,600,0,600]]}]};
  const entities = [120,420].map(x=>({text:'Магазин '+x,firmId:String(x),coordinates:[x,120],floorName:'B1',sublayer:'Anchor'}));
  const plan = {name:'Центр',floorGeometries:[geometry],entities};
  const options = {root,download:async()=>Response.json(plan)};
  const result = await importBuilding('123','',options);
  assert.equal(result.connected,1);
  const dir = path.join(root,result.id);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir,'plan.json'))),plan);
  const model = JSON.parse(await fs.readFile(path.join(dir,'report.json')));
  const route = createRouteFinder([new Floor(geometry,model.step)],model.transitions);
  assert.equal(route(...model.catalog)[0].floor,'B1');
  await assert.rejects(importBuilding('123','',options),/уже импортирован/);
  geometry.rooms.push({sublayer:'Technical_area',id:2,area:[[240,0,330,0,330,600,240,600]]});
  await assert.rejects(importBuilding('124','',options),/нет связного маршрута/);
  plan.entities=[];
  await assert.rejects(importBuilding('125','',options),/Менее двух/);
  assert.deepEqual(await fs.readdir(root),[result.id]);
});
