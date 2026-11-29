// Проверяем IP SAN и цепочку доверия с локальным CA только для этого клиента.
import assert from 'node:assert/strict';
import https from 'node:https';
import fs from 'node:fs';
import { X509Certificate } from 'node:crypto';

const admin=new URL(process.argv[2]);
const ca=new X509Certificate(fs.readFileSync('.lan-tls/indoor-ca.cer')).toString();
function request(path,{method='GET',headers={},body}={}){
  return new Promise((resolve,reject)=>{
    const req=https.request(new URL(path,admin),{ca,method,headers},async res=>{
      const parts=[];
      for await(const part of res)parts.push(part);
      resolve({code:res.statusCode,headers:res.headers,text:Buffer.concat(parts).toString()});
    });
    req.on('error',reject);
    req.end(body);
  });
}
const navigator=new URL('/admin',admin);
navigator.protocol='http:';
navigator.port='8081';
assert.equal((await fetch(navigator,{redirect:'manual'})).headers.get('location'),admin.href);
assert.equal((await request('/buildings')).code,401);
const headers={origin:admin.origin,'content-type':'application/json'};
const login=await request('/login',{method:'POST',headers,body:JSON.stringify({
  login:process.env.ADMIN_LOGIN,password:process.env.ADMIN_PASSWORD
})});
assert.equal(login.code,200);
const cookie=login.headers['set-cookie'][0];
assert.match(cookie,/; Secure(?:;|$)/);
headers.cookie=cookie.split(';')[0];
assert.equal((await request('/buildings',{headers})).code,200);
const page=await request('/',{headers});
headers['x-csrf-token']=page.text.match(/'X-CSRF-Token':'([a-f0-9]+)'/)[1];
assert.equal((await request('/logout',{method:'POST',headers,body:'{}'})).code,200);
assert.equal((await request('/buildings',{headers})).code,401);
console.log('HTTPS: адрес сертификата, доверие, вход, защищённая cookie и выход проверены.');
