// Проверяем публикацию вместе с каталогом, сохранение исходника и откат при ошибке.
import { openCatalog } from '../src/server/building-catalog.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { complexId, importBuilding, resolveComplexId } from '../scripts/import-building.mjs';
import { Floor } from '../src/navigation/floor.mjs';
import { createRouteFinder } from '../src/navigation/route-finder.mjs';

test('правки каталога сохраняются после переиндексации встроенных зданий',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'indoor-edits-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const options={root,file:path.join(root,'test.sqlite')};
  const first=openCatalog(options);
  try {
    assert.throws(()=>first.edit('tulsu','  '),/название/);
    first.edit('tulsu','Новое название');
    first.edit('5067185235955034',null);
  } finally {first.db.close();}
  const second=openCatalog(options);
  try {
    const lookup=second.db.prepare('SELECT name FROM active_buildings WHERE id=?');
    assert.equal(lookup.get('tulsu').name,'Новое название');
    assert.equal(lookup.get('5067185235955034'),undefined);
    assert.ok(second.hasSource('5067185235955034'));
    second.purge('5067185235955034');
  } finally {second.db.close();}
  const third=openCatalog(options);
  try {
    assert.deepEqual(third.trash(),[]);
    assert.equal(third.hasSource('5067185235955034'),false);
    assert.throws(()=>third.restore('5067185235955034'),/нет в корзине/);
  } finally {third.db.close();}
});

test('выбор здания по ссылке или идентификатору без потери точности',()=>{
  const id = '70000000000000001';
  for (const value of [id,'https://2gis.ru/tula/geo/'+id,'https://tulsu.ru/schedule/map/?corpus='+id]) {
    assert.equal(complexId(value),id);
  }
  assert.throws(()=>complexId('https://2gis.ru/tula/firm/'+id));
});

test('ссылки из виджета этажей ведут к комплексу',async()=>{
  const full = 'https://2gis.ru/tula/firm/5067077861773810/?utm_source=floors-widget.api.2gis.ru&utm_term=5067185235966202';
  const download = async url=>url.startsWith('https://go.') ? Response.redirect(full,307)
    : new Response('{"5067077861773810":{"data":{"address":{"building_id":"5067185235951618"}}}}');
  for (const url of [full,'https://go.2gis.com/Ob32F']) {
    assert.equal(await resolveComplexId(url,download),'5067185235951618');
  }
  await assert.rejects(resolveComplexId(full,async()=>new Response('{}')),/определить здание/);
  await assert.rejects(resolveComplexId('https://go.2gis.com/expired',async()=>new Response(null,{status:404})),/не раскрылась/);
});

test('план организаций на этаже B1 публикуется только при наличии связной пары',async t=>{
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'indoor-import-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const geometry = {name:'B1',rooms:[{sublayer:'Floor',id:1,area:[[0,0,600,0,600,600,0,600]]}]};
  const entities = [120,420].map(x=>({text:'Магазин '+x,firmId:String(x),coordinates:[x,120],floorName:'B1',sublayer:'Anchor'}));
  const plan = {id:'999',name:'Центр',floorGeometries:[geometry],entities};
  const catalog = openCatalog({file:':memory:',root});
  t.after(()=>catalog.db.close());
  assert.ok(catalog.hasSource('5067185235966202'));
  const options = {catalog,root,download:async()=>Response.json(plan)};
  const result = await importBuilding('123','',options);
  assert.equal(result.connected,1);
  const dir = path.join(root,result.id);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir,'plan.json'))),plan);
  const model = JSON.parse(await fs.readFile(path.join(dir,'report.json')));
  const route = createRouteFinder([new Floor(geometry,model.step)],model.transitions);
  assert.equal(route(...model.catalog)[0].floor,'B1');
  await assert.rejects(importBuilding('123','',options),/уже импортирован/);
  await assert.rejects(importBuilding('999','',options),/уже импортирован/);
  await assert.rejects(importBuilding('777','',options),/уже импортирован/);
  delete plan.id;
  geometry.rooms.push({sublayer:'Technical_area',id:2,area:[[240,0,330,0,330,600,240,600]]});
  await assert.rejects(importBuilding('124','',options),/нет связного маршрута/);
  plan.entities=[];
  await assert.rejects(importBuilding('125','',options),/Менее двух/);
  assert.deepEqual(await fs.readdir(root),[result.id]);
  const row = catalog.db.prepare('SELECT * FROM buildings WHERE id=?').get(result.id);
  assert.equal(row.source_id,'123');
  assert.equal(row.building_id,'999');
  assert.equal(row.connected,1);
  assert.ok(row.imported_at);
  assert.equal(catalog.hasSource('125'),false);
  const restored = openCatalog({file:':memory:',root});
  try {
    assert.deepEqual(restored.db.prepare('SELECT * FROM buildings WHERE id=?').get(result.id),row);
    restored.edit(result.id,'Новое название');
    restored.edit(result.id,null);
    assert.equal(restored.trash()[0].name,'Новое название');
    restored.restore(result.id);
    assert.equal(restored.db.prepare('SELECT name FROM active_buildings WHERE id=?').get(result.id).name,'Новое название');
    assert.throws(()=>restored.purge(result.id),/нет в корзине/);
    restored.edit(result.id,null);
    restored.purge(result.id);
    assert.deepEqual(restored.trash(),[]);
    assert.equal(restored.hasSource('999'),false);
    assert.deepEqual(await fs.readdir(root),[]);
  } finally {restored.db.close();}
});
