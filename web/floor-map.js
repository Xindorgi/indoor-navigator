// Поэтажный план: выбор помещений, участки маршрута и управление областью просмотра.
const el = id => document.getElementById(id);

export function createFloorMap(data, onRoomSelected) {
  const svg = el('map');
  let floor=data.floors.find(level=>level.name==='1')?.name ?? data.floors[0].name,segments=[],box,full;
  const picker=document.createElement('section');
  picker.className='room-picker';
  picker.hidden=true;
  el('canvas').append(picker);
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
          onRoomSelected(room, field);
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
    const coords=[];for(const r of outlines)for(const ring of r.area){polygon(ring,'white');for(let i=0;i<ring.length;i+=2)coords.push([ring[i],ring[i+1]])}
    for(const r of rooms.filter(r=>r.sublayer!=='Floor')){
      const choices=targets.filter(target=>target.rooms.includes(r.id));
      for(const p of r.area){
        const node=polygon(p,r.sublayer==='Technical_area'?'var(--mist)':'var(--room)');
        if(choices.length)node.roomChoices=choices;
      }
    }
    for(const r of rooms)for(const p of r.wallTop||[])polygon(p,'var(--ink)').style.pointerEvents='none';
    for(const r of targets){
      const label=shape('text',{x:r.label[0],y:-r.label[1],fill:'var(--deep)','font-size':490,'text-anchor':'middle',class:'room-label'},r.name);
      label.roomChoices=[r];
    }
    const visible=segments.filter(s=>s.floor===f);
    for(const s of visible){
      const points=s.points.map(p=>p[0]+','+-p[1]).join(' ');
      for(const [stroke,width] of [['white',220],['var(--teal)',130]])shape('polyline',{points,fill:'none',stroke,'stroke-width':width,'stroke-linejoin':'round','stroke-linecap':'round'});
      for(const [p,mark] of [[s.points[0],s===segments[0]?'А':'↕'],[s.points.at(-1),s===segments.at(-1)?'Б':'↕']]){
        shape('circle',{cx:p[0],cy:-p[1],r:330,fill:'var(--deep)',stroke:'white','stroke-width':60});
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

  return {
    showFloor(name) {
      draw(name, true);
    },
    showRoute(route, startFloor) {
      segments = route;
      draw(startFloor, true);
    },
    clearRoute(preserveView = false) {
      const previous = box;
      segments = [];
      draw(floor);
      if (preserveView && previous) setBox(previous);
    }
  };
}
