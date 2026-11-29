// Маршрутизация по свободным ячейкам и переходам между этажами.
import http from 'node:http';
import fs from 'node:fs';
import { Floor, readPlan } from './navigation.mjs';
import { walkableNeighbors, walkableTransitions } from '../src/navigation/walkability.mjs';
const read = file => JSON.parse(fs.readFileSync(file));
const buildings = fs.readdirSync('data/buildings',{withFileTypes:true})
  .filter(entry=>entry.isDirectory()).map(({name:id})=>({
    id,name:read('data/buildings/'+id+'/building.json').name
  })).sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}));
let current;
function loadBuilding(id) {
  if (current?.id===id) return current;
  const plan = readPlan('data/buildings/'+id);
  const report = read('build/'+id+'.json');
  const floors = plan.floorGeometries.map(g => new Floor(g, report.step));
  const levels = new Map(floors.map(f=>[f.name,f]));
  const rooms = new Map(report.catalog.map(r=>[r.id,r]));
  let size = 0;
  for (const f of floors) { f.offset = size; size += f.cells.length; }
  const links = new Map();
  for (const {lower,start,upper,end,type} of walkableTransitions(levels, report.transitions)) {
    const first = lower.offset + start, second = upper.offset + end;
    for (const [x,y] of [[first,second],[second,first]]) {
      if (!links.has(x)) links.set(x,[]);
      links.get(x).push({id:y,type});
    }
  }
  const prev=new Int32Array(size), queue=new Int32Array(size);
  function route(a,b) {
    const start=levels.get(a.floor), end=levels.get(b.floor);
    const first=start.offset+start.index(a.approach), last=end.offset+end.index(b.approach);
    prev.fill(-1); prev[first]=first; queue[0]=first;
    let head=0,tail=1,f=start;
    function add(n,parent){if(prev[n]===-1){prev[n]=parent;queue[tail++]=n;}}
    while(head<tail && prev[last]===-1){
      const id=queue[head++];
      if(id<f.offset||id>=f.offset+f.cells.length) f=floors.find(g=>id>=g.offset&&id<g.offset+g.cells.length);
      const i=id-f.offset;
      for(const j of walkableNeighbors(f,i)) add(f.offset+j,id);
      for(const edge of links.get(id)??[]) add(edge.id,id);
    }
    if(prev[last]===-1) return null;
    const ids=[last]; while(ids.at(-1)!==first) ids.push(prev[ids.at(-1)]);
    const segments=[]; let previous;
    for(const id of ids.reverse()){
      const floor=floors.find(g=>id>=g.offset&&id<g.offset+g.cells.length);
      let s=segments.at(-1);
      if(s?.floor!==floor.name){
        if(s) s.exit=links.get(previous).find(e=>e.id===id).type;
        s={floor:floor.name,points:[]};segments.push(s);
      }
      const p=floor.point(id-floor.offset), line=s.points, x=line.at(-2), y=line.at(-1);
      if(x&&((x[0]===y[0]&&y[0]===p[0])||(x[1]===y[1]&&y[1]===p[1]))) line.pop();
      line.push(p);previous=id;
    }
    return segments;
  }
  current={id,rooms,route,map:JSON.stringify({floors:plan.floorGeometries,catalog:report.catalog})};
  return current;
}
const assets=new Map();
for (const [url,type] of Object.entries({
  '/':'text/html', '/app.js':'text/javascript', '/floor-map.js':'text/javascript', '/style.css':'text/css'
})) {
  const file=url==='/'?'index.html':url.slice(1);
  assets.set(url,{type,body:fs.readFileSync('web/'+file)});
}
assets.set('/api/buildings',{type:'application/json',body:JSON.stringify(buildings)});
http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');
  const send=(code,type,data)=>{res.writeHead(code,{'Content-Type':type+'; charset=utf-8'});res.end(data)};
  if(u.pathname==='/api/route'||u.pathname==='/api/map'){
    const id=u.searchParams.get('building')??'tulsu';
    if(!buildings.some(b=>b.id===id))return send(404,'application/json',JSON.stringify({error:'Корпус не найден.'}));
    const {rooms,route,map}=loadBuilding(id);
    if(u.pathname==='/api/map')return send(200,'application/json',map);
    const a=rooms.get(u.searchParams.get('from')),b=rooms.get(u.searchParams.get('to'));
    let error=!a||!b?'Выберите две аудитории из списка.':a===b?'Выбрана одна и та же аудитория.':!a.approach||!b.approach?'Вход в выбранное помещение пока не подтверждён.':'';
    const segments=error?null:route(a,b);
    if(!segments&&!error) error='Связный путь не найден.';
    return send(error?422:200,'application/json',JSON.stringify(error?{error}:{segments}));
  }
  const asset=assets.get(u.pathname);
  if(asset)return send(200,asset.type,asset.body);
  send(404,'text/plain','Не найдено');
}).listen(8080,'0.0.0.0');

