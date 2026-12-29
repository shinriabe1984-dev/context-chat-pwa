const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width:380,height:800}});
    page.setDefaultTimeout(5000);
    const calls=[];
    await page.route('**/*',async r=>{
      const path=new URL(r.request().url()).pathname;
      if(path!='/mock') return r.fulfill({path:'docs'+(path==='/'?'/index.html':path)});
      const q=r.request().postDataJSON();
      const json={ok:true};
      if(q.action==='getContext') json.text='- 案件Aの納期は金曜';
      if(q.action==='fastChatV1'){
        calls.push(q);
        json.provider='gemini';
        json.assistantMessage={text:'検証応答'+calls.length,role:'model',id:'reply'+calls.length};
      }
      return r.fulfill({json});
    });
    await page.addInitScript(()=>{
      if(!localStorage.ctx_chat_settings_v1) localStorage.ctx_chat_settings_v1=JSON.stringify({
        gasUrl:location.origin+'/mock',apiToken:'mock',autoSync:false
      });
    });
    await page.goto('http://localhost:8744/');
    const send=async text=>{
      const count=calls.length+1;
      await page.click('#btnHeaderNew');
      await page.fill('#composerInput',text);
      await page.click('#btnSend');
      await page.getByText('検証応答'+count,{exact:true}).waitFor();
      return calls.at(-1).contextText;
    };
    await send('覚えて：案件Aの納期は金曜');
    assert(!(await send('訂正：案件Aの納期は月曜')).includes('金曜'));
    await page.reload();
    const result=await send('案件Aの締切は？');
    assert(result.includes('月曜')&&!result.includes('金曜'));
    assert.equal(calls.at(-1).messages.length,0);
    await page.click("#btnOpenSettings");
    await page.click("#btnTogglePreview");
    await page.waitForFunction(()=>document.querySelector("#contextPreview").textContent.includes("月曜"));
    await page.click("#btnCancelSettings");
    await page.click('#btnToggleContext');
    assert.equal(await send('納期は？'),'');
    await page.evaluate(()=>{
      const key='ctx_chat_settings_v1';
      localStorage[key]=JSON.stringify({...JSON.parse(localStorage[key]),apiToken:'mock2',useContext:true});
    });
    await page.reload();
    assert(!(await send('案件Aの締切は？')).includes('月曜'));
    const backup=await page.evaluate(()=>ContextDB.exportAll());
    assert(backup.messages.some(m=>m.text==='覚えて：案件Aの納期は金曜'));
    console.log('cross-thread, reload, opt-out, account isolation, source preservation PASS');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
