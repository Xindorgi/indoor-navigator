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
  const names=new Map(), counts=new Map(), options=[];
  for(const r of data.catalog) counts.set(r.name,(counts.get(r.name)||0)+1);
  for(const r of data.catalog){
    let key=counts.get(r.name)>1?r.name+' · этаж '+r.floor:r.name;
    if(names.has(key))key+=' · '+r.id;
    names.set(key,r);
    const details=r.description || (counts.get(r.name)>1 ? '' : 'Этаж '+r.floor);
    options.push({key,label:details && details!==key ? key+' — '+details : key});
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
  clear();
  const closeFrom=setupRoomSuggestions(a,options,clear);
  const closeTo=setupRoomSuggestions(b,options,clear);
  el('swap').onclick=()=>{[a.value,b.value]=[b.value,a.value];clear()};
  document.querySelector('form').onsubmit=async e=>{
    e.preventDefault();closeFrom();closeTo();clear();const id=version,from=names.get(a.value.trim()),to=names.get(b.value.trim());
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


function setupRoomSuggestions(input, options, onChange){
  const list=el(input.getAttribute('aria-controls'));
  let matches=[], active=-1;
  function close(){
    list.hidden=true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    active=-1;
  }
  function show(query=''){
    const search=query.trim().toLocaleLowerCase('ru');
    matches=options.filter(option=>option.label.toLocaleLowerCase('ru').includes(search));
    list.replaceChildren(...matches.map((option,index)=>{
      const row=document.createElement('div');
      row.id=list.id+'-'+index;
      row.setAttribute('role','option');
      row.setAttribute('aria-selected','false');
      row.textContent=option.label;
      return row;
    }));
    close();
    if(!matches.length)return;
    list.hidden=false;
    list.scrollTop=0;
    input.setAttribute('aria-expanded','true');
  }
  function choose(index){
    input.value=matches[index].key;
    close();
    onChange();
  }

  input.addEventListener('focus',()=>show());
  input.addEventListener('click',()=>{if(list.hidden)show()});
  input.addEventListener('input',()=>{show(input.value);onChange()});
  list.addEventListener('click',event=>{
    const row=event.target.closest('[role="option"]');
    if(row)choose(Array.from(list.children).indexOf(row));
  });
  document.addEventListener('click',event=>{
    if(event.target!==input&&!list.contains(event.target))close();
  });
  input.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(event.key==='Tab'||event.key==='Escape'){
      if(event.key==='Escape'&&!list.hidden)event.preventDefault();
      close();
    }else if(event.key==='Enter'&&active>=0){
      event.preventDefault();
      choose(active);
    }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      if(list.hidden)show();
      if(list.hidden)return;
      event.preventDefault();
      list.children[active]?.setAttribute('aria-selected','false');
      const step=event.key==='ArrowDown'?1:-1;
      active=active<0&&step<0?matches.length-1:Math.max(0,Math.min(matches.length-1,active+step));
      const row=list.children[active];
      row.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',row.id);
      row.scrollIntoView({block:'nearest'});
    }
  });
  return close;
}
