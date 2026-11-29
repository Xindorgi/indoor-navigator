// Проверка локальных планов, контрольных маршрутов и пользовательских уточнений.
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
  for (const r of [report,coarse]) for (const test of r.tests) assert.ok(test.passed,test.route);
  if (entry.name === 'tulsu') {
    assert.equal(report.tests.length,2);
    assert.equal(report.catalog.length,370);
    const aboveGround=r=>r.catalog.filter(e=>e.floor!=='0').map(({id,status})=>[id,status]);
    assert.deepEqual(aboveGround(report),aboveGround(coarse));
    const subject = name => report.catalog.find(e=>e.name === name);
    assert.equal(subject('Гл.-103').status,'approximate');
    for (const name of ['Гл.-024','Гл.-029','Гл.-135','Гл.-126','Гл.-135а','9-114','Универсальный читательный зал','9-312']) {
      assert.equal(subject(name).status,'approximate',name);
    }
    assert.equal(subject('Гл.-425').building,'Главный корпус');
    for (const name of ['9-602','9-604']) assert.match(subject(name).description,/служба технической поддержки/);
  }
  fs.writeFileSync(path.join(output,entry.name+'.json'),JSON.stringify(report,null,2)+'\n');
  console.log(entry.name,report.floors.length,'уровней;',report.catalog.length,'целей');
  for (const e of report.catalog.filter(e=>e.status !== 'reachable')) console.log(e.name,e.status,e.approach);
  for (const t of report.tests) console.log(t.route,'OK');
}
