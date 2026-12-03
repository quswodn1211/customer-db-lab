import test from 'node:test';
import assert from 'node:assert/strict';
import { blueprintToProject,openAIGenerator,generationGate } from '../server/ai.mjs';
import { initialProject,parseProject } from '../src/model.mjs';
function blueprint() {
  const p=initialProject();return {screens:p.screens.map((s,i)=>({key:'screen'+i,name:s.name,background:s.background,
    widgets:s.widgets.map(({id,uri,...w})=>w)}))};
}
test('AI blueprint produces a validated fresh project, dropping unknown code and images',()=>{
  const b=blueprint();b.screens[0].widgets[0].code='evil()';b.screens[0].widgets[0].uri='https://example.com';
  const p=blueprintToProject(b,'제목');assert.equal(p.name,'제목');assert.equal(p.screens[0].widgets[0].uri,'');
  assert.equal(p.screens[0].widgets[0].code,undefined);assert.deepEqual(parseProject(JSON.stringify(p)),p);
  assert.notEqual(p.id,blueprintToProject(b,'제목').id);
});
test('AI result rejects invalid geometry, links, references and oversized screen sets',()=>{
  for(const mutate of [b=>b.screens[0].widgets[0].width=999,
    b=>b.screens[0].widgets[0].action={type:'url',value:'javascript:alert(1)'},
    b=>b.screens[0].widgets[0].action={type:'navigate',value:'missing'},
    b=>b.screens.push(b.screens[0]),b=>b.screens=[]]) {
    const b=blueprint();mutate(b);assert.throws(()=>blueprintToProject(b,'제목'));
  }
});
test('provider request uses server key, strict schema and no stored response',async()=>{
  let request;
  const gen=openAIGenerator({apiKey:'test-secret',model:'configured-model',fetchImpl:async(url,options)=>{
    request={url,...options};return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(blueprint())}]}]})};
  }});
  const p=await gen({name:'테스트',prompt:'소개 앱'});assert.equal(p.name,'테스트');
  assert.equal(request.url,'https://api.openai.com/v1/responses');
  const body=JSON.parse(request.body);assert.equal(body.store,false);assert.equal(body.text.format.strict,true);assert.ok(!JSON.stringify(p).includes('test-secret'));
});
test('missing config, refusal and incomplete output have actionable errors',async()=>{
  await assert.rejects(openAIGenerator({apiKey:'',model:''})({name:'앱',prompt:'요청'}),e=>e.status===503);
  for(const response of [{status:'incomplete',output:[]},{status:'completed',output:[{content:[{type:'refusal'}]}]}]) {
    const gen=openAIGenerator({apiKey:'test',model:'test',fetchImpl:async()=>({ok:true,json:async()=>response})});
    await assert.rejects(gen({name:'앱',prompt:'요청'}));
  }
});
test('gate limits attempts and rejects concurrent owner requests',async()=>{
  let finish;const gate=generationGate(()=>new Promise(r=>{finish=r;}),{limit:1});
  const pending=gate('owner',{name:'앱',prompt:'요청'});
  await assert.rejects(gate('owner',{name:'앱',prompt:'요청'}),e=>e.status===429);
  finish(initialProject());await pending;
  await assert.rejects(gate('owner',{name:'앱',prompt:'요청'}),e=>e.status===429);
});
test('cancelled requests never return a candidate and release the busy slot',async()=>{
  const gate=generationGate(async()=>initialProject());const ctrl=new AbortController();ctrl.abort();
  await assert.rejects(gate('owner',{name:'앱',prompt:'요청'},ctrl.signal),e=>e.status===504);
  assert.ok((await gate('owner',{name:'앱',prompt:'다음 요청'})).screens);
});
