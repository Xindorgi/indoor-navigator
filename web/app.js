// Отображение плана, участков маршрута и переходов между этажами.
const el=id=>document.getElementById(id);
const svg=el('map'), result=el('result');
const buildings=await fetch('/api/buildings').then(r=>r.json());
const requested=new URLSearchParams(location.search).get('building');
const building=buildings.find(b=>b.id===requested)??buildings.find(b=>b.id==='tulsu');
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
  const option=document.createElement('option');option.value=key;option.label=r.description||('Этаж '+r.floor);el('rooms').append(option);
}
let floor='1',segments=[],box,full,version=0;
const picker=document.createElement('section');
picker.className='room-picker';
picker.hidden=true;
el('canvas').append(picker);
const roomKeys=new Map(Array.from(names,([key,room])=>[room.id,key]));
function pick(choices){
  picker.replaceChildren();
  picker.hidden=false;
  const close=document.createElement('button');
  close.textContent='×';close.className='dismiss';close.setAttribute('aria-label','Закрыть выбор аудитории');
  close.onclick=()=>{picker.hidden=true};
  picker.append(close);
  function button(text,action){
    const btn=document.createElement('button');
    btn.textContent=text;btn.onclick=action;picker.append(btn);
  }
  const title=document.createElement('strong');
  picker.append(title);
  if(choices.length>1){
    title.textContent='Выберите помещение';
    for(const room of choices)button(room.name,()=>pick([room]));
  }else{
    const room=choices[0];title.textContent=room.name;
    for(const [caption,field] of [['Отсюда','from'],['Сюда','to']]){
      button(caption,()=>{
        const view=box;
        el(field).value=roomKeys.get(room.id);
        clear();setBox(view);
        result.textContent=(field==='from'?'Начало маршрута — ':'Конец маршрута — ')+room.name;
      });
    }
  }
}
document.addEventListener('keydown',e=>{if(e.key==='Escape')picker.hidden=true});
function shape(tag,attrs,txt){
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
  if(txt)n.textContent=txt;svg.append(n);return n;
}
function setBox(b){box=b;svg.setAttribute('viewBox',b.join(' '))}
function bounds(points,pad){const xs=points.map(p=>p[0]),ys=points.map(p=>-p[1]);const x=Math.min(...xs),y=Math.min(...ys);return [x-pad,y-pad,Math.max(...xs)-x+2*pad,Math.max(...ys)-y+2*pad]}
function draw(f,focus=false){
  floor=f;svg.replaceChildren();picker.hidden=true;
  const targets=data.catalog.filter(r=>r.floor===f);
  const rooms=data.floors.find(g=>g.name===f).rooms;
  function polygon(ring,fill){const p=[];for(let i=0;i<ring.length;i+=2)p.push(ring[i]+','+(-ring[i+1]));return shape('polygon',{points:p.join(' '),fill})}
  const outlines=rooms.filter(r=>r.sublayer==='Floor');
  const coords=[];for(const r of outlines)for(const ring of r.area){polygon(ring,'#fcfcf5');for(let i=0;i<ring.length;i+=2)coords.push([ring[i],ring[i+1]])}
  for(const r of rooms.filter(r=>r.sublayer!=='Floor')){
    const choices=targets.filter(target=>target.rooms.includes(r.id));
    for(const p of r.area){
      const node=polygon(p,r.sublayer==='Technical_area'?'#d4dfd5':'#c4d9c8');
      if(choices.length)node.roomChoices=choices;
    }
  }
  for(const r of rooms)for(const p of r.wallTop||[])polygon(p,'#698579').style.pointerEvents='none';
  for(const r of targets){
    const label=shape('text',{x:r.label[0],y:-r.label[1],fill:'#26483c','font-size':490,'text-anchor':'middle',class:'room-label'},r.name);
    label.roomChoices=[r];
  }
  const visible=segments.filter(s=>s.floor===f);
  for(const s of visible){
    const points=s.points.map(p=>p[0]+','+-p[1]).join(' ');
    for(const [stroke,width] of [['white',220],['#e45a26',130]])shape('polyline',{points,fill:'none',stroke,'stroke-width':width,'stroke-linejoin':'round','stroke-linecap':'round'});
    for(const [p,mark] of [[s.points[0],s===segments[0]?'А':'↕'],[s.points.at(-1),s===segments.at(-1)?'Б':'↕']]){
      shape('circle',{cx:p[0],cy:-p[1],r:330,fill:'#ba441b',stroke:'white','stroke-width':60});
      shape('text',{x:p[0],y:-p[1]+140,'text-anchor':'middle','font-size':410,fill:'white'},mark);
    }
  }
  full=bounds(coords,1800);setBox(focus&&visible.length?bounds(visible.flatMap(s=>s.points),1800):full);
  for(const b of el('levels').children)b.classList.toggle('active',b.textContent===f);
}
for(const g of data.floors){const b=document.createElement('button');b.textContent=g.name;b.onclick=()=>draw(g.name,true);el('levels').append(b)}
function zoom(scale){let [x,y,w,h]=box;setBox([x+w*(1-scale)/2,y+h*(1-scale)/2,w*scale,h*scale])}
el('plus').onclick=()=>zoom(.75);el('minus').onclick=()=>zoom(1.33);el('fit').onclick=()=>setBox(full);
svg.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?1.15:.87)};
let drag;
svg.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  drag={x:e.clientX,y:e.clientY,view:box,choices:e.target.roomChoices,moved:false};
  svg.setPointerCapture(e.pointerId);
};
svg.onpointermove=e=>{
  if(!drag||!e.isPrimary)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(dx,dy)<5)return;
  drag.moved=true;picker.hidden=true;
  const [x,y,w,h]=drag.view,k=svg.getScreenCTM().a;
  setBox([x-dx/k,y-dy/k,w,h]);
};
svg.onpointerup=e=>{
  if(!e.isPrimary||!drag)return;
  if(!drag.moved&&drag.choices)pick(drag.choices);
  else picker.hidden=true;
  drag=null;
};
svg.onlostpointercapture=()=>drag=null;
function clear(){version++;segments=[];result.textContent='Выберите аудитории и постройте маршрут.';draw(floor)}
const a=el('from'),b=el('to');
if(building.id==='tulsu'){a.value='9-102';b.value='9-202'}
clear();a.oninput=b.oninput=clear;
el('swap').onclick=()=>{[a.value,b.value]=[b.value,a.value];clear()};
document.querySelector('form').onsubmit=async e=>{
  e.preventDefault();clear();const id=version,from=names.get(a.value.trim()),to=names.get(b.value.trim());
  if(!from||!to){result.textContent='Выберите обе аудитории из списка.';return}
  try{
    const reply=await fetch('/api/route?'+new URLSearchParams({building:building.id,from:from.id,to:to.id})).then(r=>r.json());
    if(id!==version)return;if(reply.error){result.textContent=reply.error;return}
    segments=reply.segments;result.textContent=from.name+' → '+to.name;
    for(const r of [from,to])if(r.status==='approximate')result.append(document.createElement('br'),'Приблизительный подход к '+r.name+'.');
    segments.forEach((s,i)=>{const btn=document.createElement('button');btn.textContent='Этаж '+s.floor+' · '+(s.exit?s.exit+' на этаж '+segments[i+1].floor:'До '+to.name);btn.onclick=()=>draw(s.floor,true);result.append(btn)});
    draw(from.floor,true);
  }catch{if(id===version)result.textContent='Ошибка соединения. Повторите запрос.'}
};
