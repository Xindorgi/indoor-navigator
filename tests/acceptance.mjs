// Приёмочные примеры выполняются в отдельном профиле Chrome против запущенного Docker-сервиса.
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

const base = process.env.NAVIGATOR_URL || 'http://127.0.0.1:8080';
const browser = await chromium.launch({channel:'chrome',headless:true});
const page = await browser.newPage({viewport:{width:1440,height:900}});
page.setDefaultTimeout(5000);
const rows = [];
async function example(name,expected,run) {
  let actual, passed;
  try { actual=await run(); passed=isDeepStrictEqual(actual,expected); }
  catch(error){actual=error.message.split('\n')[0];passed=false;}
  rows.push([name,expected,actual,passed?'Пройден':'Ошибка']);
  console.log(rows.at(-1).join(' | '));
}
const from=page.locator('#from'), to=page.locator('#to'), submit=page.locator('.primary');
async function open(query='') {
  await page.goto(base+'/'+query);
  await page.locator('#levels .active').waitFor();
}
async function build(a,b){
  await from.fill(a);await to.fill(b);await submit.click();
  await page.locator('#result button').first().waitFor();
  return page.locator('#result button').allTextContents();
}
async function countObjects(){
  await from.click();
  const count=await page.locator('#from-rooms [role=option]').count();
  await from.press('Escape');
  return count;
}
const view=()=>page.locator('#map').getAttribute('viewBox');
const floor=num=>page.locator('#levels').getByRole('button',{name:String(num),exact:true}).click();
await example('Открыть главную страницу','11 планов, 8 этажей, 370 целей',async()=>{
  await open();return (await page.locator('#building option:not([value^="floors-"])').count())+' планов, '+(await page.locator('#levels button').count())+' этажей, '+(await countObjects())+' целей';
});
await example('Выбрать объекты касанием и построить маршрут','9-112 → 9-110',async()=>{
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  mobile.setDefaultTimeout(5000);
  try{
    await mobile.goto(base+'/');
    await mobile.locator('#levels .active').waitFor();
    await mobile.locator('#from').tap();
    await mobile.locator('#from-rooms').getByRole('option',{name:/^9-112 —/}).tap();
    await mobile.locator('#to').tap();
    await mobile.locator('#to').fill('9-11');
    const matches=await mobile.locator('#to-rooms').getByRole('option').allTextContents();
    if(matches.length<2||matches.some(label=>!label.includes('9-11')))throw Error('Список не отфильтрован.');
    await mobile.locator('#to-rooms').getByRole('option',{name:/^9-110 —/}).tap();
    await mobile.locator('.primary').tap();
    await mobile.locator('#result button').first().waitFor();
    return (await mobile.locator('#result').innerText()).split('\n')[0];
  }finally{await mobile.close()}
});
await example('Выбрать объект с клавиатуры',['9-110','false'],async()=>{
  await open();
  await to.fill('9-110');
  await to.press('ArrowDown');
  await to.press('Enter');
  return [await to.inputValue(),await to.getAttribute('aria-expanded')];
});
await example('Ввести 9-102 и 9-110', ['Этаж 1 · До 9-110'],()=>build('9-102','9-110'));
await example('Построить 9-102 → 9-202 и открыть последний этап','2 этапа, этаж 2, финиш Б',async()=>{
  const steps=await build('9-102','9-202');await page.locator('#result button').last().click();
  return steps.length+' этапа, этаж '+await page.locator('#levels .active').innerText()+', финиш '+await page.locator('svg text').last().textContent();
});
await example('Поменять начало и конец, повторить расчёт','9-202 → 9-102',async()=>{
  await page.locator('#swap').click();await submit.click();await page.locator('#result button').first().waitFor();
  return (await page.locator('#result').innerText()).split('\n')[0];
});
await example('Выбрать 4-й корпус, на плане указать 4-108 «Отсюда» и 4-205 «Сюда»','4 корпус; 65 целей; 4-108 → 4-205',async()=>{
  await page.locator('#building').selectOption({label:'4 корпус'});
  for(const [level,name,action] of [[1,'4-108','Отсюда'],[2,'4-205','Сюда']]){
    await floor(level);
    await page.locator('svg').getByText(name,{exact:true}).click();
    await page.getByRole('button',{name:action,exact:true}).click();
  }
  await submit.click();await page.locator('#result button').first().waitFor();
  return await page.locator('h2').innerText()+'; '+await countObjects()+' целей; '+(await page.locator('#result').innerText()).split('\n')[0];
});
await example('Приблизительная цель 9-312','Приблизительный подход к 9-312.',async()=>{
  await open();await build('9-102','9-312');return page.getByText('Приблизительный подход к 9-312.',{exact:false}).last().innerText().then(s=>s.split('\n').find(l=>l.startsWith('Приблизительный')));
});
await example('Межэтажный переход у лифта: 9-112 → 9-210',['Этаж 1 · Лифты на этаж 2','Этаж 2 · До 9-210'],()=>build('9-112','9-210'));
await example('Подвал и верхний этаж: Гл.-024 → 9-709','0 → 7',async()=>{
  const steps=await build('Гл.-024','9-709');return steps[0].split(' ')[1]+' → '+steps.at(-1).split(' ')[1];
});
await example('Масштаб +, −, колесо; перетаскивание; обзор этажа',[true,true,true,true,true],async()=>{
  await open();const original=await view(), width=s=>Number(s.split(' ')[2]);
  await page.locator('#plus').click();const zoomed=await view();
  await page.locator('#minus').click();const smaller=await view();await page.locator('svg').hover();
  await page.mouse.wheel(0,-120);await page.waitForFunction(v=>document.querySelector('svg').getAttribute('viewBox')!==v,smaller);
  const wheeled=await view();const box=await page.locator('svg').boundingBox();const x=box.x+40,y=box.y+40;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+60,y+30);await page.mouse.up();const moved=await view();
  await page.locator('#fit').click();
  return [width(zoomed)<width(original),width(smaller)>width(zoomed),width(wheeled)<width(smaller),moved!==wheeled,await view()===original];
});
await example('Общий контур читального зала: выбрать помещение, закрыть карточку Esc',[true,true],async()=>{
  const pos=await page.locator('svg polygon').evaluateAll(nodes=>{
    const n=nodes.find(n=>n.roomChoices?.some(r=>r.name==='Универсальный читательный зал'));
    const rect=n.getBoundingClientRect();
    for(let y=rect.top;y<rect.bottom;y+=2)for(let x=rect.left;x<rect.right;x+=2)if(document.elementFromPoint(x,y)===n)return {x,y};
  });
  await page.mouse.click(pos.x,pos.y);
  await page.getByRole('button',{name:'Универсальный читательный зал',exact:true}).click();
  const visible=await page.getByRole('button',{name:'Отсюда',exact:true}).isVisible();
  await page.keyboard.press('Escape');return [visible,await page.locator('.room-picker').isHidden()];
});
await example('Одинаковые аудитории','Выбран один и тот же объект.',async()=>{
  await to.fill('9-102');await submit.click();await page.getByText('Выбран один и тот же объект.',{exact:true}).waitFor();return page.locator('#result').innerText();
});
await example('Неизвестное имя','Выберите оба объекта из списка.',async()=>{
  await to.fill('нет-такой-аудитории');await submit.click();return page.locator('#result').innerText();
});
await example('Пустое обязательное поле',true,async()=>{
  await to.fill('');await submit.click();return to.evaluate(e=>e.validity.valueMissing && document.activeElement===e);
});
await example('Сбой запроса маршрута, затем повтор после восстановления',['Ошибка соединения. Повторите запрос.','Этаж 1 · До 9-110'],async()=>{
  await page.route('**/api/route?*',r=>r.abort());await to.fill('9-110');await submit.click();
  const message=page.getByText('Ошибка соединения. Повторите запрос.',{exact:true});await message.waitFor();const text=await message.innerText();
  await page.unroute('**/api/route?*');return [text,...await build('9-102','9-110')];
});
await example('API: неизвестный корпус и отсутствующие идентификаторы',[404,422],async()=>{
  return Promise.all(['/api/map?building=unknown','/api/route'].map(async url=>(await page.request.get(base+url)).status()));
});
// Все реальные пары достижимы. Для двух редких ответов отдельно проверяем реакцию интерфейса.
for(const error of ['Вход в выбранное помещение пока не подтверждён.','Связный путь не найден.']){
  await example('Ответ 422 для 9-102 → 9-110 (имитация API): '+error,error,async()=>{
    await page.route('**/api/route?*',r=>r.fulfill({status:422,json:{error}}));
    try{
      await submit.click();
      await page.getByText(error,{exact:true}).waitFor();
      return page.locator('#result').innerText();
    }finally{await page.unroute('**/api/route?*')}
  });
}
await example('Связность всех пар внутри 11 планов','110435 из 110435',async()=>{
  const reports=JSON.parse(await fs.readFile(new URL('../build/route-audit.json',import.meta.url)));
  const total=reports.reduce((n,r)=>n+r.pairs,0), failed=reports.reduce((n,r)=>n+r.failed,0);
  return (total-failed)+' из '+total;
});
const version=browser.version();await browser.close();
const cell=x=>(Array.isArray(x)?x.join(' / '):String(x)).replaceAll('|','&#124;').replaceAll('\n',' ');
const report=['# Контрольные примеры навигатора ТулГУ','',
'Прогон '+new Date().toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'})+'. Docker Compose, Chrome '+version+', окно 1440 × 900. Исходные данные — локальные планы зданий.','',
'| № | Действие и входные данные | Ожидаемый результат | Фактический результат | Итог |','|---:|---|---|---|---|',
...rows.map((row,i)=>'| '+[i+1,...row].map(cell).join(' | ')+' |'),'',
'Для проверки карты последовательность логических значений соответствует действиям в порядке перечисления. Для общего контура проверяются открытие карточки выбранного помещения и её закрытие. Сбой сети воспроизводится прерыванием одного типа запросов в тестовом браузере.','',
'Связность проверяется отдельно от браузерного прогона. Аудит размечает компоненты свободных ячеек и объединяет их через допустимые переходы этажей. Две точки имеют маршрут, когда принадлежат одной компоненте. Это проверка цифровых планов; положение реальных дверей требует сверки на месте.','',
'### Повторение','',
'Из корня проекта при запущенном Docker и установленном Google Chrome выполните команды:','','```sh','docker compose up --build -d','node scripts/check.mjs','node scripts/audit.mjs','npm ci --prefix tests','npm test --prefix tests','```','','Отчёт обновляется после прогона. При расхождении тест возвращает ненулевой код.',''];
await fs.mkdir(new URL('../docs/',import.meta.url),{recursive:true});
await fs.writeFile(new URL('../docs/testing.md',import.meta.url),report.join('\n'));
if(rows.some(row=>row.at(-1)==='Ошибка'))process.exitCode=1;
