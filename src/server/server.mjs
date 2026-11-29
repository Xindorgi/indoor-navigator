// Загрузка моделей корпусов и HTTP-интерфейс навигатора.
import { openCatalog } from './building-catalog.mjs';
import http from 'node:http';
import fs from 'node:fs';
import { cachedLoader } from './model-cache.mjs';
import { Floor } from '../navigation/floor.mjs';
import { readPlan } from '../navigation/read-plan.mjs';
import { createRouteFinder } from '../navigation/route-finder.mjs';
const read = file => JSON.parse(fs.readFileSync(file));
const {db} = openCatalog();
const list = db.prepare('SELECT id,name FROM active_buildings');
const lookup = db.prepare('SELECT a.directory,b.imported_at FROM active_buildings a JOIN buildings b ON b.id=a.id WHERE a.id=?');
const loadBuilding = cachedLoader(key => {
  const [id] = key.split('|');
  const imported = id.startsWith('floors-');
  const plan = readPlan((imported?'imports/':'data/buildings/')+id);
  const report = read(imported ? 'imports/'+id+'/report.json' : 'build/'+id+'.json');
  const floors = plan.floorGeometries.map(g => new Floor(g, report.step));
  const rooms = new Map(report.catalog.map(r=>[r.id,r]));
  const route = createRouteFinder(floors, report.transitions);
  return {id,rooms,route,map:JSON.stringify({floors:plan.floorGeometries,catalog:report.catalog})};
}, Number(process.env.MODEL_CACHE_SIZE ?? 3));
const assets=new Map();
for (const [url,type] of Object.entries({
  '/':'text/html', '/app.js':'text/javascript', '/floor-map.js':'text/javascript', '/style.css':'text/css'
})) {
  const file=url==='/'?'index.html':url.slice(1);
  assets.set(url,{type,body:fs.readFileSync('web/'+file)});
}
http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');
  const send=(code,type,data)=>{res.writeHead(code,{'Content-Type':type+'; charset=utf-8'});res.end(data)};
  const lan=process.env.NAVIGATOR_LAN_IP;
  const onLan=Boolean(lan && req.headers.host===lan+':8081');
  const guest=onLan && process.env.DEMO_MODE==='1';
  if (guest && u.pathname==='/'){
    const page=assets.get('/');
    return send(200,page.type,page.body.toString().replace(/<a class="admin-link"[^>]*>[^<]*<\/a>/,''));
  }
  if (u.pathname==='/admin') {
    const host=onLan ? lan : '127.0.0.1';
    if(guest)return send(403,'text/plain','Администрирование доступно на ноутбуке.');
    res.writeHead(302,{Location:(process.env.ADMIN_TLS==='1'?'https://':'http://')+host+':8091/','Cache-Control':'no-store'});
    return res.end();
  }
  if(u.pathname==='/api/buildings'){
    const listed=list.all().sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}));
    return send(200,'application/json',JSON.stringify(listed));
  }
  if(u.pathname==='/api/route'||u.pathname==='/api/map'){
    const id=u.searchParams.get('building')??'tulsu';
    const row=lookup.get(id);
    if(!row)return send(404,'application/json',JSON.stringify({error:'Здание не найдено.'}));
    let model;
    try {model=loadBuilding(id+'|'+(row.imported_at??''));}
    catch(error){return send(error.code==='ENOENT'?404:500,'application/json',JSON.stringify({error:'Не удалось загрузить план здания.'}));}
    const {rooms,route,map}=model;
    if(u.pathname==='/api/map')return send(200,'application/json',map);
    const a=rooms.get(u.searchParams.get('from')),b=rooms.get(u.searchParams.get('to'));
    let error=!a||!b?'Выберите два объекта из списка.':a===b?'Выбран один и тот же объект.':!a.approach||!b.approach?'Вход в выбранное помещение пока не подтверждён.':'';
    const segments=error?null:route(a,b);
    if(!segments&&!error) error='Связный путь не найден.';
    return send(error?422:200,'application/json',JSON.stringify(error?{error}:{segments}));
  }
  const asset=assets.get(u.pathname);
  if(asset)return send(200,asset.type,asset.body);
  send(404,'text/plain','Не найдено');
}).listen(8080,'0.0.0.0');

