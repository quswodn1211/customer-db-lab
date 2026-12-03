import test from 'node:test';
import assert from 'node:assert/strict';
import {applyEdits} from '../server/ai-edit.mjs';
import {initialProject} from '../src/model.mjs';
test('AI edit preserves app identity, unmentioned widgets and images',()=>{
  const p=initialProject(),s=p.screens[0],w=s.widgets[0];s.widgets[2].uri='https://example.com/image.png';
  const r=applyEdits(p,[{type:'set',screenId:s.id,widgetId:w.id,field:'text',value:'"바뀐 제목"'}]);
  assert.equal(r.id,p.id);assert.equal(r.screens[0].widgets[0].text,'바뀐 제목');assert.equal(p.screens[0].widgets[0].text,w.text);assert.deepEqual(r.screens[0].widgets.slice(1),s.widgets.slice(1));
});
test('AI edit rejects arbitrary properties, unsafe actions and unknown targets',()=>{
  const p=initialProject(),op={type:'set',screenId:p.screens[0].id,widgetId:p.screens[0].widgets[0].id,field:'id',value:'"new"'};
  assert.throws(()=>applyEdits(p,[op]));assert.throws(()=>applyEdits(p,[{...op,field:'action',value:JSON.stringify({type:'url',value:'javascript:alert(1)'})}]));
  assert.throws(()=>applyEdits(p,[{...op,screenId:'missing'}]));assert.throws(()=>applyEdits(p,[]));
});
