'use strict';
window.streamFlash=async function(endpoint,secret,body,display) {
  const url = new URL(endpoint);
  if(!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/chat$/.test(url.href)||secret.length<32)
    throw Error('設定で専用の Workers URL と32文字以上の接続用パスフレーズを確認してください');
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),120000);
  try{
    const res=await fetch(url,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},body:JSON.stringify(body)});
    if(!res.ok||!res.body||!res.headers.get('content-type')?.includes('text/event-stream'))throw Error('中継エラー HTTP '+res.status);
    const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
    let text='',buffer='',finish='';
    while(true){
      const {done,value}=await reader.read();
      buffer+=value||'';
      const events=buffer.split(/\r?\n\r?\n/);
      buffer=done?'':events.pop();
      for(const ev of events){
        const data=ev.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
        if(!data||data==='[DONE]')continue;
        const json=JSON.parse(data);
        if(json.error)throw Error('生成に失敗しました');
        const c=json.candidates?.[0];
        if(c?.finishReason)finish=c.finishReason;
        const chunk=c?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||'').join('');
        if(chunk){text+=chunk;display(text);}
      }
      if(done)break;
    }
    if(!text.trim()||!['STOP','MAX_TOKENS'].includes(finish))throw Error('生成が中断されました。高速モードでも再試行できます');
    return text+(finish==='MAX_TOKENS'?'\n（出力上限）':'');
  }finally{clearTimeout(timer);controller.abort()}
};
