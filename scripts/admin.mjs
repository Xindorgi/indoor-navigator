// Локальная панель импорта. Сервер посетителей имеет доступ к результатам только для чтения.
import http from 'node:http';
import https from 'node:https';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import { importBuilding } from './import-building.mjs';
import { importReport } from './import-report.mjs';
import { readPlan } from '../src/navigation/read-plan.mjs';
import { auditPlan } from './connectivity.mjs';

import { openCatalog } from '../src/server/building-catalog.mjs';

const catalog = openCatalog();
const localHost = '127.0.0.1:8091';
const allowedHosts = new Set([localHost]);
if (process.env.NAVIGATOR_LAN_IP) allowedHosts.add(process.env.NAVIGATOR_LAN_IP+':8091');
const page = await fs.readFile(new URL('../web/admin.html',import.meta.url));
const loginPage = await fs.readFile(new URL('../web/login.html',import.meta.url));
const sessions = new Map();
const lifetime = 60*60*1000;
const cookie = 'indoor_admin';
const digest = value=>createHash('sha256').update(value).digest();
let failures=0, retryAt=0;
setInterval(()=>{
  for (const [key,session] of sessions) if(session.expires<=Date.now()) sessions.delete(key);
},60000).unref();
let importing = false;
const lanTls=Boolean(process.env.NAVIGATOR_LAN_IP);
const server=lanTls ? https.createServer({
  key:await fs.readFile('/run/lan-tls/key.pem'),
  cert:await fs.readFile('/run/lan-tls/cert.pem'),minVersion:'TLSv1.2'
}) : http.createServer();
const cookieFlags='; HttpOnly; SameSite=Strict; Path=/'+(lanTls?'; Secure':'');
server.on('request',async (req,res) => {
  function send(code,type,body) {
    res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
    res.end(body);
  }
  if (!allowedHosts.has(req.headers.host)) return send(403,'text/plain','Неизвестный адрес панели.');
  const origin = (lanTls?'https://':'http://')+req.headers.host;
  const key = req.headers.cookie?.match(/(?:^|;\s*)indoor_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
  const session = sessions.get(key);
  const active = session && session.expires>Date.now();
  if (req.method === 'GET' && req.url.split('?')[0] === '/') {
    return send(200,'text/html',active?page.toString().replace('__CSRF_TOKEN__',session.csrf):loginPage);
  }
  if (req.method==='POST' && (req.headers.origin!==origin || req.headers['content-type']!=='application/json')) {
    return send(403,'text/plain','Запрос отклонён.');
  }
  if(req.method==='POST' && req.url==='/login') {
    if(!process.env.ADMIN_LOGIN || !process.env.ADMIN_PASSWORD) return send(503,'text/plain','Задайте учётные данные в .env.');
    try {
      const chunks=[]; let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>4096)return send(413,'text/plain','Слишком длинный запрос.');chunks.push(chunk);}
      const {login,password}=JSON.parse(Buffer.concat(chunks));
      if(Date.now()>=retryAt){failures=0;retryAt=Date.now()+60000;}
      if(failures>=5)return send(429,'text/plain','Повторите вход через минуту.');
      if(typeof login!=='string'||typeof password!=='string'||!timingSafeEqual(digest(login),digest(process.env.ADMIN_LOGIN))||!timingSafeEqual(digest(password),digest(process.env.ADMIN_PASSWORD))){
        failures++;return send(401,'text/plain','Неверный логин или пароль.');
      }
      failures=0;
      sessions.delete(key);
      const token=randomBytes(32).toString('hex');
      sessions.set(token,{csrf:randomBytes(32).toString('hex'),expires:Date.now()+lifetime});
      res.setHeader('Set-Cookie',cookie+'='+token+cookieFlags+'; Max-Age=3600');
      return send(200,'text/plain','Вход выполнен.');
    } catch {return send(400,'text/plain','Некорректный запрос.');}
  }
  if(!active)return send(401,'text/plain','Войдите в панель.');
  if(req.method==='POST' && req.headers['x-csrf-token']!==session.csrf)return send(403,'text/plain','Обновите страницу.');
  if(req.method==='POST' && req.url==='/logout'){
    sessions.delete(key);
    res.setHeader('Set-Cookie',cookie+'='+cookieFlags+'; Max-Age=0');
    return send(200,'text/plain','Сессия завершена.');
  }
  if(req.method==='GET' && req.url==='/buildings'){
    const rows=catalog.db.prepare('SELECT id,name,address,floors,connected,pairs FROM active_buildings').all();
    return send(200,'application/json',JSON.stringify(rows.sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}))));
  }
  if(req.method==='GET' && req.url==='/trash')return send(200,'application/json',JSON.stringify(catalog.trash()));
  const edit=/^\/buildings\/([\w-]+)\/(rename|delete|restore|purge)$/.exec(req.url);
  if(req.method==='POST' && edit){
    try {
      const chunks=[]; let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>4096)return send(413,'text/plain','Слишком длинный запрос.');chunks.push(chunk);}
      const data=JSON.parse(Buffer.concat(chunks));
      if(edit[2]==='rename' && typeof data?.name!=='string')throw new Error('Введите название.');
      if(edit[2]==='restore')catalog.restore(edit[1]);
      else if(edit[2]==='purge')catalog.purge(edit[1]);
      else catalog.edit(edit[1],edit[2]==='delete'?null:data.name);
      return send(200,'text/plain','Сохранено.');
    } catch(error){return send(400,'text/plain',error.message);}
  }
  const saved = /^\/reports\/([\w-]+)$/.exec(req.url);
  if (req.method === 'GET' && saved) {
    try {
      const row=catalog.db.prepare('SELECT * FROM active_buildings WHERE id=?').get(saved[1]);
      if(!row)return send(404,'text/plain','Здание не найдено.');
      const file=row.id.startsWith('floors-')?row.directory+'/report.json':'build/'+row.id+'.json';
      const model=JSON.parse(await fs.readFile(file,'utf8'));
      const plan=readPlan(row.directory);
      const audit=row.connected===null ? auditPlan(row.directory,model,row.name) : {pairs:row.pairs,failed:row.pairs-row.connected};
      const report=importReport({...plan,name:row.source_name,address:row.address},model,audit);
      return send(200,'application/json',JSON.stringify(report));
    } catch (error) {
      return send(error.code==='ENOENT'?404:500,'text/plain','Не удалось открыть отчёт здания.');
    }
  }
  if (req.method !== 'POST' || req.url !== '/import') return send(404,'text/plain','Страница не найдена.');
  if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') {
    return send(403,'text/plain','Откройте локальную панель.');
  }
  if (importing) return send(409,'text/plain','Уже выполняется импорт.');
  importing = true;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size>4096) return send(413,'text/plain','Слишком длинный запрос.');
      chunks.push(chunk);
    }
    const {source,name} = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const result = await importBuilding(source,name,{catalog});
    send(201,'application/json',JSON.stringify(result));
  } catch (error) {
    send(400,'text/plain',error.message);
  } finally {
    importing = false;
  }
}).listen(8091,process.env.ADMIN_BIND || '127.0.0.1',()=>console.log('Панель добавления зданий: '+[...allowedHosts].join(', ')));
