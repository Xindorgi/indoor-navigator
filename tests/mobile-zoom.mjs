// Браузерный тест двух настоящих для Chrome точек касания на поэтажной карте.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await page.goto(process.argv[2] || 'http://localhost:8080/');
  const map=page.locator('svg#map');
  await map.locator('polygon').first().waitFor({state:'attached'});
  await map.scrollIntoViewIfNeeded();
  const rect=await map.boundingBox();
  const center={x:rect.x+rect.width/2,y:rect.y+rect.height/2};
  const session=await page.context().newCDPSession(page);
  const gesture=(type,radius)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:
    radius?[{x:center.x-radius,y:center.y,id:1},{x:center.x+radius,y:center.y,id:2}]:[]});
  const width=async()=>Number((await map.getAttribute('viewBox')).split(' ')[2]);
  const start=await width();
  await gesture('touchStart',35);
  await gesture('touchMove',70);
  await page.waitForFunction(start=>document.querySelector('#map').viewBox.baseVal.width<start*.6,start);
  await gesture('touchMove',25);
  await page.waitForFunction(start=>document.querySelector('#map').viewBox.baseVal.width>start*1.2,start);
  await gesture('touchEnd',0);
  assert.equal(await page.locator('.room-picker').isVisible(),false);
  console.log('Проверены увеличение и уменьшение карты двумя касаниями.');
} finally {await browser.close();}
