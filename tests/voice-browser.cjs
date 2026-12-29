const assert=require('node:assert/strict'),{chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const base=path.resolve('docs');
const server=http.createServer((req,res)=>{
 const p=path.join(base,new URL(req.url,'http://localhost').pathname==='/'?'index.html':new URL(req.url,'http://localhost').pathname);
 if(!p.startsWith(base)||!fs.existsSync(p)){res.statusCode=404;res.end();return;}
 res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':p.endsWith('.html')?'text/html':p.endsWith('.png')?'image/png':'application/json');res.end(fs.readFileSync(p));
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+'/';
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
 const page=await ctx.newPage(), calls=[];
 await page.route('https://script.google.com/macros/s/test/exec',async route=>{
  const q=JSON.parse(route.request().postData());calls.push(q);
  const out=q.action==='getContext'?{ok:true,text:'保存済みの商談コンテキスト',version:'v1'}:q.action==='fastChatV1'?{ok:true,provider:'gemini',assistantMessage:{id:'reply-'+calls.length,text:'模擬音声回答',model:'gemini-helium'}}:{ok:true,acceptedIds:(q.logs||[]).map(x=>x.id)};
  await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(out)});
 });
 await page.addInitScript(()=>{
  localStorage.setItem('ctx_chat_settings_v1',JSON.stringify({gasUrl:'https://script.google.com/macros/s/test/exec',apiToken:'dummy',autoSync:false,useContext:true,conversationQualityV10:true}));
  window.confirm=()=>true;window.mockSpeech=[];
  window.SpeechRecognition=class{start(){window.rec=this;}abort(){this.onend?.();}};
  Object.defineProperty(window,'speechSynthesis',{value:{speak(u){window.mockSpeech.push(u.text);setTimeout(()=>u.onend?.(),200);},cancel(){}}});
 });
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.waitForFunction(()=>!!window.ContextDB&&document.getElementById('btnSend'));
 await page.click('#voiceStart');await page.waitForFunction(()=>!!window.rec);
 await page.evaluate(()=>window.rec.onresult({results:[[{transcript:'この続きは？'}]]}));
 await page.waitForFunction(()=>window.mockSpeech.includes('模擬音声回答'));
 assert(calls.some(q=>q.action==='fastChatV1'&&q.mode==='quality'&&q.contextText.includes('保存済み')&&!q.persistLog));
 assert.equal(await page.evaluate(async()=> (await ContextDB.getAllMessages()).filter(m=>m.text==='この続きは？').length),1);
 await page.click('#voiceStop');assert(await page.locator('#voiceStart').isVisible());
 assert.equal(errors.length,0,JSON.stringify(errors));
 console.log('PASS browser voice -> existing send path -> GAS mock -> reply -> speech; original user log preserved');
 await ctx.close();
 const native=await browser.newContext({serviceWorkers:'block'}), np=await native.newPage();const nerrors=[];
 np.on('pageerror',e=>nerrors.push(e.message));
 await np.route('https://script.google.com/macros/s/test/exec',async r=>r.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({ok:true,text:'保存済み',version:'v1'})}));
 await np.addInitScript(()=>{
  window.pendingRows=[{id:'usr_existing',threadId:'thread_voice',threadTitle:'音声履歴',role:'user',text:'既存の発言',ts:'2026-12-29T00:00:00Z'}];
  window.ContextNative={
   previousConfig:()=>JSON.stringify({url:'https://script.google.com/macros/s/test/exec',token:'dummy'}),
   isRunning:()=>!!window.started,state:()=>window.started?'聞き取り中':'停止中',
   pending:()=>JSON.stringify(window.pendingRows),
   ack:(u,t,ids)=>{const set=new Set(JSON.parse(ids));window.pendingRows=window.pendingRows.filter(r=>!set.has(r.id));},
   start:d=>{window.started=JSON.parse(d);}, stop:()=>{window.started=null;},notificationSettings:()=>{window.notificationOpened=true;}
  };
 });
 await np.goto(url);await np.waitForFunction(()=>window.pendingRows.length===0);
 assert.equal(await np.evaluate(async()=> (await ContextDB.getAllMessages()).filter(m=>m.id==='usr_existing').length),1);
 await np.check('#voiceLine');await np.check('#voiceSave');await np.click('#voiceNotifications');await np.waitForFunction(()=>window.notificationOpened===true);
 await np.click('#voiceStart');await np.waitForFunction(()=>!!window.started);
 const config=await np.evaluate(()=>window.started);assert(config.alerts&&config.record&&config.token==='dummy');assert(config.history.some(m=>m.text==='既存の発言'));
 await np.waitForFunction(()=>!document.getElementById('voiceStop').hidden);
 await np.click('#voiceStop');await np.waitForFunction(()=>!window.started);
 assert.equal(nerrors.length,0,JSON.stringify(nerrors));
 console.log('PASS native bridge: existing config, history import, LINE settings route, session start/stop');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
