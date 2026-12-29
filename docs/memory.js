// Rank only the local working copy. Preserve order and keep the source intact.
function selectMemory(text, query, history = [], budget = 2600) {
  budget = Math.max(0, Number(budget) || 2600);
  if (text.length <= budget || /全件|全体|全文|すべて|全部|棚卸|一覧|主要案件|全案件|マスターコンテキスト/i.test(query)) return text;
  const normalize = s => s.normalize('NFKC').toLowerCase();
  function terms(s) {
    const keys = new Set();
    for (const word of normalize(s).match(/[a-z0-9_-]{2,}|[一-龯ぁ-んァ-ヶー]+/g) || []) {
      if (/^[a-z0-9]/.test(word)) keys.add(word);
      else for (let i=1;i<word.length;i++) keys.add(word.slice(i-1,i+1));
    }
    return [...keys].slice(0,96);
  }
  const target = vector(query);
  const primary = terms(query.slice(0,800));
  // Pronouns, short follow-ups and corrections often refer to the assistant's last answer.
  const followup = query.trim().length <= 30 || /それ|これ|あれ|続き|さっき|前の|もう少し|違う|訂正|なぜ|どうして/.test(query);
  const recentText = history.slice(-6).map(m=>(m.text || '').slice(0,600)).join(' ');
  const recent = terms(recentText);
  const recentTarget = vector(recentText);
  const score = (s,keys) => keys.reduce((n,k)=>n+Number(s.includes(k)),0);
  let heading = '', date = '';
  const unique = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^日次コンテキスト更新/.test(line)) { date=line; heading=''; continue; }
    if (/^#|^(基本情報|プロフィール|訂正・変更|決定事項|新情報・環境|プロジェクト進捗|案件別|TODO・次のアクション)$/.test(line)) {
      heading=line;
      continue;
    }
    const key = date+'\n'+heading+'\n'+line;
    const s = normalize(heading+' '+line);
    const rowVector = vector(s);
    const rank = (target.length ? 12*similarity(target,rowVector) : 0) + score(s,primary)*5 + score(s,recent)*(followup?3:1) + (followup ? 8*similarity(recentTarget,rowVector) : 0) + (/訂正|変更|禁止|必須|基本情報|プロフィール|嗜好|口調|制約/.test(s)?4:0);
    unique.delete(key);
    unique.set(key,{date,heading,line,rank});
  }
  const rows = [...unique.values()];
  if (rows.length<5 || rows.some(r=>r.line.length>800)) return text;
  const picked = new Set();
  let left=budget;
  const sections = new Set(), dates = new Set();
  function add(r) {
    const section=r.date+'\n'+r.heading;
    const cost=r.line.length+1+(sections.has(section)?0:r.heading.length+1)+(dates.has(r.date)?0:r.date.length+1);
    if (!picked.has(r) && cost<=left) { sections.add(section); dates.add(r.date); picked.add(r); left-=cost; }
  }
  add(rows[0]);
  add(rows.at(-1));
  const newest = rows.slice().reverse();
  newest.slice().sort((a,b)=>b.rank-a.rank).forEach(add);
  const result=[];
  let d='',h='';
  for (const r of rows) if (picked.has(r)) {
    if (r.date!==d) { d=r.date; result.push(d); h=''; }
    if (r.heading!==h) { h=r.heading; result.push(h); }
    result.push(r.line);
  }
  return result.join('\n') || text;
}

// Sparse concept vectors. Each dimension groups related terms in either language.
const concepts = [
  /メール|電子郵便|受信箱|受信トレイ|受信でき|pop3|imap|smtp|e-?mail|outlook|gmail/,
  /バックアップ|復旧|復元|リストア|控えを取|退避|backup|restore/,
  /スマホ|スマートフォン|携帯|android|iphone|oppo|モバイル/,
  /締め切り|締切|納期|期限|提出日|いつまで|deadline/,
  /見積|概算|いくら|費用|予算|金額|コスト|価格|料金/,
  /会議|打ち合わせ|打合せ|ミーティング|meeting|商談/,
  /取引先|顧客|クライアント|お客/,
  /記憶|コンテキスト|長期メモ|覚え|context|memory/,
  /応答時間|待ち時間|高速化|重い|遅い|速く|レイテンシ|速度/,
  /保存先|ストレージ|ドライブ|drive|nas|保管場所/,
  /請求書|入金|支払|振込|invoice/,
  /口調|話し方|喋り方|しゃべり方|語尾|文体/,
  /日程|予定|スケジュール|カレンダー|いつだ|何日/,
  /作業項目|やること|やるべき|タスク|todo|未完了|次のアクション/,
  /会社|勤務先|職場|法人|勤め先/,
  /障害|トラブル|不具合|故障|エラー|動かない|バグ/
];
function vector(s) {
  const v = [];
  s = s.normalize('NFKC').toLowerCase();
  concepts.forEach((re,i)=>{ if(re.test(s)) v.push(i); });
  return v;
}
function similarity(a,b) {
  if (!a.length || !b.length) return 0;
  return a.filter(i=>b.includes(i)).length/Math.sqrt(a.length*b.length);
}

function explicitFact(text) {
  if (text.length>200 || /[\r\n?？]|パスワード|暗証番号|トークン|api.?key|password|秘密鍵|覚えない|覚えなく|未確定|仮決定/i.test(text)) return null;
  const cmd = text.trim().match(/^(?:覚えて(?:おいて)?|記憶して|決定(?:事項)?|訂正|変更)[：:、。\s]+(.+)$/);
  const suffix = text.trim().match(/^(.+?)[。、\s]*覚えて(?:おいて)?[。！!]*$/);
  if (!cmd && !suffix) return null;
  const value = (cmd || suffix)[1].trim();
  const pair = value.match(/^(.{1,48}?)(?:[=＝:：]|は)(.+)$/);
  if (!pair || !pair[1].trim() || !pair[2].trim()) return null;
  const key = factKey(pair[1]);
  return key ? {key, value} : null;
}
function factKey(s) {
  return s.normalize('NFKC').toLowerCase().replace(/^[-*・\s]+/,'').replace(/\s+/g,'');
}

// Only suppress exact field conflicts in the working copy, never in storage.
function latestFacts(notes) {
  const latest = new Map();
  for (const msg of notes) {
    if (msg?.role!=='user') continue;
    const fact = explicitFact(msg.text);
    if (fact) { latest.delete(fact.key); latest.set(fact.key,fact.value); }
  }
  return latest;
}

function composeMemory(source,query,history,notes,limit,selectionBudget=2600) {
  const cap = Math.max(0, Math.min(100000, Number(limit) || 30000));
  if (!cap) return '';
  const budget = Math.min(cap, Math.max(2600, Number(selectionBudget) || 2600));
  const latest = latestFacts(notes);
  const current = explicitFact(query);
  if (current) latest.delete(current.key);
  const target = vector(query);
  const q = factKey(query);
  const ranked = [...latest].reverse().map(([key,value])=>({
    key,value,score:Number(q.includes(key))*3+similarity(target,vector(value))
  })).sort((a,b)=>b.score-a.score);
  const used = new Set();
  if (current) used.add(current.key);
  let prefix = '';
  for (const {key,value} of ranked) {
    if (prefix.length + value.length + 3 > Math.min(Math.floor(cap/3), budget>2600 ? 1800 : 650)) continue;
    used.add(key);
    prefix+='・'+value+'\n';
  }
  if (prefix) prefix='【端末で明示した記録。同じ項目では今回の発言、次にこの記録を優先】\n'+prefix+'【長期記憶】\n';
  const base = used.size ? source.split('\n').filter(line=>{
    const field=line.match(/^(.{1,55}?)(?:[=＝:：]|は)/);
    return !field || !used.has(factKey(field[1]));
  }).join('\n') : source;
  const selected = selectMemory(base,query,history,Math.max(1,budget-prefix.length));
  return (prefix+selected).slice(0,cap);
}


// The automatic mode now favors conversational quality. Only explicit greetings,
// acknowledgements and thanks start on the lightweight model. Never retry a paid
// service or silently switch to an unconfigured provider.
function chooseReplyMode(selected, question, history = [], news = '') {
  if (selected !== 'gemini') return selected;
  // Keep the explicit, separately consented public news query in the server's
  // normal automatic route; do not turn private conversation into a search term.
  if (news) return 'gemini';
  const q = question.trim().replace(/[。！？!?！\s]+$/g, '');
  if (/^(こんにちは|こんばんは|おはよう(?:ございます)?|おやすみ(?:なさい)?|ありがとう(?:ございます)?|どうも|了解(?:です)?|お疲れ(?:さまです|様です)?|はい|うん|ok|thanks|hello|hi)$/i.test(q)) {
    // Short affirmations can be decisions in a prior conversation.
    if (!history.length || !/^(はい|うん|了解(?:です)?|ok)$/i.test(q)) return 'quick';
  }
  return 'quality';
}
function memoryBudgetForMode(mode, configuredLimit = 30000) {
  const limit = Math.max(2000, Math.min(100000, Number(configuredLimit) || 30000));
  // Quality conversations and manual GPT handoff retain much more context.
  return Math.min(limit, ['quick','stream'].includes(mode) ? 5000 : 16000);
}
function modelQuestion(question, mode, news = '') {
  if (!['quality','quick'].includes(mode) || news) return question;
  // This is a transient model prompt, not a modification of the saved user log.
  return question + '\n\n【アプリの回答方針】今回の依頼と直近の会話を優先し、代名詞や短い続きの質問では直前の話題を踏まえて回答する。記憶にない事実は作らない。最新情報・価格・製品仕様は実際に確認できた根拠がなければ断定せず、何が未確認か示す。ユーザーに指摘されても迎合せず、根拠を見直す。指定された言語・口調・形式を守り、質問の内容を変えない。';
}
