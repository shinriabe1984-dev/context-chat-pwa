/* IndexedDB ローカル永続化レイヤー（threads / messages / meta） */
(function () {
  const DB_NAME = 'gemini_context_pwa';
  const DB_VERSION = 1;
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('threads')) {
          const ts = db.createObjectStore('threads', { keyPath: 'id' });
          ts.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('messages')) {
          const ms = db.createObjectStore('messages', { keyPath: 'id' });
          ms.createIndex('threadId', 'threadId', { unique: false });
          ms.createIndex('syncStatus', 'syncStatus', { unique: false });
          ms.createIndex('ts', 'ts', { unique: false });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function runTx(storeNames, mode, fn) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeNames, mode);
          let result;
          try {
            result = fn(tx);
          } catch (err) {
            tx.abort();
            reject(err);
            return;
          }
          tx.oncomplete = () => resolve(result && result._value !== undefined ? result._value : result);
          tx.onerror = () => reject(tx.error || new Error('IndexedDB トランザクションエラー'));
          tx.onabort = () => reject(tx.error || new Error('IndexedDB トランザクションが中断されました'));
        })
    );
  }

  function makeReqResult(req) {
    const box = { _value: undefined };
    req.onsuccess = () => { box._value = req.result; };
    return box;
  }

  function uid(prefix) {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return prefix + '_' + crypto.randomUUID().replace(/-/g, '');
    }
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  async function createThread(title) {
    const now = new Date().toISOString();
    const thread = {
      id: uid('thr'),
      title: (title || '新しい会話').trim().slice(0, 80),
      createdAt: now,
      updatedAt: now
    };
    await runTx(['threads'], 'readwrite', (tx) => {
      tx.objectStore('threads').put(thread);
    });
    return thread;
  }

  async function getThread(id) {
    return runTx(['threads'], 'readonly', (tx) => makeReqResult(tx.objectStore('threads').get(id)));
  }

  async function updateThread(thread) {
    return runTx(['threads'], 'readwrite', (tx) => {
      tx.objectStore('threads').put(thread);
    });
  }

  async function listThreads() {
    const items = await runTx(['threads'], 'readonly', (tx) => makeReqResult(tx.objectStore('threads').getAll()));
    return (items || []).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  async function deleteThread(threadId) {
    return runTx(['threads', 'messages'], 'readwrite', (tx) => {
      tx.objectStore('threads').delete(threadId);
      const idx = tx.objectStore('messages').index('threadId');
      const req = idx.openCursor(IDBKeyRange.only(threadId));
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
    });
  }

  async function addMessage(msg, noteScope) {
    const record = {
      id: msg.id || uid(msg.role === 'model' ? 'asst' : 'usr'),
      threadId: msg.threadId,
      role: msg.role === 'assistant' ? 'model' : msg.role,
      text: String(msg.text || ''),
      ts: msg.ts || new Date().toISOString(),
      model: msg.model || '',
      source: msg.source || 'pwa_chat',
      syncStatus: msg.syncStatus || 'pending', // 'pending' | 'synced' | 'error'
      errorText: msg.errorText || ''
    };
    await runTx(['messages', 'threads', 'meta'], 'readwrite', (tx) => {
      tx.objectStore('messages').put(record);
      if (noteScope && record.role==='user') {
        const store=tx.objectStore('meta');
        const key='explicit:'+noteScope;
        const req=store.get(key);
        req.onsuccess=()=>{
          const ids=req.result?.value || [];
          store.put({key,value:[...ids,record.id].slice(-100)});
        };
      }
      const tStore = tx.objectStore('threads');
      const tReq = tStore.get(record.threadId);
      tReq.onsuccess = () => {
        if (tReq.result) {
          const th = tReq.result;
          if (!th.updatedAt || record.ts > th.updatedAt) {
            th.updatedAt = record.ts;
          }
          tStore.put(th);
        }
      };
    });
    return record;
  }

  async function updateMessage(id, patch) {
    return runTx(['messages'], 'readwrite', (tx) => {
      const store = tx.objectStore('messages');
      const req = store.get(id);
      req.onsuccess = () => {
        if (!req.result) return;
        const merged = Object.assign({}, req.result, patch);
        store.put(merged);
      };
    });
  }

  async function getMessagesByThread(threadId) {
    const msgs = await runTx(['messages'], 'readonly', (tx) =>
      makeReqResult(tx.objectStore('messages').index('threadId').getAll(IDBKeyRange.only(threadId)))
    );
    return (msgs || []).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  }

  async function getAllMessages() {
    const msgs = await runTx(['messages'], 'readonly', (tx) => makeReqResult(tx.objectStore('messages').getAll()));
    return (msgs || []).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  }

  async function getPendingMessages() {
    const all = await getAllMessages();
    return all.filter((m) => m.syncStatus !== 'synced' && m.text.trim().length > 0);
  }

  async function getPendingCount() {
    const pending = await getPendingMessages();
    return pending.length;
  }

  async function getPendingCountByThread() {
    const pending = await getPendingMessages();
    const map = {};
    for (const m of pending) {
      map[m.threadId] = (map[m.threadId] || 0) + 1;
    }
    return map;
  }

  async function markMessagesSynced(ids) {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);
    return runTx(['messages'], 'readwrite', (tx) => {
      const store = tx.objectStore('messages');
      idSet.forEach((id) => {
        const req = store.get(id);
        req.onsuccess = () => {
          if (req.result) {
            const m = req.result;
            m.syncStatus = 'synced';
            m.errorText = '';
            store.put(m);
          }
        };
      });
    });
  }

  async function searchThreads(query) {
    const q = (query || '').trim().toLowerCase();
    const threads = await listThreads();
    if (!q) return threads;
    const messages = await getAllMessages();
    const hitThreadIds = new Set();
    for (const t of threads) {
      if ((t.title || '').toLowerCase().includes(q)) hitThreadIds.add(t.id);
    }
    for (const m of messages) {
      if ((m.text || '').toLowerCase().includes(q)) hitThreadIds.add(m.threadId);
    }
    return threads.filter((t) => hitThreadIds.has(t.id));
  }

  async function getMeta(key) {
    const rec = await runTx(['meta'], 'readonly', (tx) => makeReqResult(tx.objectStore('meta').get(key)));
    return rec ? rec.value : null;
  }

  async function setMeta(key, value) {
    return runTx(['meta'], 'readwrite', (tx) => {
      tx.objectStore('meta').put({ key, value, updatedAt: new Date().toISOString() });
    });
  }

  async function exportAll() {
    const [threads, messages, masterContextCache] = await Promise.all([
      listThreads(),
      getAllMessages(),
      getMeta('masterContextCache')
    ]);
    return {
      app: 'gemini-context-pwa',
      version: 1,
      exportedAt: new Date().toISOString(),
      threads,
      messages,
      masterContextCache
    };
  }

  async function importAll(data) {
    if (!data || !Array.isArray(data.threads) || !Array.isArray(data.messages)) {
      throw new Error('JSON形式が不正です（threads / messages が見つかりません）。');
    }
    await runTx(['threads', 'messages'], 'readwrite', (tx) => {
      const tStore = tx.objectStore('threads');
      const mStore = tx.objectStore('messages');
      for (const t of data.threads) {
        if (t && t.id) tStore.put(t);
      }
      for (const m of data.messages) {
        if (m && m.id && m.threadId) mStore.put(m);
      }
    });
    return {
      threadCount: data.threads.length,
      messageCount: data.messages.length
    };
  }

  async function readNotes(scope) {
    const ids=await getMeta('explicit:'+scope);
    if (!ids?.length) return [];
    return runTx(['messages'],'readonly',tx=>{
      const rows=[];
      ids.forEach((id,i)=>{
        const req=tx.objectStore('messages').get(id);
        req.onsuccess=()=>{rows[i]=req.result;};
      });
      return rows;
    });
  }

  // Commit both sides together, including a new thread if needed.
  async function saveExchange(id, question, answer, scope) {
    const threadId = id || uid('thr');
    const now = Date.now();
    const ts = new Date(now).toISOString(), updatedAt = new Date(now+1).toISOString();
    const userId = uid('usr');
    await runTx(['threads','messages','meta'],'readwrite',tx=>{
      const threads = tx.objectStore('threads');
      const req = threads.get(threadId);
      req.onsuccess = ()=>{
        if (id && !req.result) return tx.abort();
        const thread = req.result || {id:threadId,title:question.slice(0,36),createdAt:ts};
        threads.put({...thread,updatedAt});
        const messages = tx.objectStore('messages');
        const shared = {threadId,source:'chatgpt_manual',syncStatus:'pending',errorText:''};
        messages.add({...shared,id:userId,role:'user',model:'',text:question,ts});
        messages.add({...shared,id:uid('asst'),role:'model',model:'ChatGPT（貼付）',text:answer,ts:updatedAt});
        if (scope) {
          const store=tx.objectStore('meta'), key='explicit:'+scope;
          const read=store.get(key);
          read.onsuccess=()=>store.put({key,value:[...(read.result?.value||[]),userId].slice(-100)});
        }
      };
    });
    return threadId;
  }

  window.ContextDB = {
    saveExchange,
    readNotes,
    open,
    uid,
    createThread,
    getThread,
    updateThread,
    listThreads,
    deleteThread,
    addMessage,
    updateMessage,
    getMessagesByThread,
    getAllMessages,
    getPendingMessages,
    getPendingCount,
    getPendingCountByThread,
    markMessagesSynced,
    searchThreads,
    getMeta,
    setMeta,
    exportAll,
    importAll
  };
})();
