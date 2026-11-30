// Выбор корпуса и конечных точек, запрос маршрута и список этапов.
import { createFloorMap } from './floor-map.js';
const el=id=>document.getElementById(id);
const result=el('result');
const buildings=await fetch('/api/buildings').then(r=>r.json());
const requested=new URLSearchParams(location.search).get('building');
const building=buildings.find(b=>b.id===requested)??buildings.find(b=>b.id==='tulsu')??buildings[0];
if (building) await showBuilding();
else {
  result.textContent='В каталоге пока нет зданий.';
  document.querySelectorAll('main input,main select,main button').forEach(control=>control.disabled=true);
}

async function showBuilding(){
  const selector=el('building');
  for(const b of buildings)selector.add(new Option(b.name,b.id));
  selector.value=building.id;
  selector.onchange=()=>{const url=new URL(location.href);url.searchParams.set('building',selector.value);location.assign(url)};
  document.querySelector('h2').textContent=building.name;
  const data=await fetch('/api/map?building='+encodeURIComponent(building.id)).then(r=>r.json());
  const names=new Map(), counts=new Map();
  for(const r of data.catalog) counts.set(r.name,(counts.get(r.name)||0)+1);
  for(const r of data.catalog){
    let key=counts.get(r.name)>1?r.name+' · этаж '+r.floor:r.name;
    if(names.has(key))key+=' · '+r.id;
    names.set(key,r);
    const option=document.createElement('option');
    option.value=key;
    const details=r.description || (counts.get(r.name)>1 ? '' : 'Этаж '+r.floor);
    option.label=details && details!==key ? key+' — '+details : key;
    el('rooms').append(option);
  }
  const roomKeys=new Map(Array.from(names,([key,room])=>[room.id,key]));
  let version=0;
  const map=createFloorMap(data,(room,field)=>{
    el(field).value=roomKeys.get(room.id);
    clear(true);
    result.textContent=(field==='from'?'Начало маршрута — ':'Конец маршрута — ')+room.name;
  });
  function clear(preserveView=false){
    version++;
    map.clearRoute(preserveView);
    result.textContent='Выберите объекты и постройте маршрут.';
  }
  const a=el('from'),b=el('to');
  if(building.id==='tulsu'){a.value='9-102';b.value='9-202'}
  clear();a.oninput=b.oninput=()=>clear();
  el('swap').onclick=()=>{[a.value,b.value]=[b.value,a.value];clear()};
  document.querySelector('form').onsubmit=async e=>{
    e.preventDefault();clear();const id=version,from=names.get(a.value.trim()),to=names.get(b.value.trim());
    if(!from||!to){result.textContent='Выберите оба объекта из списка.';return}
    try{
      const reply=await fetch('/api/route?'+new URLSearchParams({building:building.id,from:from.id,to:to.id})).then(r=>r.json());
      if(id!==version)return;if(reply.error){result.textContent=reply.error;return}
      const segments=reply.segments;result.textContent=from.name+' → '+to.name;
      for(const r of [from,to])if(r.status==='approximate')result.append(document.createElement('br'),'Приблизительный подход к '+r.name+'.');
      segments.forEach((s,i)=>{const btn=document.createElement('button');btn.textContent='Этаж '+s.floor+' · '+(s.exit?s.exit+' на этаж '+segments[i+1].floor:'До '+to.name);btn.onclick=()=>map.showFloor(s.floor);result.append(btn)});
      map.showRoute(segments,from.floor);
    }catch{if(id===version)result.textContent='Ошибка соединения. Повторите запрос.'}
  };
}
