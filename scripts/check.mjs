// Подготовка каталогов и общие проверки исходных планов.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { inspect } from './navigation.mjs';

const root = path.resolve('data/buildings');
const output = path.resolve('build');
fs.mkdirSync(output,{recursive:true});
for (const entry of fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory())) {
  const dir = path.join(root,entry.name);
  const report = inspect(dir,30);
  const coarse = inspect(dir,60);
  const statuses = r => r.catalog.map(({id,status})=>[id,status]);
  assert.ok(report.catalog.length>1);
  const differences=statuses(report).filter(([id,status],i)=>id!==coarse.catalog[i]?.id||status!==coarse.catalog[i].status);
  if(differences.length)console.log('Различия на сетках 30 и 60:',differences.length);
  assert.equal(new Set(report.catalog.map(e=>e.id)).size,report.catalog.length);
  fs.writeFileSync(path.join(output,entry.name+'.json'),JSON.stringify(report,null,2)+'\n');
  console.log(entry.name,report.floors.length,'уровней;',report.catalog.length,'целей');
  for (const e of report.catalog.filter(e=>e.status !== 'reachable')) console.log(e.name,e.status,e.approach);

}
