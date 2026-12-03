import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createAppServer} from '../server/server.mjs';
test('signup grants once and authenticated sessions isolate wallets',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'signup-'));
 const server=await createAppServer({dataDir:dir,tokens:['a'.repeat(64)]});
 try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const call=(path,body,token)=>fetch('http://127.0.0.1:'+server.address().port+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+(token||''),'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
 const user={name:'tester',password:'test-password-123'};
 const replies=await Promise.all([call('/auth/signup',user),call('/auth/signup',user)]);
 assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
 const {token}=await replies.find(r=>r.ok).json();
 assert.equal((await (await call('/v1/billing',null,token)).json()).balance,5);
 assert.equal((await call('/auth/login',{...user,password:'invalid-password'})).status,401);
 const model=(await (await call('/v1/billing',null,token)).json()).models.at(-1);
 await call('/v1/billing/model',{model},token);
 const other=await (await call('/auth/signup',{...user,name:'other'})).json();
 assert.notEqual((await (await call('/v1/billing',null,other.token)).json()).model,model);
 await call('/v1/logout',{},token);
 assert.equal((await call('/v1/billing',null,token)).status,401);
 const again=await (await call('/auth/login',user)).json();
 const wallet=await (await call('/v1/billing',null,again.token)).json();
 assert.equal(wallet.balance,5);assert.equal(wallet.model,model);
 assert.equal((await call('/privacy')).status,200);
 assert.equal((await call('/v1/account/withdraw',{},again.token)).status,200);
 assert.equal((await call('/v1/billing',null,again.token)).status,401);
 assert.equal((await call('/auth/login',user)).status,401);
 assert.equal((await call('/v1/billing',null,other.token)).status,200);
 }finally{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
});
