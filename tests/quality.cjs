const vm=require('node:vm'), fs=require('node:fs'), assert=require('node:assert/strict'), {webcrypto}=require('node:crypto');
const memory=fs.readFileSync('docs/memory.js','utf8');
const {chooseReplyMode, memoryBudgetForMode, modelQuestion, composeMemory, selectMemory}=vm.runInNewContext(memory+'\n({chooseReplyMode,memoryBudgetForMode,modelQuestion,composeMemory,selectMemory})');
const hist=[{role:'user',text:'次の案も見たい'},{role:'model',text:'大鳥居の旧SEGA本社のガラス張りを背面に配置する案です。'}];
assert.equal(chooseReplyMode('gemini','こんにちは！'), 'quick');
for(const q of ['どう思う？','それで？','違うのだ','最新のモデルは？','覚えて：案件Aの納期は金曜','はい']) assert.equal(chooseReplyMode('gemini',q,hist),'quality');
assert.equal(chooseReplyMode('quick','複雑な技術設計',hist),'quick');
assert.equal(chooseReplyMode('gemini','個人の質問',hist,'公開検索語'),'gemini');
assert.equal(chooseReplyMode('stream','何か聞きたい',hist),'stream');
assert.equal(memoryBudgetForMode('quality',30000),16000);
assert.equal(memoryBudgetForMode('quality',4000),4000);
assert.equal(memoryBudgetForMode('quick',30000),5000);
assert.equal(modelQuestion('個人の質問','gemini','公開検索語'),'個人の質問');
assert.equal(modelQuestion('相談','openai'),'相談');
assert(modelQuestion('それで？','quality').includes('直前の話題'));
const facts = ['基本情報','ずんだもん口調を希望','# 案件SEGA','大鳥居の旧SEGA本社のガラス張りを使う',
  '# その他', ...Array.from({length:500},(_,i)=>'保留中のタスクと納期に関する長い参考記録のサンプル '+i),'最新の決定'].join('\n');
assert(selectMemory(facts,'それで？',hist,2600).includes('大鳥居の旧SEGA本社'));
assert(composeMemory(facts,'それで？',hist,[],30000,16000).length>10000);
assert(composeMemory(facts,'全件',hist,[],2000,16000).length<=2000);
const shortCorpus='基本情報\n'+Array.from({length:120},(_,i)=>'案件の参考資料 '+i+'：詳細を保持して検討する').join('\n');
assert.equal(composeMemory(shortCorpus,'相談',[],[],30000,16000),shortCorpus);
assert(!composeMemory('案件Aの納期は金曜','訂正：案件Aの納期は月曜',[],[],30000,16000).includes('金曜'));

// Mock the actual PWA send entry point, without real credentials or API calls.
(async()=>{
  const elements=new Map(), calls=[], logs=[], messages=[], toasts=[];
  const doc={getElementById(id){if(!elements.has(id))elements.set(id,{value:'',hidden:false,textContent:'',disabled:false,style:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){}});return elements.get(id);}};
  doc.getElementById('searchBox').hidden=true;
  doc.getElementById('engine').value='gemini';
  const config={gasUrl:'https://local.invalid/mock',apiToken:'mock',maxHistoryMessages:24,autoSync:false,useContext:true};
  const ctx={document:doc,localStorage:{getItem:()=>JSON.stringify(config),setItem:()=>{}},navigator:{onLine:true},performance,crypto:webcrypto,TextEncoder,console, setTimeout:()=>0,clearTimeout(){}, fetch:async(url,options)=>{
     const q=JSON.parse(options.body);calls.push(q);
     const result=q.action==='getContext'?{ok:true,text:shortCorpus,version:'v1'}:{ok:true,provider:'gemini',assistantMessage:{text:'模擬応答',model:q.mode==='quality'?'gemini-helium':'gemini-flash-lite-latest'}};
     return {ok:true,text:async()=>JSON.stringify(result)};
   }, ContextDB:{
      addMessage: async record=>{logs.push({...record});return {...record,id:record.id||'m'+logs.length};},
      getThread:async()=>({title:'会話テスト'}),readNotes:async()=>[],setMeta:async()=>{},
      markMessagesSynced:async()=>{},updateMessage:async()=>{}
   }};
  ctx.window=ctx;
  vm.createContext(ctx);
  vm.runInContext(memory,ctx);
  const orig=fs.readFileSync('docs/app.js','utf8');
  const instrumented=orig.replace(/\n  init\(\);\n\}\)\(\);\s*$/, `
    appendTypingIndicator=()=>{};removeTypingIndicator=()=>{};renderMessages=()=>{};
    reloadThreads=async()=>{};updateUIStatus=async()=>{};appendLatest=()=>{};autoResizeTextarea=()=>{};
    updateGptOption=()=>{};queueSync=()=>{};showToast=x=>window.testToasts.push(x);
    window.testApp={handleSend,settings,async setState(history){currentThreadId='thread';currentMessages=history;contextCache={scope:await cacheScope(),text:window.testCorpus,fetchedAt:new Date().toISOString()};}};
  })();`);
  assert.notEqual(orig,instrumented);
  ctx.testToasts=toasts;ctx.testCorpus=shortCorpus;
  vm.runInContext(instrumented,ctx);
  assert.equal(ctx.testApp.settings.maxHistoryMessages,48);
  for(let i=0;i<60;i++)messages.push({id:'prior'+i,role:i%2?'model':'user',text:'過去 '+i});
  await ctx.testApp.setState(messages);
  doc.getElementById('composerInput').value='それで？';
  await ctx.testApp.handleSend();
  let q=calls.at(-1);
  assert.equal(q.action,'fastChatV1');assert.equal(q.mode,'quality');
  assert.equal(q.messages.length,48);assert.equal(q.messages.at(-1).text,'過去 59');
  assert.equal(q.contextText,shortCorpus);assert.equal(q.newsQuery,'');assert(q.userMessage.text.includes('直前の話題'));
  assert.equal(logs.find(m=>m.role==='user').text,'それで？');
  assert.equal(q.persistLog,false);
  ctx.testApp.settings.useContext=false;
  doc.getElementById('engine').value='quick';
  doc.getElementById('composerInput').value='質問';
  await ctx.testApp.handleSend();
  assert.equal(calls.at(-1).mode,'quick');assert.equal(calls.at(-1).contextText,'');
  doc.getElementById('engine').value='gemini';
  doc.getElementById('searchBox').hidden=false;
  doc.getElementById('newsTerm').value='公開情報';
  doc.getElementById('composerInput').value='個人的な質問';
  await ctx.testApp.handleSend();
  assert.equal(calls.at(-1).mode,'gemini');assert.equal(calls.at(-1).newsQuery,'公開情報');assert.equal(calls.at(-1).userMessage.text,'個人的な質問');
  console.log('Quality routing, followup recall, 48-message history, original log, Context OFF, explicit search isolation PASS');
})().catch(err=>{console.error(err);process.exitCode=1});
