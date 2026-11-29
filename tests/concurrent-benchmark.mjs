// Запуск внутри отдельного Linux-контейнера, без зависимостей тестового браузера.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const base = 'http://127.0.0.1:8080/api/';
const routes = [
  ['Главный и 9-й','tulsu','9-102','9-202'],
  ['4-й','5067185235966125','4-108','4-205'],
  ['12-й','5067185235965005','12-115','12-212']
];
const orders = [[0,1,2],[1,2,0],[2,0,1],[0,2,1],[1,0,2],[2,1,0]];
const waves = 6;

async function startInstrumentedServer() {
  // Каждая сборка модели ровно один раз читает build/<id>.json. Попадание не читает файл.
  const read = fs.readFileSync;
  const loads = [];
  fs.readFileSync = function(path,...args) {
    const value = read.call(this,path,...args);
    const match = typeof path === 'string' && /^build\/([^/]+)\.json$/.exec(path);
    if (match) loads.push(match[1]);
    return value;
  };
  await import(process.cwd()+'/src/server/server.mjs');
  process.on('message',()=>process.send(loads));
}

async function runSeries(scenario,order,models,capacity) {
  const child = fork(fileURLToPath(import.meta.url),['--server'],{
    env:{...process.env,MODEL_CACHE_SIZE:String(capacity)}
  });
  const closed = once(child,'close');
  const batches = [];
  try {
    let ready = false;
    for(let i=0;i<100 && !ready;i++) {
      try {
        const r = await fetch(base+'buildings');
        ready = r.ok && (await r.json()).length===11;
      } catch { await delay(30); }
    }
    assert.ok(ready,'Сервер не готов');
    let previousLoads = 0;
    for(let wave=0;wave<waves;wave++) {
      const start=performance.now();
      const replies=await Promise.all(order.map(async index=>{
        const m=models[index];
        const t=performance.now();
        const res=await fetch(m.url);
        const body=await res.text();
        return {ms:performance.now()-t,status:res.status,body,index};
      }));
      const duration=performance.now()-start;
      for(const {status,body,index} of replies){
        assert.equal(status,200);
        const segments=JSON.parse(body).segments;
        assert.deepEqual(segments.map(s=>s.floor),['1','2']);
        assert.deepEqual(segments[0].points[0],models[index].from.approach);
        assert.deepEqual(segments.at(-1).points.at(-1),models[index].to.approach);
      }
      const snapshot=once(child,'message');
      child.send('loads');
      const [loads]=await snapshot;
      const misses=loads.length-previousLoads;
      assert.ok(misses>=0 && misses<=3);
      batches.push({duration,misses,replies:replies.map(({ms,index})=>({ms,index}))});
      previousLoads=loads.length;
    }
    const status=fs.readFileSync('/proc/'+child.pid+'/status','utf8');
    return {scenario,batches,peak:Number(status.match(/^VmHWM:\s+(\d+) kB/m)[1])/1024,
      evictions:previousLoads-Math.min(capacity,new Set(order).size)};
  } finally { child.kill(); await closed; }
}

function summary(values) {
  const sorted=values.toSorted((a,b)=>a-b), n=sorted.length;
  const median=(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2;
  return [median,sorted[Math.ceil(.95*n)-1],sorted.at(-1)].map(x=>+x.toFixed(1));
}
async function benchmark(){
  const models=routes.map(([,building,start,end])=>{
    const {catalog}=JSON.parse(fs.readFileSync('build/'+building+'.json'));
    const from=catalog.find(r=>r.name===start),to=catalog.find(r=>r.name===end);
    return {from,to,url:base+'route?'+new URLSearchParams({building,from:from.id,to:to.id})};
  });
  console.log(process.version,os.arch(),os.cpus()[0].model);
  const series=[];
  const compare=process.argv.includes('--compare-capacities');
  const scenarios=compare?['mixed-2','mixed-3']:['single','mixed'];
  for(const [i,order] of orders.entries()){
    for(const scenario of (i%2?scenarios.toReversed():scenarios)){
      const capacity=scenario==='mixed-3'?3:2;
      series.push(await runSeries(scenario,scenario==='single'?Array(3).fill(order[0]):order,models,capacity));
    }
  }
  for(const scenario of scenarios){
    const runs=series.filter(s=>s.scenario===scenario);
    const batches=runs.flatMap(s=>s.batches), replies=batches.flatMap(b=>b.replies);
    console.log(scenario,JSON.stringify({requests:replies.length,requestMs:summary(replies.map(r=>r.ms)),
      batchMs:summary(batches.map(b=>b.duration)),peakMiB:summary(runs.map(r=>r.peak)),
      misses:batches.reduce((sum,b)=>sum+b.misses,0),evictions:runs.reduce((sum,s)=>sum+s.evictions,0),
      byBuilding:routes.map((r,i)=>[r[0],summary(replies.filter(v=>v.index===i).map(v=>v.ms))])}));
  }
}
if(process.argv[2]==='--server') await startInstrumentedServer();
else await benchmark();
