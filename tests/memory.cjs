const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const select=vm.runInNewContext(fs.readFileSync('docs/memory.js','utf8')+'\nselectMemory');
const sample=['基本情報','日本語で回答','# 案件A','見積期限は金曜','見積期限は金曜','# その他',
  ...Array.from({length:900},(_,i)=>'保留になった作業の記録と担当者への連絡事項について '+i),
  '訂正・変更','連絡先を変更','最新の記録'].join('\n');
assert.equal(select(sample,'案件一覧'),sample);
assert.equal(select('短い記憶','質問'),'短い記憶');
for(const query of ['見積期限は？','それは？']){
  const times=[];
  for(let i=0;i<51;i++){
    const start=performance.now();
    const out=select(sample,query,[{role:'user',text:'見積期限を確認'}]);
    times.push(performance.now()-start);
    assert(out.length<=2600);
    assert.equal(out.match(/見積期限/g)?.length,1);
    for(const required of ['案件A','日本語で回答','最新の記録','連絡先を変更'])assert(out.includes(required));
    if(i===50)console.log(sample.length,out.length,times.sort((a,b)=>a-b)[25],'ms');
  }
}
