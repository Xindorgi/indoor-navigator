// Запуск внутри отдельного контейнера: каждый цикл получает новый серверный процесс.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import os from 'node:os';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = 'http://127.0.0.1:8080/api/';
const routes = [
  ['9-102 → 9-202','tulsu','70030076593952879','70030076593955430'],
  ['4-108 → 4-205','5067185235966125','70030076663902509','70030076663948799']
];
const samples = new Map();
function record(key,value) {
  if (!samples.has(key)) samples.set(key,[]);
  samples.get(key).push(value);
}
async function measure([label,building,from,to], mode,capacity) {
  const url = base+'route?'+new URLSearchParams({building,from,to});
  const start = performance.now();
  const response = await fetch(url);
  const body = await response.text();
  const ms = performance.now()-start;
  assert.equal(response.status,200);
  assert.deepEqual(JSON.parse(body).segments.map(s=>s.floor),['1','2']);
  record(capacity+' | '+label+' | '+mode,ms);
}
async function run(cycle,capacity) {
  const server = spawn(process.execPath,['src/server/server.mjs'],{
    stdio:'inherit',env:{...process.env,MODEL_CACHE_SIZE:String(capacity)}
  });
  const closed = once(server,'close');
  try {
    for (let i=0;i<100;i++) {
      try {
        const response=await fetch(base+'buildings');
        await response.json();
        if (response.ok) break;
      } catch { await delay(25); }
    }
    const first=routes[cycle%2], other=routes[1-cycle%2];
    await measure(first,'первый',capacity);
    await measure(first,'повтор',capacity);
    await measure(other,'смена корпуса',capacity);
    await measure(first,'возврат',capacity);
    const status=await readFile('/proc/'+server.pid+'/status','utf8');
    record(capacity+' | VmHWM MiB',Number(status.match(/^VmHWM:\s+(\d+) kB/m)[1])/1024);
    record(capacity+' | VmRSS MiB',Number(status.match(/^VmRSS:\s+(\d+) kB/m)[1])/1024);
  } finally { server.kill(); await closed; }
}
for(let cycle=0;cycle<24;cycle++) {
  const order=cycle%4<2?[1,2]:[2,1];
  for(const capacity of order) await run(cycle,capacity);
}
console.log(process.version, os.arch(), os.cpus()[0].model);
for (const [name,values] of samples) {
  values.sort((a,b)=>a-b);
  const middle=values.length/2;
  const median=(values[middle-1]+values[middle])/2;
  console.log(name,values.length,median.toFixed(1),values.at(-1).toFixed(1));
}
