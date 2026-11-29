// Запуск в отдельном контейнере: исходный plan.json открывается только для чтения.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const source=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
const work=await fs.mkdtemp(path.join(os.tmpdir(),'navigator-reimport-'));
let server,catalog;
try {
  for(const dir of ['data/buildings','build','scripts','src','web']){
    await fs.cp(dir,path.join(work,dir),{recursive:true});
  }
  const moduleUrl=file=>pathToFileURL(path.join(work,file)).href;
  const {importBuilding}=await import(moduleUrl('scripts/import-building.mjs'));
  const {openCatalog}=await import(moduleUrl('src/server/building-catalog.mjs'));
  const root=path.join(work,'imports');
  catalog=openCatalog({root});
  const options={root,catalog,download:async()=>Response.json(source)};
  const add=()=>importBuilding(String(source.id),'Тестовая копия',options);
  const first=await add();
  server=spawn(process.execPath,['src/server/server.mjs'],{cwd:work,stdio:'inherit'});
  const api='http://127.0.0.1:8080/api/';
  for(let n=0;n<100;n++){
    if(server.exitCode!==null)throw new Error('Тестовый сервер завершился');
    try {await fetch(api+'buildings');break;}catch{await delay(100);}
  }
  const mapUrl=api+'map?building='+first.id;
  const map=await (await fetch(mapUrl)).json();
  const object=name=>map.catalog.find(item=>item.name===name).id;
  const routeUrl=api+'route?'+new URLSearchParams({building:first.id,from:object('Хватайка'),to:object('Velvet season')});
  const before=await (await fetch(routeUrl)).json();
  assert.deepEqual(before.segments.map(s=>s.floor),['1','2']);
  catalog.edit(first.id,null);
  catalog.purge(first.id);
  assert.deepEqual(await fs.readdir(root),[]);
  assert.equal(catalog.hasSource(String(source.id)),false);
  for(const url of [mapUrl,routeUrl])assert.equal((await fetch(url)).status,404);
  const second=await add();
  assert.equal(second.id,first.id);
  assert.deepEqual(await (await fetch(mapUrl)).json(),map);
  assert.deepEqual(await (await fetch(routeUrl)).json(),before);
  await assert.rejects(add(),/уже импортирован/);
  console.log('Повторный импорт проверен:',second.id,'· Хватайка → Velvet season');
} finally {
  if(server && server.exitCode===null){const stopped=once(server,'exit');server.kill();await stopped;}
  catalog?.db.close();
  await fs.rm(work,{recursive:true,force:true});
}
