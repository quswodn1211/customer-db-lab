import {openAccounts} from './accounts.mjs';
import {privacy} from './privacy.mjs';
import {rm} from 'node:fs/promises';
import http from 'node:http';
import { readFile, mkdir, writeFile, rename, readdir } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { parseProject } from '../src/model.mjs';
import { openAIGenerator, generationGate } from './ai.mjs';
import { openAIEditor } from './ai-edit.mjs';
import { createBilling } from './billing.mjs';
import { qrMatrix } from './qr.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const hash = text => createHash('sha256').update(text).digest('hex');
const same = (a,b) => { const x=Buffer.from(a), y=Buffer.from(b); return x.length===y.length && timingSafeEqual(x,y); };
const MAX_BODY = 2 * 1024 * 1024;
export async function createAppServer({ dataDir, tokens, publicBase = 'http://localhost:8787', allowedOrigins = [], requestsPerMinute = 120, aiGenerate = openAIGenerator(), aiEdit = openAIEditor(), billingOptions = {}, billingRequired = true }) {
  const generate = generationGate(aiGenerate);
  const editAI = generationGate(aiEdit);
  const billing = await createBilling({directory:join(dataDir,'billing'),...billingOptions});
  if (!Array.isArray(tokens) || !tokens.length || tokens.some(t => typeof t !== 'string' || t.length < 32)) throw new Error('32자 이상의 관리 토큰이 필요합니다.');
  const base = new URL(publicBase);
  if(billing.provider.mode==='live'&&base.protocol!=='https:')throw new Error('Live payments require HTTPS');
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash || base.pathname !== '/') throw new Error('올바른 서버 기본 주소를 설정해주세요.');
  await mkdir(dataDir, { recursive: true });
  const models=[...new Set((process.env.OPENAI_MODELS || [process.env.OPENAI_MODEL||'gpt-4.1-mini','gpt-4.1','gpt-5.4','gpt-5.5','gpt-6.1-sol'].join(',')).split(',').map(x=>x.trim()).filter(Boolean))];
  if(!models.length)throw new Error('AI 모델 목록이 비어 있습니다.');
  const accounts=openAccounts(join(dataDir,"accounts.sqlite"));
  const records = new Map(), windows = new Map();
  for (const f of await readdir(dataDir)) if (/^[a-f0-9]{64}\.json$/.test(f)) {
    // Fail startup on damaged data rather than silently overwriting published apps.
    const r = JSON.parse(await readFile(join(dataDir,f), 'utf8'));
    parseProject(JSON.stringify(r.project));
    if (f !== r.id + '.json') throw new Error('저장된 앱 ID가 일치하지 않습니다.');
    records.set(r.id, r);
  }
  let queue = Promise.resolve();
  function serial(fn) { const job = queue.catch(() => {}).then(fn); queue = job; return job; }
  async function persist(r) {
    const file = join(dataDir, r.id + '.json'), temp = file + '.' + randomUUID() + '.tmp';
    await writeFile(temp, JSON.stringify(r), { mode: 0o600 });
    await rename(temp, file); records.set(r.id, r);
  }
  const summary = r => ({ id:r.id, projectId:r.project.id, name:r.project.name, slug:r.slug,
    url:base.origin + '/a/' + r.slug, status:r.status, version:r.version, publishedAt:r.publishedAt,
    stats:r.stats, allocation:{ type:'shared', maxProjectBytes:MAX_BODY, requestsPerMinute } });
  function send(res, code, data) { const body=JSON.stringify(data); res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(body); }
  async function body(req) {
    const chunks=[]; let size=0;
    for await (const chunk of req.iterator({destroyOnReturn:false})) { size+=chunk.length; if(size>MAX_BODY) { req.resume(); const e=new Error('앱 크기가 2 MB를 초과했습니다.'); e.status=413; throw e; } chunks.push(chunk); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { const e=new Error('JSON 형식이 올바르지 않습니다.'); e.status=400; throw e; }
  }
  const activeOwners=new Map();
  async function cleanup(owner){
    await serial(async()=>{
      for(const [id,r] of records)if(r.owner===owner){
        await rm(join(dataDir,id+'.json'),{force:true});records.delete(id);
      }
    });
    await billing.removeOwner(owner);accounts.finish(owner);
  }
  for(const {owner} of accounts.pending())await cleanup(owner);
  const server = http.createServer(async (req,res) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    const origin=req.headers.origin;
    if (origin && origin !== base.origin && !allowedOrigins.includes(origin)) { send(res,403,{error:'허용되지 않은 출처입니다.'}); return; }
    if(origin) { res.setHeader('Access-Control-Allow-Origin',origin); res.setHeader('Vary','Origin'); }
    if(req.method==='OPTIONS') { res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS'); res.writeHead(204); res.end(); return; }
    let activeOwner;
    let path;
    try { path=new URL(req.url,'http://localhost').pathname; } catch { send(res,400,{error:'잘못된 주소입니다.'}); return; }
    try {
      if(req.method==='GET'&&path==='/privacy'){
        res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end(privacy().text);return;
      }
      if(req.method==='GET'&&path==='/privacy/ai'){const {ai,ready,version}=privacy();send(res,200,{ai,ready,version});return;}
      if(req.method==='GET' && path==='/health') { send(res,200,{ok:true}); return; }
      if(req.method==='POST'&&path==='/billing/webhook'){
        const input=await body(req);
        if(typeof input?.data?.orderId!=='string'){send(res,400,{error:'주문 ID가 필요합니다.'});return;}
        // Never trust webhook status or amount: re-query the provider using server credentials.
        send(res,200,await billing.webhook(input.data.orderId));return;
      }
      if(req.method==='GET' && ['/checkout','/checkout.js'].includes(path)) {
        res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://js.tosspayments.com; frame-src https:; connect-src 'self' https://*.tosspayments.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; base-uri 'none'; frame-ancestors 'none'");
        res.writeHead(200,{'Content-Type':path.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-store'});
        res.end(await readFile(join(here,path.endsWith('.js')?'checkout.js':'checkout.html')));return;
      }
      if(req.method==='POST' && ['/checkout/session','/checkout/confirm'].includes(path)) {
        const input=await body(req);
        if(path==='/checkout/session')send(res,200,billing.checkout(input.id,input.session));
        else send(res,200,await billing.confirm(input.id,input.session,input.paymentKey,input.amount));
        return;
      }
      if(req.method==='GET' && (path==='/runtime.js' || /^\/a\/[a-f0-9-]{36}$/.test(path))) {
        const js=path==='/runtime.js';
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data: https: http:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
        res.writeHead(200,{'Content-Type':js?'text/javascript; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-store'});
        res.end(await readFile(join(here,js?'runtime.js':'runtime.html'))); return;
      }
      const publicMatch=path.match(/^\/v1\/public\/apps\/([a-f0-9-]{36})$/);
      if(req.method==='GET' && publicMatch) {
        await serial(async () => {
          const r=[...records.values()].find(r=>r.slug===publicMatch[1]);
          if(!r || r.status!=='running') { send(res,404,{error:'현재 실행 중인 앱이 아닙니다.'}); return; }
          const now=Date.now(); let win=windows.get(r.id);
          if(!win || now-win.start>=60000) { win={start:now,count:0}; windows.set(r.id,win); }
          if(++win.count>requestsPerMinute) { res.setHeader('Retry-After','60'); send(res,429,{error:'접속이 많습니다. 잠시 후 다시 시도해주세요.'}); return; }
          const payload={project:r.project,version:r.version};
          const bytes=Buffer.byteLength(JSON.stringify(payload));
          await persist({...r,stats:{views:r.stats.views+1,bytes:r.stats.bytes+bytes}});
          send(res,200,payload);
        }); return;
      }
      if(req.method==='POST'&&['/auth/signup','/auth/login'].includes(path)){
        send(res,200,await accounts.authenticate(path==='/auth/signup',await body(req),owner=>billing.account(owner)));return;
      }
      if(!path.startsWith('/v1/')) { send(res,404,{error:'찾을 수 없습니다.'}); return; }
      const supplied=(req.headers.authorization || '').replace(/^Bearer /,'');
      const token=tokens.find(t=>same(t,supplied));
      const owner=token ? hash(token) : accounts.owner(supplied);
      if(!owner) { send(res,401,{error:'관리 토큰을 확인해주세요.'}); return; }
      if(req.method==="POST"&&path==="/v1/logout"){accounts.logout(supplied);send(res,200,{ok:true});return;}
      if(path==='/v1/account/withdraw'&&req.method==='POST'){
        if(token){send(res,403,{error:'회원 계정에서 이용해주세요.'});return;}
        if(activeOwners.has(owner)){send(res,409,{error:'진행 중인 요청이 끝난 뒤 다시 시도해주세요.'});return;}
        accounts.beginRemoval(owner);await cleanup(owner);send(res,200,{ok:true});return;
      }
      activeOwner=owner;activeOwners.set(owner,(activeOwners.get(owner)||0)+1);
      const account=await billing.account(owner);
      const model=models.includes(account.model)?account.model:models[0];
      const summaryWallet=()=>({...billing.summary(owner),model,models});
      if(path==='/v1/billing/model'&&req.method==='POST'){
        const input=await body(req);
        if(!models.includes(input.model)){send(res,400,{error:'지원하지 않는 모델입니다.'});return;}
        await billing.selectModel(owner,input.model);send(res,200,{ok:true});return;
      }
      if(req.method==='GET' && path==='/v1/billing') {send(res,200,summaryWallet());return;}
      if(req.method==='POST' && path==='/v1/billing/orders') {
        const input=await body(req),order=await billing.create(owner,input.packId);
        send(res,200,{id:order.id,url:base.origin+'/checkout#'+new URLSearchParams({id:order.id,session:order.session})});return;
      }
      const billMatch=path.match(/^\/v1\/billing\/orders\/([a-f0-9-]{36})\/(reconcile|refund)$/);
      if(req.method==='POST'&&billMatch){send(res,200,await billing[billMatch[2]](owner,billMatch[1]));return;}
      const qrMatch=path.match(/^\/v1\/apps\/([a-f0-9]{64})\/qr$/);
      if(req.method==='GET'&&qrMatch){const r=records.get(qrMatch[1]);if(!r||r.owner!==owner){send(res,404,{error:'앱을 찾을 수 없습니다.'});return;}const url=summary(r).url;send(res,200,{url,matrix:qrMatrix(url)});return;}
      if(req.method==='POST' && ['/v1/ai/generate','/v1/ai/edit'].includes(path)) {
        const input=await body(req), controller=new AbortController();
        const policy=privacy();
        if(!policy.ready||input.transferConsent!==policy.version){send(res,403,{error:'AI 국외 이전 안내 설정 및 동의가 필요합니다.'});return;}
        const editing=path.endsWith('/edit');
        if(editing){try{input.project=parseProject(JSON.stringify(input.project));input.name=input.project.name;}catch{send(res,400,{error:'편집할 앱이 올바르지 않습니다.'});return;}}
        const disconnected=()=>{if(!res.writableEnded)controller.abort();};
        res.on?.('close',disconnected);
        try {
          const produce=async()=>parseProject(JSON.stringify(await (editing?editAI:generate)(owner,{...input,selectedModel:model},controller.signal)));
          const {requestId,...payload}=input;
          const project=billingRequired?await billing.run(owner,requestId,hash(JSON.stringify({path,payload})),produce,policy.version):await produce();
          if(!controller.signal.aborted)send(res,200,{project,balance:billing.summary(owner).balance});
        }
        finally {res.off?.('close',disconnected);}
        return;
      }
      if(req.method==='GET' && path==='/v1/apps') { send(res,200,{apps:[...records.values()].filter(r=>r.owner===owner).map(summary)}); return; }
      if(req.method==='POST' && path==='/v1/apps/publish') {
        const input=await body(req); let project;
        try { project=parseProject(JSON.stringify(input.project)); } catch(e) { send(res,400,{error:e.message}); return; }
        const digest=hash(JSON.stringify(project)), id=hash(owner+':'+project.id);
        await serial(async () => {
          const old=records.get(id);
          if(!old && [...records.values()].filter(r=>r.owner===owner).length>=50) { send(res,409,{error:'앱은 최대 50개까지 게시할 수 있습니다.'}); return; }
          if(old?.digest===digest && old.status==='running') { send(res,200,summary(old)); return; }
          const r={ id,owner,project,digest,slug:old?.slug || randomUUID(),status:'running',
            version:(old?.version || 0)+(old?.digest===digest?0:1),publishedAt:new Date().toISOString(),
            stats:old?.stats || {views:0,bytes:0} };
          await persist(r); send(res,200,summary(r));
        }); return;
      }
      const toggle=path.match(/^\/v1\/apps\/([a-f0-9]{64})\/(start|stop)$/);
      if(req.method==='POST' && toggle) {
        await serial(async () => {
          const r=records.get(toggle[1]);
          if(!r || r.owner!==owner) { send(res,404,{error:'앱을 찾을 수 없습니다.'}); return; }
          const updated={...r,status:toggle[2]==='start'?'running':'stopped'};
          await persist(updated); send(res,200,summary(updated));
        }); return;
      }
      send(res,404,{error:'찾을 수 없습니다.'});
    } catch(e) { if(!res.headersSent) send(res,e.status||500,{error:e.status?e.message:'서버 처리에 실패했습니다. 기존 게시본은 유지됩니다.'}); else res.end(); } finally {if(activeOwner){const n=activeOwners.get(activeOwner)-1;if(n)activeOwners.set(activeOwner,n);else activeOwners.delete(activeOwner);}}
  });
  server.requestTimeout=15000; server.headersTimeout=10000;
  server.once('close',()=>accounts.close());
  return server;
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const dataDir=resolve(process.env.DATA_DIR || join(here,'data'));
  const configFile=resolve(process.env.SERVER_CONFIG || join(here,'config.local.json'));
  const config=JSON.parse(await readFile(configFile,'utf8'));
  const host=process.env.HOST || config.host || '127.0.0.1', port=Number(process.env.PORT || config.port || 8787);
  const server=await createAppServer({dataDir,tokens:config.tokens,publicBase:process.env.PUBLIC_BASE_URL || config.publicBase,
    allowedOrigins:config.allowedOrigins || [],billingOptions:{...(config.creditPacks?{packs:config.creditPacks}:{}),...(config.aiCreditCost?{cost:config.aiCreditCost}:{})}});
  server.listen(port,host,()=>console.log('App server listening on '+host+':'+port));
}
