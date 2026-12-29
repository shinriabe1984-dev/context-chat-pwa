const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try {
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:360,height:760},permissions:['clipboard-read','clipboard-write']});
  page.setDefaultTimeout(4000);
  const calls=[];
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.hostname!=='localhost')return r.abort();
   if(u.pathname!=='/mock')return r.fulfill({path:'docs'+(u.pathname==='/'?'/index.html':u.pathname)});
   const q=r.request().postDataJSON();
   calls.push(q);
   await r.fulfill({json:{ok:true,text:'記憶データ',provider:'gemini',assistantMessage:{text:'確認しました'}}});
  });
  await page.addInitScript(()=>localStorage.ctx_chat_settings_v1=JSON.stringify({gasUrl:location.origin+'/mock',apiToken:'mock',autoSync:false}));
  await page.goto('http://localhost:8744/');
  await page.waitForFunction(()=>document.querySelector('#contextMetaHint').textContent.includes('取得')&&!document.querySelector('#contextMetaHint').textContent.includes('未取得'));
  async function ask(s){
   await page.selectOption('#engine','chatgpt');
   await page.fill('#composerInput',s);
   await page.click('#btnSend');
   assert.equal(await page.inputValue('#gptPreview'),s);
   assert.equal(await page.getAttribute('#gptOpen','href'),'https://chatgpt.com/');
   assert(await page.evaluate(()=>gptSheet.scrollWidth<=gptSheet.clientWidth));
  }
  await ask('相談内容');
  assert.equal(await page.locator('#engine option[value=openai]').count(),0);
  await page.waitForFunction(()=>sessionStorage.gptDraft);
  await page.reload();
  await page.waitForSelector('#gptSheet[open]');
  assert.equal(await page.inputValue('#gptPreview'),'相談内容');
  await page.check('#gptMemory');
  await page.waitForFunction(()=>gptPreview.value.includes('記憶データ'));
  await page.click('#gptCopy');
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await page.inputValue('#gptPreview'));
  await page.fill('#gptAnswer','一つ目の回答');
  await page.click('#gptSave');
  await page.getByText('一つ目の回答',{exact:true}).waitFor();
  await ask('二つ目');
  await page.check('#gptRecent');
  assert((await page.inputValue('#gptPreview')).includes('一つ目の回答'));
  await page.click('#gptClose');
  assert.equal(await page.inputValue('#composerInput'),'二つ目');
  assert(calls.every(c=>c.action==='getContext'));
  await page.selectOption('#engine','gemini');
  await page.click('#btnSend');
  await page.getByText('確認しました',{exact:true}).waitFor();
  assert.equal(calls.at(-1).messages[1].text,'一つ目の回答');
  await page.click('#btnToggleContext');
  await ask('三つ目');
  assert(await page.isDisabled('#gptMemory'));
  await page.click('#gptClose');
  await page.evaluate(async()=>{
    const c=await ContextDB.getMeta('masterContextCache');
    await ContextDB.setMeta('masterContextCache',{...c,openaiReady:true});
  });
  await page.reload();
  await page.selectOption('#engine','openai');
  await page.route('**/mock',r=>{
    const q=r.request().postDataJSON();
    calls.push(q);
    return r.fulfill({json:{ok:true,provider:'openai',assistantMessage:{model:'GPT',text:'テスト応答'}}});
  });
  await page.fill('#composerInput','APIテスト');
  await page.click('#btnSend');
  await page.getByText('テスト応答',{exact:true}).waitFor();
  assert.equal(calls.at(-1).action,'openaiChatV1');
  assert.equal(calls.at(-1).provider,'openai');
  console.log('ChatGPT preview, clipboard, import, Gemini continuation, Context OFF PASS');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
