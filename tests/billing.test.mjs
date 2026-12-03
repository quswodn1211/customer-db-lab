import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBilling,tossProvider} from '../server/billing.mjs';
async function harness(t){
  const directory=await mkdtemp(join(tmpdir(),'studio-billing-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const payments=new Map();let confirms=0;
  const provider={mode:'test',enabled:true,clientKey:'test_ck_mock',lookup:async o=>{if(!payments.has(o.id))throw new Error('not found');return payments.get(o.id);},
    confirm:async(o,key)=>{confirms++;const p={orderId:o.id,paymentKey:key,totalAmount:o.amount,currency:'KRW',status:'DONE'};payments.set(o.id,p);return p;},
    cancel:async o=>{const p={...payments.get(o.id),status:'CANCELED'};payments.set(o.id,p);return p;}};
  const options={directory,provider,packs:[{id:'one',amount:1000,credits:2}]},b=await createBilling(options);
  const charge=async(owner='A')=>{const o=await b.create(owner,'one');await b.confirm(o.id,o.session,'key_'+o.id,1000);return o;};
  return {b,charge,options,payments,confirms:()=>confirms};
}
test('amount/session validation, provider confirmation and duplicate confirmation',async t=>{
  const {b,confirms}=await harness(t),o=await b.create('A','one');
  await assert.rejects(b.confirm(o.id,'wrong','key',1000),{status:401});
  await assert.rejects(b.confirm(o.id,o.session,'key',1));assert.equal(confirms(),0);
  await Promise.all([b.confirm(o.id,o.session,'key',1000),b.confirm(o.id,o.session,'key',1000)]);
  assert.equal(confirms(),1);assert.equal(b.summary('A').balance,2);assert.equal(b.summary('B').balance,0);
});
test('successful requests debit once, replay results, reject mismatched replay',async t=>{
  const {b,charge}=await harness(t);await charge();let calls=0;
  const id='request_1234567890';const run=()=>b.run('A',id,'same',async()=>{calls++;return {result:'ok'};});
  assert.deepEqual(await run(),{result:'ok'});await run();assert.equal(calls,1);assert.equal(b.summary('A').balance,1);
  await assert.rejects(b.run('A',id,'different',()=>{}),{status:409});
});
test('failures release credits and concurrent requests cannot overspend',async t=>{
  const {b,charge}=await harness(t);await charge();
  await assert.rejects(b.run('A','failed_1234567890','x',async()=>{throw new Error('AI unavailable');}));assert.equal(b.summary('A').balance,2);
  const results=await Promise.allSettled([0,1,2].map(i=>b.run('A','parallel_1234567890'+i,'x',async()=>({ok:true}))));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,2);assert.equal(b.summary('A').balance,0);
});
test('refund requires owner and fully unused credits; persistence keeps result',async t=>{
  const {b,charge,options}=await harness(t);const o=await charge();
  await assert.rejects(b.refund('B',o.id),{status:404});
  await b.run('A','request_1234567890','x',async()=>({ok:true}));await assert.rejects(b.refund('A',o.id),{status:409});
  const other=await charge();await b.refund('A',other.id);await b.refund('A',other.id);assert.equal(b.summary('A').balance,1);
  const reloaded=await createBilling(options);assert.equal(reloaded.summary('A').balance,1);
  assert.deepEqual(await reloaded.run('A','request_1234567890','x',()=>{throw new Error('should replay');}),{ok:true});
});
test('reconciliation credits provider-approved order exactly once',async t=>{
  const {b,payments}=await harness(t);const o=await b.create('A','one');payments.set(o.id,{orderId:o.id,paymentKey:'key',totalAmount:1000,currency:'KRW',status:'DONE'});
  await b.reconcile('A',o.id);await b.reconcile('A',o.id);assert.equal(b.summary('A').balance,2);
});
test('live keys cannot be used in test mode and disabled mode never charges',()=>{
  assert.equal(tossProvider({mode:'test',secret:'live_sk_secret',clientKey:'live_ck_key'}).enabled,false);
  assert.equal(tossProvider({mode:'disabled',secret:'live_sk_secret',clientKey:'live_ck_key'}).enabled,false);
});
