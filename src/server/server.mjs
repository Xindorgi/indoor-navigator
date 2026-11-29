// Загрузка моделей корпусов и HTTP-интерфейс навигатора.
import http from 'node:http';
import fs from 'node:fs';
import { cachedLoader } from './model-cache.mjs';
import { Floor } from '../navigation/floor.mjs';
import { readPlan } from '../navigation/read-plan.mjs';
import { createRouteFinder } from '../navigation/route-finder.mjs';
const read = file => JSON.parse(fs.readFileSync(file));
const buildings = fs.readdirSync('data/buildings',{withFileTypes:true})
  .filter(entry=>entry.isDirectory()).map(({name:id})=>({
    id,name:read('data/buildings/'+id+'/building.json').name
  })).sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}));
const loadBuilding = cachedLoader(id => {
  const plan = readPlan('data/buildings/'+id);
  const report = read('build/'+id+'.json');
  const floors = plan.floorGeometries.map(g => new Floor(g, report.step));
  const rooms = new Map(report.catalog.map(r=>[r.id,r]));
  const route = createRouteFinder(floors, report.transitions);
  return {id,rooms,route,map:JSON.stringify({floors:plan.floorGeometries,catalog:report.catalog})};
}, Number(process.env.MODEL_CACHE_SIZE ?? 1));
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

