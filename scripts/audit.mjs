// Проверяем пары по связным компонентам того же графа, по которому строит путь сервер.
import fs from 'node:fs';
import { Floor } from '../src/navigation/floor.mjs';
import { readPlan } from '../src/navigation/read-plan.mjs';
import { access, inspect } from './navigation.mjs';
import { isWalkable, walkableNeighbors, walkableTransitions } from '../src/navigation/walkability.mjs';

const read = file => JSON.parse(fs.readFileSync(file));
const pairs = n => n * (n - 1) / 2;
const results = [];
for (const id of fs.readdirSync('data/buildings')) {
  const dir = 'data/buildings/' + id;
  const model = inspect(dir, 30);
  const floors = new Map(readPlan(dir).floorGeometries.map(g => [g.name,new Floor(g,30)]));
  const parent = [0];
  function root(n) {
    while (parent[n] !== n) n = parent[n];
    return n;
  }
  // Сначала нумеруем коридоры на этажах, затем объединяем их через лестницы и лифты.
  for (const f of floors.values()) {
    f.group = new Int32Array(f.cells.length);
    const queue = new Int32Array(f.cells.length);
    for (let i=0;i<f.cells.length;i++) {
      if (!isWalkable(f,i) || f.group[i]) continue;
      const group = parent.length;
      parent.push(group);
      f.group[i]=group; queue[0]=i;
      let end=1;
      for(let j=0;j<end;j++) {
        const n=queue[j];
        for(const m of walkableNeighbors(f,n)) {
          if(!f.group[m]) { f.group[m]=group; queue[end++]=m; }
        }
      }
    }
  }
  for(const {lower,start,upper,end} of walkableTransitions(floors,model.transitions)) {
    parent[root(lower.group[start])]=root(upper.group[end]);
  }
  const groups=new Map();
  const missing=[];
  for(const r of model.catalog) {
    const f=floors.get(r.floor);
    const g=r.approach && root(f.group[f.index(r.approach)]);
    if(!g){missing.push(r);continue}
    if(!groups.has(g))groups.set(g,[]);
    groups.get(g).push(r);
  }
  const sorted=[...groups].sort((a,b)=>b[1].length-a[1].length);
  const main=sorted[0][0], suggestions=[];
  for(const f of floors.values())f.main=Uint8Array.from(f.group,n=>Boolean(n && root(n)===main));
  const exceptions=[...missing,...sorted.slice(1).flatMap(([,rooms])=>rooms)];
  for(const r of exceptions) {
    const f=floors.get(r.floor);
    const alternative=access(f,r.label,f.main);
    suggestions.push({name:r.name,id:r.id,floor:r.floor,roomIds:r.rooms,diagnostic:r.diagnostic,
      original:r.approach,alternative});
  }
  const failed=pairs(model.catalog.length)-sorted.reduce((sum,[,rooms])=>sum+pairs(rooms.length),0);
  const result={building:read(dir+'/building.json').name,total:model.catalog.length,pairs:pairs(model.catalog.length),
    failed,groups:sorted.map(([,rooms])=>rooms.map(r=>r.name)),missing:missing.map(r=>r.name),exceptions:suggestions};
  results.push(result);
  console.log(result.building,result.total,result.failed,sorted.map(([,r])=>r.length),JSON.stringify(suggestions));
}
fs.mkdirSync('build',{recursive:true});
fs.writeFileSync('build/route-audit.json',JSON.stringify(results,null,2)+'\n');
