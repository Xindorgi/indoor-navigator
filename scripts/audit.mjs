// Проверяем пары по связным компонентам того же графа, по которому строит путь сервер.
import fs from 'node:fs';
import { inspect } from './navigation.mjs';
import { auditPlan } from './connectivity.mjs';
const read = file => JSON.parse(fs.readFileSync(file));
const results = [];
for (const id of fs.readdirSync('data/buildings')) {
  const dir = 'data/buildings/' + id;
  const model = inspect(dir, 30);
  const result = auditPlan(dir,model,read(dir+'/building.json').name);
  results.push(result);
  console.log(result.building,result.total,result.failed,result.groups.map(group=>group.length),JSON.stringify(result.exceptions));
}
fs.mkdirSync('build',{recursive:true});
fs.writeFileSync('build/route-audit.json',JSON.stringify(results,null,2)+'\n');
