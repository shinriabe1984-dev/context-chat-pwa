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
   await r.fulfill({json:{ok:true,text:'非公開の記憶',provider:'gemini',assistantMessage:{text:'[出典](https://www.apple.com/jp/mac-mini/)',model:'gemini-flash-lite-latest'}}});
  });
  await page.addInitScript(()=>localStorage.ctx_chat_settings_v1=JSON.stringify({gasUrl:location.origin+'/mock',apiToken:'mock',autoSync:false}));
  await page.goto('http://localhost:8744/');
  await page.waitForFunction(()=>document.querySelector('#contextMetaHint').textContent.includes('取得')&&!document.querySelector('#contextMetaHint').textContent.includes('未取得'));
  assert.equal(await page.inputValue('#engine'),'gemini');
  await page.click('#searchToggle');
  await page.fill('#newsTerm','Mac mini');
  assert.equal(await page.getAttribute('#publicSearch','action'),'https://www.google.com/search');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.fill('#composerInput','非公開の質問');
  await page.click('#btnSend');
  await page.getByRole('link',{name:'出典'}).waitFor();
  assert.equal(calls.at(-1).newsQuery,'Mac mini');
  assert.equal(calls.at(-1).mode,'gemini');
  assert.equal(await page.inputValue('#newsTerm'),'');
  await page.selectOption('#engine','quality');
  await page.fill('#composerInput','設計して');
  await page.click('#btnSend');
  await page.getByRole('link',{name:'出典'}).nth(1).waitFor();
  assert.equal(calls.at(-1).mode,'quality');
  assert.equal(calls.at(-1).newsQuery,'');
  await page.selectOption('#engine','chatgpt');
  assert(await page.isHidden('#searchToggle'));
  console.log('search term isolation, links, routing, mobile layout PASS');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
