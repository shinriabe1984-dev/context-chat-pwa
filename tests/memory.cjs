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
const {composeMemory,explicitFact}=vm.runInNewContext(fs.readFileSync('docs/memory.js','utf8')+'\n({composeMemory,explicitFact})');
const user=text=>({role:'user',text});
const notes=[user('覚えて：案件Aの納期は金曜'),user('決定：案件Bの納期は水曜'),user('訂正：案件Ａの納期は月曜'),{role:'model',text:'訂正：案件Aの納期は火曜'}];
const source='基本情報\n- 案件Aの納期は金曜\n会社は東京';
const out=composeMemory(source,'案件Aの締切は？',[],notes,30000);
assert(out.includes('月曜') && out.includes('水曜') && out.includes('東京'));
assert(!/金曜|火曜/.test(out));
assert(!/金曜|月曜/.test(composeMemory(source,'訂正：案件Aの納期は日曜',[],notes,30000)));
assert.equal(composeMemory(source,'質問',[],[],30000),source);
for (const x of ['覚えて：仮決定は明日','覚えて：日程は金曜？','料金は無料','訂正：パスワードはabc'])assert.equal(explicitFact(x),null);
for (const [q,answer] of [['携帯が動かない','OPPOの不具合'],['受信箱の復旧','IMAPのリストア'],['いつまで','納期の目安']]) {
  const corpus='冒頭\n'+answer+'の記録に関する過去の詳しい参考資料です。'.repeat(4)+'\n'+sample;
  assert(!select(corpus,'xyz',[]).includes(answer));
  assert(select(corpus,q,[]).includes(answer));
}
console.log('semantic retrieval, conflict resolution and eligibility PASS');
