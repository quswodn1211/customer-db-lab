import { parseProject, uid } from '../src/model.mjs';

const object = properties => ({type:'object',additionalProperties:false,properties,required:Object.keys(properties)});
const string = {type:'string'};
const number = {type:'number'};
export const blueprintSchema = object({screens:{type:'array',items:object({
  key:string,name:string,background:string,widgets:{type:'array',items:object({
    type:{type:'string',enum:['text','button','image','box']},text:string,
    x:number,y:number,width:number,height:number,fontSize:number,radius:number,color:string,background:string,
    action:object({type:{type:'string',enum:['none','navigate','message','url']},value:string})
  })}
})}});
const error=(message,status=502)=>Object.assign(new Error(message),{status});
export function validatePrompt(name,prompt) {
  if(typeof name!=='string'||!name.trim()||name.trim().length>60) throw error('앱 제목을 1~60자로 입력해주세요.',400);
  if(typeof prompt!=='string'||!prompt.trim()||prompt.length>3000) throw error('요청 내용을 1~3000자로 입력해주세요.',400);
}
export function blueprintToProject(blueprint,name) {
  const invalid=()=>{throw error('AI 결과를 적용할 수 없습니다. 다시 생성해주세요.');};
  if(!blueprint||!Array.isArray(blueprint.screens)||!blueprint.screens.length||blueprint.screens.length>5) invalid();
  const ids=new Map();
  for(const s of blueprint.screens) {
    if(typeof s.key!=='string'||!s.key||ids.has(s.key)||typeof s.name!=='string'||s.name.length>60
      ||!Array.isArray(s.widgets)||s.widgets.length>30) invalid();
    ids.set(s.key,uid());
  }
  const project={schemaVersion:1,id:uid(),name:name.trim(),screens:blueprint.screens.map(s=>({id:ids.get(s.key),name:s.name,background:s.background,
    widgets:s.widgets.map(w=>{
      if(!w || typeof w.text!=='string'||w.text.length>1000||!w.action||typeof w.action.value!=='string'||w.action.value.length>2000) invalid();
      if(!['x','y','width','height','fontSize','radius'].every(k=>Number.isFinite(w[k]))) invalid();
      if(w.x<0||w.y<0||w.width<24||w.height<24||w.x+w.width>360||w.y+w.height>640||w.fontSize<8||w.fontSize>72||w.radius<0||w.radius>100) invalid();
      if(w.action.type==='navigate'&&!ids.has(w.action.value)) invalid();
      // Construct an allowlisted object; discard unknown instructions, URLs and code.
      return {id:uid(),type:w.type,text:w.text,x:w.x,y:w.y,width:w.width,height:w.height,fontSize:w.fontSize,radius:w.radius,
        color:w.color,background:w.background,uri:'',action:{type:w.action.type,value:w.action.type==='navigate'?ids.get(w.action.value):w.action.value}};
    })}))};
  try {return parseProject(JSON.stringify(project));} catch {invalid();}
}
export function openAIGenerator({apiKey=process.env.OPENAI_API_KEY,model=process.env.OPENAI_MODEL,fetchImpl=fetch}={}) {
  return async ({name,prompt,signal,selectedModel=model})=>{
    validatePrompt(name,prompt);
    if(!apiKey||!selectedModel) throw error('서버에 AI API 키와 모델을 설정해주세요.',503);
    let response;
    try {
      response=await fetchImpl('https://api.openai.com/v1/responses',{method:'POST',signal,
        headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
        body:JSON.stringify({model:selectedModel,store:false,max_output_tokens:7000,
          instructions:'Create a Korean no-code mobile app blueprint. Return only the requested schema. Canvas 360x640. 1-5 screens, at most 30 widgets each. All widgets inside canvas; width/height >=24, fontSize 8-72, radius 0-100. Colors six-digit hex. Screen keys unique; navigate actions reference keys. Use text, button, image placeholder, box only. No code, APIs, forms, authentication, external resources or server operations. Do not claim unsupported features work. Prefer concise UI labels. Use none with empty value when no action. Only use http(s) URLs explicitly requested by the user. Do not include tutorial or usage explanations.',
          input:JSON.stringify({name:name.trim(),request:prompt.trim()}),
          text:{format:{type:'json_schema',name:'app_blueprint',strict:true,schema:blueprintSchema}}})});
    } catch(e) { if(signal?.aborted) throw error('생성이 취소되었거나 시간이 초과되었습니다.',504); throw error('AI 서비스에 연결하지 못했습니다.'); }
    if(!response.ok) throw error(response.status===429?'AI 사용량 한도에 도달했습니다.':'AI 서비스 요청에 실패했습니다.',response.status===429?429:502);
    const data=await response.json();
    if(data.status!=='completed') throw error('AI 생성이 완료되지 않았습니다. 다시 시도해주세요.');
    const parts=(data.output||[]).flatMap(x=>x.content||[]);
    if(parts.some(p=>p.type==='refusal')) throw error('해당 요청으로 앱을 생성할 수 없습니다.',422);
    const text=parts.filter(p=>p.type==='output_text').map(p=>p.text).join('');
    if(!text||text.length>200000) throw error('AI 응답 형식이 올바르지 않습니다.');
    let blueprint;try{blueprint=JSON.parse(text);}catch{throw error('AI 응답 형식이 올바르지 않습니다.');}
    return blueprintToProject(blueprint,name);
  };
}

export function generationGate(generate,{limit=10,now=Date.now,timeoutMs=60000}={}) {
  const owners=new Map();let active=0;
  return async(owner,input,signal)=>{
    validatePrompt(input?.name,input?.prompt);
    let state=owners.get(owner);
    if(!state||now()-state.start>=3600000) {state={start:now(),count:0,busy:false};owners.set(owner,state);}
    if(state.busy||active>=2) throw error('생성 중입니다. 잠시 후 다시 시도해주세요.',429);
    if(state.count>=limit) throw error('시간당 AI 생성 횟수를 초과했습니다.',429);
    state.count++;state.busy=true;active++;
    const controller=new AbortController();const abort=()=>controller.abort();
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
    const timer=setTimeout(abort,timeoutMs);
    try {
      const result=await generate({...input,signal:controller.signal});
      if(controller.signal.aborted) throw error('생성이 취소되었거나 시간이 초과되었습니다.',504);
      return result;
    } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);state.busy=false;active--;}
  };
}
