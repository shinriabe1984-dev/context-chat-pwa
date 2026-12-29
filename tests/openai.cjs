const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
let status=200, requests=[];
const props={OPENAI_API_KEY:'dummy',OPENAI_MODEL:'example'};
const handle=vm.runInNewContext(fs.readFileSync('gas/OpenAI.gs','utf8')+'\nhandleOpenAI_',{
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},
  UrlFetchApp:{fetch:(url,opt)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    requests.push(JSON.parse(opt.payload));
    return {getResponseCode:()=>status,getContentText:()=>JSON.stringify({status:'completed',output:[
      {type:'reasoning'},{type:'message',content:[{type:'output_text',text:'OK'}]}]})};
  }}
});
const q={provider:'openai',messages:[{role:'model',text:'prior'}],userMessage:{text:'question'},useContext:false,contextText:'private'};
assert(!handle(q).ok);assert.equal(requests.length,0);
props.OPENAI_GRANT_ONLY_CONFIRMED='yes';
assert(!handle({...q,messages:[{role:'system',text:'test'}]}).ok);
assert.equal(handle(q).assistantMessage.text,'OK');
assert.equal(requests[0].input[0].role,'assistant');
assert.equal(requests[0].input[1].content,'question');
assert.equal(requests[0].store,false);
status=429;
assert(!handle({...q,useContext:true}).ok);
assert(requests[1].input[1].content.includes('private'));
assert.equal(requests.length,2);
console.log('Disabled by default, validation, roles, context, 429 no retries PASS');
