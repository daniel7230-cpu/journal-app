// 마지막으로 불러온 내용과 한 번 본 사진을 이 기기에 두고, 앱을 열면 로그인하기 전에 먼저 보여 줍니다.
// 잠그는 분류의 기록과 사진은 두지 않습니다. 로그아웃하면 지웁니다.
// records 같은 이름은 app.js 의 것이고, 이 파일의 함수는 app.js 가 읽힌 뒤에만 불립니다.
const quick = (() => {
  const DB = 'journal-app', STORE = 'last', KEY = 'data';
  // stale: 화면의 내용이 지난번에 불러온 것 / off: 다시 불러오기 전까지 저장하지 않음 / closed: 로그아웃함
  let stale = false, off = false, closed = false, timer = 0, saved = '', queue = Promise.resolve();

  const open = (name, table) => new Promise((ok, bad) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(table);
    request.onsuccess = () => ok(request.result);
    request.onerror = () => bad(request.error);
  });
  async function use(name, table, mode, work){
    const db = await open(name, table);
    try {
      return await new Promise((ok, bad) => {
        const tx = db.transaction(table, mode), request = work(tx.objectStore(table));
        tx.oncomplete = () => ok(request.result);
        tx.onerror = tx.onabort = () => bad(tx.error);
      });
    } finally { db.close(); }
  }
  const run = (mode, work) => use(DB, STORE, mode, work);
  const photoRun = (mode, work) => use('journal-photos', 'photo', mode, work);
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
    if (ready && !off && !closed) tidyPhotos();
  }
  function clear(forGood){
    off = true; if (forGood) closed = true;
    clearTimeout(timer);
    const gone = inTurn(async () => { saved = ''; await run('readwrite', store => store.delete(KEY)); });
    return forGood ? Promise.all([gone, forgetPhotos()]) : gone;
  }
  async function read(){
    try { const value = await run('readonly', store => store.get(KEY)); return value && value.v === 1 ? value : null; }
    catch { return null; }
  }

  // 앱을 열 때: 저장해 둔 것이 있으면 먼저 보여 주고, 로그인되어 있을 때만 바로 새로 불러옴
  async function start(){
    // 저장 공간이 모자랄 때 브라우저가 저절로 지우지 않게 부탁
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    try { have = new Set(await photoRun('readonly', store => store.getAllKeys())); } catch {}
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

  // ---- 한 번 본 사진은 이 기기에 계속 둠: 다음부터는 로그인 없이 바로 보임.
  // 개수나 크기로 지우지 않음. 로그아웃하면 모두 지우고, 잠그는 분류의 사진은 두지 않음.
  const LOCKS = 'journal-photo-locks';   // 마지막으로 정리했을 때의 잠그는 분류
  let have = new Set(), photoQueue = Promise.resolve();
  const photoTurn = work => photoQueue = photoQueue.then(work).catch(() => {});
  const idsOf = list => list.flatMap(r => (r.photos || []).filter(p => typeof p === 'string').flatMap(p => p.split(':')));
  const lockedCats = () => lockState.on ? lockState.cats : [];
  async function devicePhoto(id){
    if (!have.has(id)) return '';
    try { const data = await photoRun('readonly', store => store.get(id)); if (data) return data; } catch {}
    have.delete(id); return '';
  }
  // 저장해 둔 사진은 바로 보여 주고, 없는 것의 번호만 돌려줌
  async function fromDevice(ids){
    const found = await Promise.all(ids.map(devicePhoto)), left = [];
    ids.forEach((id, n) => found[n] ? photoData.set(id, found[n]) : left.push(id));
    return left;
  }
  function keepPhoto(id, data){
    if (!data || closed || idsOf(records.filter(r => lockedCats().includes(r.cat))).includes(id)) return;
    photoTurn(async () => { if (closed) return; await photoRun('readwrite', store => store.put(data, id)); have.add(id); });
  }
  const dropPhotos = ids => photoTurn(async () => {
    for (const id of ids) { await photoRun('readwrite', store => store.delete(id)); have.delete(id); }
  });
  // 잠그는 분류의 사진을 지움. 분류가 새로 잠기면 그 일기의 번호를 알 수 없으므로,
  // 잠그지 않은 일기에 있는 사진만 남김
  function tidyPhotos(){
    const locked = lockedCats();
    let before = [];
    try { before = JSON.parse(localStorage.getItem(LOCKS) || '[]'); } catch {}
    const gone = new Set(idsOf(records.filter(r => locked.includes(r.cat))));
    if (locked.some(c => !before.includes(c))) {
      const open = new Set(idsOf(records.filter(r => !r.hidden && !locked.includes(r.cat))));
      for (const id of have) if (!open.has(id)) gone.add(id);
    }
    try { localStorage.setItem(LOCKS, JSON.stringify(locked)); } catch {}
    const drop = [...gone].filter(id => have.has(id));
    if (drop.length) dropPhotos(drop);
  }
  function forgetPhotos(){
    try { localStorage.removeItem(LOCKS); } catch {}
    return photoTurn(async () => { have.clear(); await photoRun('readwrite', store => store.clear()); });
  }

  // ---- 저장해 두지 않은 사진은 로그인해야 보임
  const NO_PHOTO = '사진은 로그인해야 볼 수 있어요. 닫고 사진을 다시 눌러 주세요.';
  // 사진을 눌렀을 때: 로그인이 끝났으면 누른 김에 로그인 창을 엶
  function forPhoto(){
    return cloud.signedIn() ? Promise.resolve() : cloud.signIn().catch(() => { throw new Error(NO_PHOTO); });
  }
  // 일기장의 사진 아래에 붙이는 단추. 로그인되어 있거나 이미 받았거나 저장해 둔 사진이면 없음
  function photoHint(list){
    const ready_ = photo => { const id = String(photo).split(':')[0]; return photoData.get(id) || have.has(id); };
    if (cloud.signedIn() || list.every(ready_)) return [];
    return [btn('dlogin', '📷 로그인하고 사진 보기', () => cloud.signIn().catch(() => {}))];
  }

  return {start, keep, clear, fresh, may, signedIn, draw, forPhoto, photoHint, fromDevice, devicePhoto, keepPhoto, shown: () => ready};
})();
