// Проверяем вход из мобильного браузера по опубликованному сетевому адресу.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const navigatorUrl=new URL(process.argv[2]);
const adminUrl=new URL('/',navigatorUrl);
adminUrl.port='8091';
if(process.env.ADMIN_TLS==='1')adminUrl.protocol='https:';
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await page.goto(navigatorUrl.href);
  await page.getByRole('link',{name:'Админ-панель'}).click();
  await page.getByLabel('Логин').waitFor();
  assert.equal(page.url(),adminUrl.href);
  const catalog=new URL('/buildings',adminUrl).href;
  assert.equal((await page.request.get(catalog)).status(),401);
  await page.getByLabel('Логин').fill(process.env.ADMIN_LOGIN);
  await page.getByLabel('Пароль').fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button',{name:'Войти'}).click();
  await page.getByRole('heading',{name:'Каталог зданий'}).waitFor();
  assert.equal((await page.request.get(catalog)).status(),200);
  const logout=new URL('/logout',adminUrl).href;
  assert.equal((await page.request.post(logout,{headers:{Origin:'http://127.0.0.1:8091'},data:{}})).status(),403);
  await page.getByRole('button',{name:'Выйти'}).click();
  await page.getByLabel('Пароль').waitFor();
  assert.equal((await page.request.get(catalog)).status(),401);
  console.log('Переход, вход, доступ к каталогу и выход проверены:',adminUrl.origin);
} finally {await browser.close();}
