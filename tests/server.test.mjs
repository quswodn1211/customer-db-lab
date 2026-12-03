import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createAppServer } from '../server/server.mjs';
import { initialProject } from '../src/model.mjs';
import {privacy} from '../server/privacy.mjs';
for(const k of ['AI_RECIPIENT','AI_COUNTRIES','AI_RETENTION'])process.env['PRIVACY_'+k]='fixture';
const transferConsent=privacy().version;
const A='a'.repeat(64), B='b'.repeat(64);
// Exercise the real HTTP handler and file store without opening a network socket.
async function invoke(server,path,{method='GET',headers={},body}={}) {
  const req=Readable.from(body===undefined?[]:[Buffer.from(body)]);
  req.url=path;req.method=method;req.headers=Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]));
  let status=200, output='';const responseHeaders=new Headers();
  const res={headersSent:false,setHeader(k,v){responseHeaders.set(k,v);},
    writeHead(code,values={}){status=code;for(const [k,v]of Object.entries(values))responseHeaders.set(k,v);this.headersSent=true;},
    end(value=''){output+=value;this.headersSent=true;}};
  await server.listeners('request')[0](req,res);
  return {status,headers:responseHeaders,json:async()=>JSON.parse(output),text:async()=>output};
}
async function harness(t,options={}) {
  const dir=await mkdtemp(join(tmpdir(),'studio-server-'));
  const server=await createAppServer({dataDir:dir,tokens:[A,B],publicBase:'http://localhost:8787',billingRequired:false,...options});
  t.after(async()=>{await new Promise(r=>server.close(r));assert.equal(join(tmpdir(),dir.split(/[\\/]/).pop()),dir);assert.ok(dir.split(/[\\/]/).pop().startsWith('studio-server-'));await rm(dir,{recursive:true,force:true});});
  const request=async(path,token=A,data,headers={})=>{
    const response=await invoke(server,path,{method:data===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json',...headers},body:data===undefined?undefined:JSON.stringify(data)});
    return {status:response.status,data:await response.json()};
  };
  return {request,server,dir};
}
test('publish, isolated ownership, stable URLs, stop/start and real traffic',async t=>{
  const {request}=await harness(t), project=initialProject();
  assert.equal((await request('/v1/apps',null)).status,401);
  const first=await request('/v1/apps/publish',A,{project});assert.equal(first.status,200);
  const r=first.data;assert.equal(r.version,1);assert.equal(r.stats.views,0);
  assert.equal((await request('/v1/apps/publish',A,{project})).data.version,1);
  const ownB=await request('/v1/apps/publish',B,{project});assert.notEqual(ownB.data.id,r.id);assert.notEqual(ownB.data.slug,r.slug);
  assert.equal((await request('/v1/apps/'+r.id+'/stop',B,{})).status,404);
  assert.equal((await request('/v1/apps',B)).data.apps.length,1);
  const live=await request('/v1/public/apps/'+r.slug,null);assert.equal(live.data.project.name,project.name);
  let stats=(await request('/v1/apps')).data.apps[0].stats;assert.equal(stats.views,1);assert.ok(stats.bytes>0);
  await request('/v1/apps/'+r.id+'/stop',A,{});
  assert.equal((await request('/v1/public/apps/'+r.slug,null)).status,404);
  await request('/v1/apps/'+r.id+'/start',A,{});
  project.name='변경'; const second=await request('/v1/apps/publish',A,{project});
  assert.equal(second.data.slug,r.slug);assert.equal(second.data.version,2);assert.equal(second.data.stats.views,1);
});
test('invalid publication preserves old version and rejects foreign origins',async t=>{
  const {request}=await harness(t), project=initialProject();
  const first=await request('/v1/apps/publish',A,{project});
  assert.equal((await request('/v1/apps/publish',A,{project:{...project,screens:[]}})).status,400);
  assert.equal((await request('/v1/apps',A,undefined,{Origin:'https://untrusted.example'})).status,403);
  const live=await request('/v1/public/apps/'+first.data.slug,null);assert.equal(live.data.version,1);
  assert.equal((await request('/v1/apps','한'.repeat(64))).status,401);
});
test('per-app request allocation is enforced',async t=>{
  const {request}=await harness(t,{requestsPerMinute:1});
  const r=(await request('/v1/apps/publish',A,{project:initialProject()})).data;
  assert.equal((await request('/v1/public/apps/'+r.slug,null)).status,200);
  assert.equal((await request('/v1/public/apps/'+r.slug,null)).status,429);
});
test('saved publication can be loaded by a fresh server instance',async t=>{
  const {request,dir}=await harness(t);
  const r=(await request('/v1/apps/publish',A,{project:initialProject()})).data;
  const second=await createAppServer({dataDir:dir,tokens:[A]});
  const result=await invoke(second,'/v1/apps',{headers:{Authorization:'Bearer '+A}});
  await new Promise(r=>second.close(r));assert.equal((await result.json()).apps[0].slug,r.slug);
});
test('web runtime has no editor and uses external scripts with CSP',async t=>{
  const {request,server}=await harness(t);
  const r=(await request('/v1/apps/publish',A,{project:initialProject()})).data;
  const response=await invoke(server,'/a/'+r.slug);assert.equal(response.status,200);
  assert.match(response.headers.get('content-security-policy'),/script-src 'self'/);
  const html=await response.text();assert.match(html,/runtime.js/);assert.ok(!html.includes('APP STUDIO'));
  assert.equal((await invoke(server,'/runtime.js')).status,200);
});
test('AI requires owner authentication and does not publish generated drafts',async t=>{
  let calls=0;
  const {request}=await harness(t,{aiGenerate:async()=>{calls++;return initialProject();}});
  assert.equal((await request('/v1/ai/generate',null,{name:'앱',prompt:'요청'})).status,401);assert.equal(calls,0);
  assert.equal((await request('/v1/ai/generate',A,{name:'앱',prompt:'',transferConsent})).status,400);assert.equal(calls,0);
  assert.equal((await request('/v1/ai/generate',A,{name:'앱',prompt:'요청'})).status,403);
  const result=await request('/v1/ai/generate',A,{name:'앱',prompt:'요청',transferConsent});
  assert.equal(result.status,200);assert.ok(result.data.project.screens);assert.equal(calls,1);
  assert.equal((await request('/v1/apps')).data.apps.length,0);
});
test('QR uses current domain and belongs to the authenticated owner',async t=>{
  const {request,dir}=await harness(t);const r=(await request('/v1/apps/publish',A,{project:initialProject()})).data;
  const first=await request('/v1/apps/'+r.id+'/qr');assert.equal(first.data.url,r.url);assert.ok(first.data.matrix.length>=21);
  assert.equal((await request('/v1/apps/'+r.id+'/qr',B)).status,404);
  const second=await createAppServer({dataDir:dir,tokens:[A],publicBase:'https://apps.example.com'});
  const response=await invoke(second,'/v1/apps/'+r.id+'/qr',{headers:{Authorization:'Bearer '+A}});const data=await response.json();
  await new Promise(r=>second.close(r));assert.equal(data.url,'https://apps.example.com/a/'+r.slug);assert.notDeepEqual(data.matrix,first.data.matrix);
});
test('credit checkout gates AI and replays paid generations without charging twice',async t=>{
  let calls=0;const payments=new Map();
  const provider={mode:'test',enabled:true,clientKey:'test_ck_mock',lookup:async o=>{if(!payments.has(o.id))throw Error('not found');return payments.get(o.id);},confirm:async(o,paymentKey)=>{const p={orderId:o.id,paymentKey,totalAmount:o.amount,currency:'KRW',status:'DONE'};payments.set(o.id,p);return p;}};
  const {request}=await harness(t,{billingRequired:true,billingOptions:{provider},aiGenerate:async()=>{calls++;return initialProject();}});
  const payload={transferConsent,name:'앱',prompt:'카페 소개',requestId:'request_1234567890'};
  const wallet=(await request('/v1/billing',A)).data;
  assert.equal(wallet.balance,5);
  const choice=wallet.models.at(-1);
  assert.equal((await request('/v1/billing/model',A,{model:choice})).status,200);
  assert.equal((await request('/v1/billing',A)).data.model,choice);
  assert.equal((await request('/v1/billing/model',A,{model:'unlisted'})).status,400);
  const o=(await request('/v1/billing/orders',A,{packId:'starter'})).data,session=Object.fromEntries(new URLSearchParams(new URL(o.url).hash.slice(1)));
  assert.equal((await request('/checkout/confirm',null,{...session,paymentKey:'mock',amount:1})).status,400);
  assert.equal((await request('/checkout/confirm',null,{...session,paymentKey:'mock',amount:1000})).status,200);
  const first=await request('/v1/ai/generate',A,payload),second=await request('/v1/ai/generate',A,payload);
  assert.equal(first.status,200);assert.equal(first.data.balance,14);assert.equal(second.data.project.id,first.data.project.id);assert.equal(calls,1);
  assert.equal((await request('/v1/billing',B)).data.balance,5);
});
