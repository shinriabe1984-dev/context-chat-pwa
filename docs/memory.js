// Rank only the local working copy. Preserve order and keep the source intact.
function selectMemory(text, query, history = []) {
  if (text.length <= 2600 || /全件|全体|全文|すべて|全部|棚卸|一覧|主要案件|全案件|マスターコンテキスト/i.test(query)) return text;
  const normalize = s => s.normalize('NFKC').toLowerCase();
  function terms(s) {
    const keys = new Set();
    for (const word of normalize(s).match(/[a-z0-9_-]{2,}|[一-龯ぁ-んァ-ヶー]+/g) || []) {
      if (/^[a-z0-9]/.test(word)) keys.add(word);
      else for (let i=1;i<word.length;i++) keys.add(word.slice(i-1,i+1));
    }
    return [...keys].slice(0,96);
  }
  const primary = terms(query.slice(0,400));
  const recent = terms(history.filter(m=>m.role==='user').slice(-2).map(m=>m.text.slice(0,160)).join(' '));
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
    const rank = score(s,primary)*5 + score(s,recent) + (/訂正|変更|禁止|必須|基本情報|プロフィール|嗜好|口調|制約/.test(s)?4:0);
    unique.delete(key);
    unique.set(key,{date,heading,line,rank});
  }
  const rows = [...unique.values()];
  if (rows.length<5 || rows.some(r=>r.line.length>800)) return text;
  const picked = new Set();
  let left=2600;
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
