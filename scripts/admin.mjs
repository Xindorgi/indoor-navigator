// Локальная панель импорта. Сервер посетителей имеет доступ к результатам только для чтения.
import http from 'node:http';
import fs from 'node:fs/promises';
import { importBuilding } from './import-building.mjs';
import { importReport } from './import-report.mjs';

const origin = 'http://127.0.0.1:8091';
const page = await fs.readFile(new URL('../web/admin.html',import.meta.url));
let importing = false;
http.createServer(async (req,res) => {
  function send(code,type,body) {
    res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});
    res.end(body);
  }
  if (req.headers.host !== '127.0.0.1:8091') return send(403,'text/plain','Откройте '+origin);
  if (req.method === 'GET' && req.url.split('?')[0] === '/') return send(200,'text/html',page);
  const saved = /^\/reports\/(floors-\d{1,20})$/.exec(req.url);
  if (req.method === 'GET' && saved) {
    try {
      const files = await Promise.all(['plan','report','audit'].map(async key =>
        JSON.parse(await fs.readFile('imports/'+saved[1]+'/'+key+'.json','utf8'))));
      return send(200,'application/json',JSON.stringify(importReport(...files)));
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
    const result = await importBuilding(source,name);
    send(201,'application/json',JSON.stringify(result));
  } catch (error) {
    send(400,'text/plain',error.message);
  } finally {
    importing = false;
  }
}).listen(8091,process.env.ADMIN_BIND || '127.0.0.1',()=>console.log('Панель добавления зданий: '+origin));
