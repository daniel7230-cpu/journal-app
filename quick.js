// 마지막으로 불러온 내용을 이 기기에 두고, 앱을 열면 로그인하기 전에 먼저 보여 줍니다.
// 잠그는 분류의 기록과 사진은 두지 않습니다. 로그아웃하면 지웁니다.
// records 같은 이름은 app.js 의 것이고, 이 파일의 함수는 app.js 가 읽힌 뒤에만 불립니다.
const quick = (() => {
  const DB = 'journal-app', STORE = 'last', KEY = 'data';
  // stale: 화면의 내용이 지난번에 불러온 것 / off: 다시 불러오기 전까지 저장하지 않음 / closed: 로그아웃함
  let stale = false, off = false, closed = false, timer = 0, saved = '', queue = Promise.resolve();

  const open = () => new Promise((ok, bad) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => ok(request.result);
    request.onerror = () => bad(request.error);
  });
  async function run(mode, work){
    const db = await open();
    try {
      return await new Promise((ok, bad) => {
        const tx = db.transaction(STORE, mode), request = work(tx.objectStore(STORE));
        tx.oncomplete = () => ok(request.result);
        tx.onerror = tx.onabort = () => bad(tx.error);
      });
    } finally { db.close(); }
  }
  // 저장과 지우기는 부른 순서대로
  const inTurn = work => queue = queue.then(work).catch(() => {});

  function picture(){
    const locked = lockState.on ? lockState.cats : [];
    return {v: 1, at: loadedAt, data: {
      records: records.filter(r => !r.hidden && !locked.includes(r.cat)), annis, cats, types, planCat, home: homeSet,
      lock: {on: lockState.on, cats: lockState.cats, open: false}, sheetUrl: links.sheet, folderUrl: links.folder},
      plans, planInfo: {connected: planInfo.connected, listName: planInfo.listName}};
  }
  // 화면을 다시 그릴 때마다 불림. 잠깐 모았다가 한 번만 저장
  function keep(){
    clearTimeout(timer);
    timer = setTimeout(() => inTurn(async () => {
      if (off || closed || !ready) return;
      const text = JSON.stringify(picture());
      if (text === saved) return;
      try { await run('readwrite', store => store.put(JSON.parse(text), KEY)); saved = text; }
      catch { saved = ''; await run('readwrite', store => store.delete(KEY)); }   // 낡은 것이 남지 않게
    }), 250);
  }
  function clear(forGood){
    off = true; if (forGood) closed = true;
    clearTimeout(timer);
    return inTurn(async () => { saved = ''; await run('readwrite', store => store.delete(KEY)); });
  }
  async function read(){
    try { const value = await run('readonly', store => store.get(KEY)); return value && value.v === 1 ? value : null; }
    catch { return null; }
  }

  // 앱을 열 때: 저장해 둔 것이 있으면 먼저 보여 주고, 로그인되어 있을 때만 바로 새로 불러옴
  async function start(){
    const last = await read();
    if (last && !ready) {
      try {
        apply(last.data);
        loadedAt = last.at; plans = last.plans || []; planInfo = {...last.planInfo, error: '', loading: false}; stale = true;
        document.getElementById('logout').hidden = false;
        render();
      } catch { ready = false; stale = false; await clear(); }
    }
    if (!stale || cloud.signedIn()) load();
  }
  // 서버에서 새로 받음
  function fresh(){ stale = false; off = false; }
  // 화면으로 돌아왔을 때 저절로 불러와도 되는지. 로그인이 끝났으면 창을 띄우지 않고 알림만
  function may(){
    if (cloud.signedIn() || !ready) return true;
    if (!stale) { stale = true; render(); }
    return false;
  }
  function refresh(){ cloud.signedIn() ? load() : cloud.signIn().catch(() => {}); }
  // 로그인한 뒤
  function signedIn(){
    if (!ready) return;
    if (stale || planInfo.error) loadPlans();
    if (stale) load();
    render();
  }
  // 지난 내용을 보여 주는 동안의 알림 줄. 그렇지 않으면 false
  function draw(box){
    if (!stale || !ready) return false;
    const d = new Date(loadedAt), when = `${d.getMonth()+1}월 ${d.getDate()}일 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const failed = !loading && loadError && !loadError.startsWith('로그인이 필요해요');
    const text = [failed ? `새로 불러오지 못했어요. ${loadError}` : '', `${when}에 불러온 내용이에요.`,
      loading ? '새로 불러오는 중이에요…' : lockState.on ? '잠그는 분류는 새로 불러오면 보여요.' : ''].filter(Boolean).join(' ');
    const parts = [el('span','', text)];
    if (!loading) parts.push(btn('', cloud.signedIn() ? '새로 불러오기' : '로그인하고 새로 불러오기', refresh));
    box.replaceChildren(...parts); box.hidden = false; box.classList.toggle('bad', !!failed);
    return true;
  }

  return {start, keep, clear, fresh, may, signedIn, draw, shown: () => ready};
})();
