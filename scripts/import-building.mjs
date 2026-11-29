// Скачивает поэтажный план и публикует его вместе с подготовленной моделью одним переименованием.
import { openCatalog } from '../src/server/building-catalog.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from './navigation.mjs';
import { auditPlan } from './connectivity.mjs';
import { importReport } from './import-report.mjs';

export function complexId(input) {
  const value = String(input ?? '').trim();
  if (/^\d{1,20}$/.test(value)) return value;
  let url;
  try { url = new URL(value); } catch {}
  if (url?.protocol === 'https:') {
    if (url.hostname === 'tulsu.ru' && /^\d{1,20}$/.test(url.searchParams.get('corpus'))) {
      return url.searchParams.get('corpus');
    }
    if (['2gis.ru','www.2gis.ru','floors.api.2gis.ru'].includes(url.hostname)) {
      const match = url.pathname.match(/\/(?:geo|complexes)\/(\d{1,20})(?:\/|$)/);
      if (match) return match[1];
    }
  }
  throw new Error('В ссылке нет ID плана. Скопируйте ссылку из поэтажной схемы или введите ID комплекса.');
}

export async function resolveComplexId(input, download = fetch) {
  let value = String(input ?? '').trim();
  if (/^https:\/\/go\.2gis\.com\/[A-Za-z0-9_-]+\/?$/i.test(value)) {
    value = await expandSharedLink(value,download);
  }
  const firm = value.match(/^https:\/\/(?:www\.)?2gis\.ru\/([a-z0-9_-]+)\/firm\/(\d{1,20})(?:[/?#]|$)/i);
  if (!firm) return complexId(value);
  // Параметры виджета могут относиться к ранее открытому корпусу.
  const response = await download('https://2gis.ru/'+firm[1]+'/firm/'+firm[2],{redirect:'error',signal:AbortSignal.timeout(15000)});
  if (response.ok) {
    const html = await response.text();
    const address = html.match(new RegExp('"'+firm[2]+'":\\{"data":\\{"address":\\{[^{}]*?"building_id":"(\\d{1,20})"'));
    if (address) return address[1];
  }
  throw new Error('Не удалось определить здание по адресу организации. Вставьте ссылку на здание с /geo/ или ID плана.');
}

async function expandSharedLink(value,download) {
  const reply = await download(value,{redirect:'manual',signal:AbortSignal.timeout(10000)});
  const target = reply.headers.get('location');
  await reply.body?.cancel();
  if (reply.status < 300 || reply.status >= 400 || !target) {
    throw new Error('Короткая ссылка не раскрылась. Вставьте полный адрес из браузера.');
  }
  return target;
}

export async function importBuilding(input, title, {root = 'imports', download = fetch, catalog} = {}) {
  const owned = !catalog;
  catalog ??= openCatalog({root});
  try {
    return await prepareBuilding(input,title,root,download,catalog);
  } finally {
    if (owned) catalog.db.close();
  }
}

async function prepareBuilding(input,title,root,download,catalog) {
  const source = await resolveComplexId(input,download);
  if (catalog.hasSource(source)) throw new Error('Этот план уже импортирован.');
  const id = 'floors-' + source;
  const destination = path.join(root,id);
  if (await fs.stat(destination).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  })) throw new Error('Этот план уже импортирован.');

  const url = 'https://floors.api.2gis.ru/complexes/'+source+'?fields=floorGeometries,outdoors';
  const response = await download(url,{signal:AbortSignal.timeout(30000),redirect:'error'});
  if (!response.ok) throw new Error('Источник этажей вернул HTTP '+response.status+'. Проверьте ID комплекса и наличие плана.');
  const plan = await response.json();
  if (!plan?.floorGeometries?.length || !Array.isArray(plan.entities) ||
      !plan.floorGeometries.every(f=>f.rooms?.some(r=>r.sublayer==='Floor' && r.area?.some(ring=>ring.length>=6)))) {
    throw new Error('Для здания нет подходящей геометрии этажей.');
  }
  const name = title?.trim() || plan.name || id;
  if (typeof name !== 'string' || name.length>160) throw new Error('Название должно содержать до 160 символов.');
  await fs.mkdir(root,{recursive:true});
  const stage = await fs.mkdtemp(path.join(root,'.pending-'));
  try {
    const meta = {name,sourceId:source,importedAt:new Date().toISOString()};
    await fs.writeFile(path.join(stage,'building.json'),JSON.stringify(meta));
    await fs.writeFile(path.join(stage,'plan.json'),JSON.stringify(plan));
    const report = inspect(stage,30,{includeBusinesses:true});
    const available = report.catalog.filter(room=>room.approach).length;
    if (available < 2) throw new Error('Менее двух помещений с доступной точкой подхода. План не добавлен.');
    if (report.catalog.some(r=>typeof r.id!=='string' || !r.id) ||
        new Set(report.catalog.map(r=>r.id)).size !== report.catalog.length) {
      throw new Error('План содержит помещения без уникальных идентификаторов.');
    }
    const audit = auditPlan(stage,report,name);
    const connected = audit.pairs-audit.failed;
    if (!connected) throw new Error('Между целями нет связного маршрута.');
    const quality = importReport(plan,report,audit);
    await fs.writeFile(path.join(stage,'audit.json'),JSON.stringify(audit));
    await fs.writeFile(path.join(stage,'report.json'),JSON.stringify(report));
    catalog.publish(id,stage,destination,meta,plan,report,audit);
    return {id,name,floors:report.floors.length,targets:report.catalog.length,available,connected,pairs:audit.pairs,quality};
  } finally {
    await fs.rm(stage,{recursive:true,force:true});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { console.log(await importBuilding(process.argv[2],process.argv[3])); }
  catch (error) { console.error(error.message); process.exitCode=1; }
}
