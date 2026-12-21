const $ = id => document.getElementById(id);
function setTheme(t){
  document.documentElement.dataset.theme = t; $('theme').textContent = t === 'modern' ? '🌙' : '☀'; $('theme').title = t === 'modern' ? '어두운 화면으로' : '밝은 화면으로';
  try { localStorage.setItem('pd-theme', t); } catch (e) {}
}
$('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'modern' ? 'arc' : 'modern');
{ let saved = ''; try { saved = localStorage.getItem('pd-theme') || ''; } catch (e) {} setTheme(saved === 'modern' ? 'modern' : 'arc'); }
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const add = (parent, ...kids) => { parent.append(...kids.filter(Boolean)); return parent; };
const btn = (cls, text, run) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = run; return b; };
const WEEK = ['일','월','화','수','목','금','토'];
const pad = n => String(n).padStart(2,'0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const toDate = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d, 12); };
let today, TODAY, Y;
function setToday(){ const n = new Date(); today = new Date(n.getFullYear(), n.getMonth(), n.getDate(), 12); TODAY = iso(today); Y = today.getFullYear(); }
setToday();
const nice = s => { const d = toDate(s); return `${d.getMonth()+1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`; };
const md = s => { const d = toDate(s); return `${d.getMonth()+1}.${d.getDate()}`; };
const won = n => `${n.toLocaleString('ko-KR')}원`;
function parseWon(text){
  const t = String(text).replace(/[,\s원]/g, ''); if (!t) return 0;
  const m = t.match(/^(\d+(?:\.\d+)?)(만)?(\d*)$/); if (!m) return NaN;
  return m[2] ? Math.round(Number(m[1]) * 10000) + Number(m[3] || 0) : Math.round(Number(m[1]));
}
const uid = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
// 분류와 장소 종류는 설정 탭에서 바꿈. 입력 칸 종류(group)가 색과 입력 칸을 정함
let cats = [], types = [], planCat = '';
let homeSet = {rev:0, people:[], taxes:[], chartCat:'', stockCat:''};
// 금액 잠금. 풀면 받는 표(token)는 화면을 닫거나 새로 열면 없어짐
let lockState = {on:false, cats:[], open:true}, token = '';
const isShut = cat => lockState.on && !lockState.open && lockState.cats.includes(cat);
// '-120만' 처럼 손실도 읽음
function parseSigned(text){ const t = String(text).trim(), minus = /^[-−]/.test(t), n = parseWon(minus ? t.slice(1) : t); return minus && n ? -n : n; }
const GROUPS = {stock:'주식 (마이자산·수익금·양도세)', money:'돈 (금액)', car:'자동차 (비용·주행거리·정비소)', memo:'일반 (메모·함께한 사람)', diary:'일기 (제목·글·사진·장소)'};
const groupOf = name => cats.find(c => c.name === name)?.group || 'memo';
const group = r => groupOf(r.cat);
const catNames = () => cats.map(c => c.name);
// 일기 분류와 기록 분류는 서로 섞지 않음
const isDiary = r => group(r) === 'diary';
const diaryCats = () => cats.filter(c => c.group === 'diary').map(c => c.name);
const recordCats = () => cats.filter(c => c.group !== 'diary' && c.name !== '경조사비').map(c => c.name);
const defaultType = () => types.includes('기타') ? '기타' : types[0] || '';
// 고를 목록. 목록에서 지운 값이 기록에 있으면 함께 보여 줌
function options(select, names, value){
  const all = value && !names.includes(value) ? [...names, value] : names;
  select.replaceChildren(...all.map(n => new Option(n, n))); select.value = value && all.includes(value) ? value : all[0] || '';
}

// ---- 구글과 주고받기
const call = (name, ...args) => cloud.call(name, JSON.parse(JSON.stringify(args)))
  .catch(e => { throw new Error(String(e && e.message || e).replace(/^(Error|Exception):\s*/, '')); });
let records = [], annis = [], plans = [], trips = [];
let links = {}, ready = false, loading = false, loadError = '', skipped = 0, loadedAt = 0;
let planInfo = {connected:false, listName:'', error:'', loading:true};
let changes = 0, saving = 0;
// 저장·삭제는 모두 여기를 거침. 겹침 오류면 새로 불러옴
async function write(name, ...args){
  saving++;
  try { const result = await call(name, ...args); changes++; return result; }
  catch (e) {
    if (e.message.includes('[겹침]')) { changes++; load(); }
    if (e.message.includes('[잠금]')) { shut(); openUnlock(); }
    throw new Error(e.message.replace(/\[(겹침|잠금)\] /, ''));
  }
  finally { saving--; }
}
const put = (list, item) => list.some(x => x.id === item.id) ? list.map(x => x.id === item.id ? item : x) : [...list, item];
// 화면은 먼저 넘기고 저장은 뒤에서 순서대로 하나씩 보냄. 같은 항목을 연달아 고치면 앞 저장이 알려 준 수정 시각을 이어서 씀. 실패하면 알리고 새로 불러옴
let tail = Promise.resolve(), queued = 0;
const pend = new Map(), vers = new Map();
function enqueue(id, base, run){
  queued++; pend.set(id, (pend.get(id) || 0) + 1);
  const job = tail.then(async () => {
    try {
      const res = await run(vers.has(id) ? vers.get(id) : base);
      if (res && res.updated) vers.set(id, res.updated);
      return {res, more: pend.get(id) > 1};
    } finally { queued--; if (pend.get(id) > 1) pend.set(id, pend.get(id) - 1); else { pend.delete(id); vers.delete(id); } }
  });
  tail = job.catch(() => {});
  return job;
}
// fail: 저장이 안 됐을 때 화면을 되돌리고 입력창을 다시 열어 적은 내용을 살림
function behind(id, base, run, done, fail){
  enqueue(id, base, run).then(({res, more}) => done(res, more), e => { toast('저장하지 못했어요: ' + e.message); load(); if (fail) fail(e.message); });
}
const showErr = (id, text) => { $(id).textContent = text; $(id).hidden = false; };
const settle = (list, saved, more) => more ? list.map(x => x.id === saved.id ? {...x, updated: saved.updated} : x) : put(list, saved);
addEventListener('beforeunload', ev => { if (queued) { ev.preventDefault(); ev.returnValue = ''; } });
async function load(){
  if (loading) return;
  loading = true; loadError = ''; drawState(); loadPlans();
  const before = changes;
  let again = false;
  try {
    const data = await call('loadData', token);
    // 불러오는 사이에 저장한 것이 있으면 이 응답은 낡았으므로 다시 불러옴
    if (before !== changes || saving || queued) again = true;
    else {
      apply(data);
    }
  } catch (e) { loadError = e.message; }
  loading = false;
  if (again) setTimeout(load, 800);
  render();
}
function apply(data){
  records = data.records; annis = data.annis; trips = data.trips || []; skipped = data.skipped || 0;
  cats = data.cats; types = data.types; planCat = data.planCat; homeSet = data.home;
  lockState = data.lock; if (!lockState.open) token = '';
  links = {sheet: data.sheetUrl, folder: data.folderUrl}; ready = true; loadedAt = Date.now(); quick.fresh();
  const names = recordCats();
  if (filter !== '전체' && !names.includes(filter)) filter = '전체';
  if (!names.includes(draft.cat)) { draft.cat = names[0]; draft.id = ''; }
  if (!['전체', ...diaryCats()].includes(dv.cat)) dv.cat = '전체';
  if (!['전체', ...types].includes(dv.type)) dv.type = '전체';
  if ($('rdlg').open) {
    options($('f-cat'), names, names.includes($('f-cat').value) ? $('f-cat').value : names[0]); showFields();
  }
  if ($('ddlg').open) {
    options($('d-cat'), diaryCats(), diaryCats().includes($('d-cat').value) ? $('d-cat').value : diaryCats()[0]);
    options($('d-type'), types, $('d-type').value);
    $('d-more').querySelectorAll('select').forEach(s => options(s, types, s.value));
  }
  if (lockState.on) hideDrafts();
}
let planTurn = 0;
async function loadPlans(){
  const turn = ++planTurn;
  planInfo = {...planInfo, loading:true, error:''};
  try {
    const data = await call('loadPlans');
    if (turn !== planTurn) return;
    plans = data.plans; planInfo = {connected: data.connected, listName: data.listName, error:'', loading:false};
    if (tab === 'set' && data.connected && !listChoices) loadLists();
  } catch (e) {
    if (turn !== planTurn) return;
    planInfo = {...planInfo, error: e.message, loading:false};
  }
  render();
}
function drawState(){
  if (quick.draw($('state'))) return;
  const box = $('state'), text = loadError ? `불러오지 못했어요. ${loadError}` : !ready ? '구글 드라이브에서 불러오는 중이에요…' : skipped ? `시트에서 날짜나 내용이 빠진 ${skipped}줄은 표시하지 않았어요.` : '';
  box.replaceChildren(...(text ? [el('span','', text), loadError ? btn('', '다시 시도', load) : null].filter(Boolean) : []));
  box.hidden = !text; box.classList.toggle('bad', !!loadError);
}

// ---- 사진
const photoData = new Map(), wanted = new Set();
let photoTimer;
function need(id){ if (photoData.has(id)) return; wanted.add(id); clearTimeout(photoTimer); photoTimer = setTimeout(fetchPhotos, 60); }
async function fetchPhotos(){
  const ids = [...wanted].slice(0, 6); if (!ids.length) return;
  ids.forEach(id => { wanted.delete(id); photoData.set(id, null); });
  const left = await quick.fromDevice(ids);
  if (left.length) try {
    const got = await call('getPhotos', left);
    for (const id of left) { if (got[id] === undefined) { photoData.delete(id); wanted.add(id); } else { photoData.set(id, got[id]); quick.keepPhoto(id, got[id]); } }
  } catch { left.forEach(id => photoData.delete(id)); quick.may(); }
  for (const img of document.querySelectorAll('img[data-photo]')) paint(img);
  if (wanted.size) fetchPhotos();
}
// 일기장의 큰 사진은 받는 동안 작은 사진을 먼저 보여 줌
function paint(img){
  const data = photoData.get(img.dataset.photo), small = img.dataset.small && photoData.get(img.dataset.small), show = data || small;
  if (show) { if (img.getAttribute('src') !== show) img.src = show; }
  else if (data === '') img.alt = '사진 없음';
}
// 화면 가까이에 온 일기 사진만 받음
const watcher = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) { watcher.unobserve(e.target); need(e.target.dataset.small); need(e.target.dataset.photo); }
}, {rootMargin:'600px'}) : null;
const watch = img => { if (watcher) watcher.observe(img); else { need(img.dataset.small); need(img.dataset.photo); } };
// photo: 저장된 사진은 '큰id:작은id' 글자, 새 사진은 {url, full, small, ref}
function thumb(photo){
  const img = el('img'); img.alt = '첨부 사진';
  if (typeof photo !== 'string') { img.src = photo.url; return img; }
  img.dataset.photo = photo.split(':')[1]; paint(img); need(img.dataset.photo); return img;
}
// 올리기 전에 휴대폰 사진을 줄임 (큰 것 1600px, 작은 것 240px)
function shrink(file){
  return new Promise((done, fail) => {
    const src = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const cut = most => {
        const k = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', most > 500 ? .82 : .75);
      };
      const full = cut(1600), small = cut(240); URL.revokeObjectURL(src);
      done({url: small, full, small});
    };
    img.onerror = () => { URL.revokeObjectURL(src); fail(new Error(`'${file.name}'은(는) 열 수 없는 사진 형식이에요. JPG나 PNG로 올려 주세요.`)); };
    img.src = src;
  });
}

// ---- 기념일
// 한국 음력표 1900~2100년. 휴대폰 브라우저 중에는 한국 음력 계산을 지원하지 않는 것이 있어 표를 넣음
// 해마다 '설날 위치.윤달.큰달(30일) 표시'
const LUNAR = '3m.8.4ia 45.0.1g2 3u.0.2w5 3j.5.4ei 41.0.18r 3q.0.23f 3g.4.47q 3y.0.12i 3n.0.28p 3d.2.4lu 3w.0.1g2 3k.6.5d1 43.0.279 3s.0.217 3h.5.3ob 3z.0.23x 3p.0.12i 3e.2.295 3x.0.2ax 3m.7.5ea 45.0.2oi 3u.0.2lh 3j.5.571 41.0.1ue 3q.0.j9 3f.4.4a5 3z.0.1ck 3n.0.2p5 3d.2.5ua 3w.0.2vm 3l.6.2li 42.0.10n 3r.0.21j 3h.5.3p2 40.0.256 3q.0.1ck 3e.3.2w9 3x.0.1ft 3m.7.4gj 45.0.237 3t.0.10r 3i.6.21n 41.0.1v1 3r.0.296 3g.4.5ec 3z.0.2as 3o.0.289 3d.2.58z 3v.0.239 3k.7.46j 43.0.10t 3s.0.23x 3h.5.48a 40.0.2pe 3q.0.2p0 3f.3.5s9 3x.0.2mi 3m.8.591 45.0.23a 3u.0.11y 3i.6.245 41.0.251 3r.0.1ci 3g.4.2w5 3y.0.2w5 3o.0.2tm 3d.3.2hi 3v.0.23f 3l.7.47q 43.0.12i 3s.0.28p 3i.5.4lu 41.0.1g2 3p.0.1et 3e.4.4ej 3x.0.217 3m.8.3or 44.0.j1 3t.0.12j 3j.6.295 42.0.2p5 3r.0.2oi 3g.4.5d1 3z.0.2lh 3o.a.571 46.0.21i 3v.0.ja 3k.6.4a5 44.0.1ck 3s.0.2p5 3i.5.5ua 41.0.2vm 3q.0.2li 3e.3.21i 3w.0.21j 3m.8.3p2 45.0.28q 3u.0.1ck 3j.5.2x5 42.0.1ft 3r.0.1ar 3g.4.46f 3y.0.10r 3n.0.21n 3d.2.47u 3w.0.oa 3k.7.5ed 44.0.2as 3t.0.289 3i.5.58z 40.0.239 3p.0.10t 3e.3.21p 3x.0.23x 3m.9.4a2 45.0.15e 3u.0.2p1 3k.5.5s9 42.0.2mi 3r.0.239 3g.4.46l 3z.0.11y 3n.0.245 3d.2.4a2 3w.0.1ci 3l.6.2w5 43.0.2w5 3t.0.2tm 3i.5.2hi 40.0.2hn 3p.0.122 3e.3.251 3x.0.295 3n.b.4lu 46.0.1g2 3u.0.279 3j.6.4ej 42.0.217 3r.0.x7 3f.5.123 3y.0.12l 3o.0.295 3e.2.5ea 3w.0.2oi 3l.7.5r9 44.0.2lh 3t.0.219 3h.5.431 40.0.ja 3p.0.14l 3f.3.2p5 3x.0.2q1 3n.8.5ua 46.0.2vm 3v.0.2li 3j.6.21i 41.0.21j 3r.0.ye 3g.4.1bp 3y.0.1cl 3o.0.2x5 3e.3.2vm 3w.0.1ar 3k.7.46j 43.0.10r 3s.0.21n 3i.5.47u 41.0.12i 3p.0.28l 3f.4.4ll 3y.0.289 3n.8.58z 45.0.239 3u.0.10t 3j.6.23x 42.0.245 3r.0.14a 3g.4.2at 3z.0.2p1 3p.0.2mi 3d.3.591 3w.0.2hh 3l.7.46m 44.0.11y 3s.0.245 3i.5.4aa 41.0.1ci 3q.0.2w5 3f.4.5ze 3y.0.18q 3m.8.2hj 45.0.2i3 3u.0.122 3j.6.251 42.0.295 3s.0.1g2 3g.4.2w5 3z.0.279 3o.0.18r 3d.3.42f 3v.0.x7'.split(' ').map((s, n) => {
  const [a, leap, bits] = s.split('.').map(v => parseInt(v, 36));
  return {start: a - 100 + Math.round(n * 365.2425), leap, bits};
});
// 양력 날짜의 음력 [월, 일]. 윤달은 '6bis' 처럼 표시. 표를 벗어나면 null
function lunarParts(d){
  const n = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1900, 0, 1)) / 86400000);
  let low = 0, high = LUNAR.length - 1;
  if (n < LUNAR[0].start) return null;
  while (low < high) { const mid = (low + high + 1) >> 1; if (LUNAR[mid].start <= n) low = mid; else high = mid - 1; }
  const y = LUNAR[low];
  let left = n - y.start;
  for (let k = 0, month = 0; k < (y.leap ? 13 : 12); k++) {
    const extra = y.leap && k === y.leap;
    if (!extra) month++;
    const length = y.bits >> k & 1 ? 30 : 29;
    if (left < length) return [extra ? month + 'bis' : String(month), left + 1];
    left -= length;
  }
  return null;
}
function onDate(a, d){
  if (!a.lunar) return d.getMonth() + 1 === a.month && d.getDate() === Math.min(a.day, new Date(d.getFullYear(), a.month, 0).getDate());
  const parts = lunarParts(d); if (!parts) return false;
  const [m, n] = parts;
  if (m !== String(a.month)) return false;
  return n === a.day || (a.day === 30 && n === 29 && lunarParts(new Date(d.getTime() + 86400000))?.[0] !== m);
}
const nextCache = new Map();
function upcoming(a){
  const key = [TODAY, a.month, a.day, a.year, a.lunar].join('|');
  if (nextCache.has(key)) return nextCache.get(key);
  let found = null;
  for (let i = 0; i < 800; i++) {
    const d = new Date(Y, today.getMonth(), today.getDate() + i, 12);
    if (!onDate(a, d)) continue;
    let y = d.getFullYear(); if (a.lunar && a.month >= 11 && d.getMonth() <= 1) y -= 1;
    found = {date: iso(d), left: i, nth: a.year && y > a.year ? y - a.year : 0}; break;
  }
  nextCache.set(key, found); return found;
}
// 가족(자녀·부모님·결혼)의 생일·기념일과 기념일 목록을 하나로 모음.
// 같은 날짜에 같은 사람(결혼은 이름에 '결혼')인 기념일은 가족 쪽과 한 줄로 합침. 저장된 자료는 그대로 둠
const bare = s => norm(s).replace(/(생일|생신|기념일)$/, '');
const sameOne = (a, p) => a.month === p.month && a.day === p.day && !!a.lunar === !!p.lunar
  && (p.kind === 'wedding' ? /결혼/.test(a.name) : isBirthday(a) && [norm(p.name), norm(p.name) + '이'].includes(bare(a.name)));
function allDays(){
  const used = new Set();
  const family = homeSet.people.map(p => {
    const a = annis.find(x => !used.has(x.id) && sameOne(x, p));
    if (a) used.add(a.id);
    const name = a ? a.name : p.kind === 'wedding' ? (/기념일/.test(p.name) ? p.name : `${p.name}기념일`) : `${p.name} ${relOf(p) === 'parent' ? '생신' : '생일'}`;
    return {name, month: p.month, day: p.day, year: p.year, lunar: p.lunar, person: p};
  });
  return [...family, ...annis.filter(a => !used.has(a.id))];
}
// 태어날 날·결혼할 날이 아직이면 그날까지 셈
function nextOf(a){
  const p = a.person, first = p && solarOf(p.year, p.month, p.day, p.lunar);
  return first && first > today ? {date: iso(first), left: between(today, first), nth: 0, soon: true} : upcoming(a);
}
const openDay = a => a.person ? openPerson(a.person) : openAnni(a);
const soonest = () => allDays().map(a => ({a, next: nextOf(a)})).filter(x => x.next).sort((x,y) => x.next.left - y.next.left);
const dday = n => n <= 0 ? 'D-DAY' : `D-${n}`;
// 이름에 '생일'·'생신'이 있으면 시작한 해를 태어난 해로 보고 그날의 만 나이를 보여 줌
const isBirthday = a => /생일|생신/.test(a.name);
const anniSub = (a, n) => [nice(n.date), a.lunar ? `음력 ${a.month}/${a.day}` : '', n.nth ? (isBirthday(a) ? `만 ${n.nth}세` : `${n.nth}주년`) : ''].filter(Boolean).join(' · ');
const dayWhen = (a, n) => n.soon ? `${dot(toDate(n.date))} 예정` : anniSub(a, n);

// ---- 틱틱 개인일정 (읽기 전용)
const daysLeft = s => Math.round((toDate(s) - today) / 86400000);
// 겹침: 같은 날짜에 이름이 같거나 한쪽이 다른 쪽을 포함하면 하나만 보여 줌 (지우지는 않음)
const norm = s => s.replace(/\([^)]*\)/g, '').replace(/\s+/g, '').toLowerCase();
const same = (a, b) => { a = norm(a); b = norm(b); return a.length > 1 && b.length > 1 && (a.includes(b) || b.includes(a)); };
const recordFor = p => records.find(r => r.planId === p.id || (r.date >= p.date && r.date <= p.end && same(r.title, p.title)));
const inAnni = p => allDays().some(a => onDate(a, toDate(p.date)) && same(a.name, p.title));
const shown = () => plans.filter(p => !recordFor(p) && !inAnni(p));
// 다가오는 일정은 기록이 있어도 D-day 알림을 남김
const coming = () => plans.filter(p => p.end >= TODAY && !inAnni(p)).sort((a,b) => (a.date + a.time).localeCompare(b.date + b.time));
const recent = () => shown().filter(p => p.end < TODAY && daysLeft(p.end) >= -14).sort((a,b) => b.date.localeCompare(a.date));
function showDay(date){
  const d = toDate(date); tab = 'anni'; words = ''; $('q').value = ''; picked = date;
  month = new Date(d.getFullYear(), d.getMonth(), 1, 12); render();
}
const keeping = new Map();   // 기록으로 남기는 중인 일정 → 새 기록 id (다시 눌러도 하나만 생김)
function planRow(p){
  const box = el('div','plan'), b = btn('row', undefined, () => showDay(p.date)), w = el('span'), n = daysLeft(p.date);
  const when = [`${p.date.slice(0,4)}년 ${nice(p.date)}`, p.end > p.date ? `~ ${nice(p.end)}` : '', p.time].filter(Boolean).join(' ');
  add(w, p.title, el('small','', when));
  add(b, el('time','', p.end < TODAY ? md(p.date) : dday(n)), w, el('span')); box.append(b);
  if (n <= 0) {
    const kept = !!recordFor(p);
    const keep = btn('keep', kept ? '기록에 남김' : '기록으로 남기기', async () => {
      if (!keeping.has(p.id)) keeping.set(p.id, uid());
      keep.disabled = true; keep.textContent = '저장 중…';
      try {
        const saved = await write('saveRecord', {id: keeping.get(p.id), cat: planCat, date: p.date, title: p.title.slice(0,100), planId: p.id, photos: []}, 0, token);
        records = put(records, saved); opened[p.date.slice(0,4)] = true; render(); toast(`'${planCat}'에 남겼어요.`);
      } catch (e) { keep.disabled = false; keep.textContent = '기록으로 남기기'; toast(e.message); }
    });
    keep.disabled = kept; box.append(keep);
  }
  return box;
}
function planLine(){
  const list = coming().slice(0,3); if (!list.length && !planInfo.error) return null;
  const row = el('div','next'); row.append(el('span','label','개인일정'));
  if (planInfo.error) row.append(btn('', '불러오지 못했어요 · 설정 확인', openSettings));
  for (const p of list) { const b = btn('', undefined, () => showDay(p.date)); add(b, el('b','k-plan', dday(daysLeft(p.date))), p.title); row.append(b); }
  return row;
}
function planPanel(){
  const body = [];
  if (planInfo.error) body.push(el('p','err', planInfo.error), btn('', '다시 시도', () => { loadPlans(); render(); }));
  if (planInfo.loading && !plans.length) body.push(el('div','empty','틱틱에서 불러오는 중이에요…'));
  else if (!planInfo.connected && !planInfo.error) body.push(el('div','empty','틱틱을 연결하면 개인일정이 여기와 달력에 보여요.'), btn('', '틱틱 연결', openSettings));
  else if (planInfo.connected && !planInfo.listName) body.push(el('div','empty','보여 줄 목록을 골라 주세요.'), btn('', '목록 고르기', openSettings));
  else {
    const next = coming(), past = recent();
    body.push(...(next.length ? next.slice(0,20).map(planRow) : [el('div','empty','다가오는 일정이 없어요.')]));
    if (past.length) body.push(el('h3','','지난 일정'), ...past.map(planRow));
    body.push(el('p','note', `틱틱 ${planInfo.listName} 목록의 완료하지 않은 일정이에요. 수정은 틱틱에서 해 주세요.`));
  }
  return panel('개인일정', [el('span','meta','틱틱 · 읽기 전용')], ...body);
}

// ---- 화면 조각
const byDate = list => [...list].sort((a,b) => b.date.localeCompare(a.date));
// 일기에 적은 장소들 (첫 번째 + 추가한 곳)
const placesOf = r => [{area: r.area, type: r.type, stars: r.stars, again: r.again}, ...(r.more || [])].filter(p => p.area);
const wordsOf = r => [r.title, r.cat, r.type, r.memo, r.shop, r.area, ...(r.more || []).flatMap(p => [p.area, p.type]), r.who, r.amount || '', r.date, r.date.slice(0,4) + '년'].join(' ').toLowerCase();
function panel(title, right, ...body){
  const s = el('section','glass'), h = el('div','head'), r = el('div','right'), b = el('div','body');
  add(r, ...(right || [])); add(h, el('i'), el('h2','', title), r); add(b, ...body); add(s, h, b); return s;
}
// 아카이브 한 줄
function line(r, plain){
  const b = btn('arch', undefined, () => openRecord(r)), text = el('span','text');
  const extra = [isDiary(r) ? '' : r.type, isDiary(r) ? placesOf(r).map(p => p.area).join(', ') : r.area, isDiary(r) ? r.who : r.shop, r.km ? `${r.km.toLocaleString('ko-KR')} km` : '', r.memo].filter(Boolean).join(' · ');
  add(text, el('span','', r.title), !plain && extra && el('small','', extra));
  add(b, el('time','', md(r.date)), el('span', `tag k-${group(r)}`, r.cat), text,
    el('span','amt', [r.hidden && !plain ? '🔒' : '', r.amount && !plain ? won(r.amount) : '', !r.amount && r.asset && !plain ? `자산 ${won(r.asset)}` : '', r.photos.length ? `▣ ${r.photos.length}` : ''].filter(Boolean).join('  ')));
  return b;
}
// 연도별로 접어 보는 목록. 올해와 작년은 펼침
const opened = {};
function archive(list){
  if (!list.length) return [el('div','empty glass pad', records.some(r => !isDiary(r)) ? '찾는 기록이 없어요. 위 칸에 한 줄 적어 보세요.' : '아직 기록이 없어요. 위 칸에 첫 줄을 적어 보세요.')];
  const years = new Map();
  for (const r of byDate(list)) { const y = r.date.slice(0,4); if (!years.has(y)) years.set(y, []); years.get(y).push(r); }
  return [...years].map(([y, items]) => {
    const box = el('details','glass year'), head = el('summary');
    box.open = words ? true : opened[y] ?? Number(y) >= Y - 1;
    box.ontoggle = () => { if (!words) opened[y] = box.open; };
    add(head, el('b','', `${y}년`), el('span','meta', `${items.length}건`)); add(box, head); if (box.open) box.append(...items.map(r => line(r)));
    // 접힌 해는 펼칠 때 줄을 만듦
    box.addEventListener('toggle', () => { if (box.open && box.children.length === 1) box.append(...items.map(r => line(r))); });
    return box;
  });
}
function chips(list, current, run){
  const box = el('div','chips');
  for (const name of list) { const b = btn('', name, () => run(name)); b.setAttribute('aria-pressed', current === name); box.append(b); }
  return box;
}
function alertCard(){
  const box = el('section','alert glass'), first = soonest()[0];
  if (!first) {
    const row = el('div','next'); row.append(btn('', '+ 기념일', () => openAnni()));
    add(box, el('div','dday','♥'), el('span','sub','가족이나 기념일을 등록하면 가장 가까운 날을 여기에 보여 드려요.'), row, planLine()); return box;
  }
  const {a, next} = first, w = btn('link', undefined, () => openDay(a));
  add(w, el('strong','', next.left === 0 ? `오늘은 ${a.name}` : a.name), el('span','sub', dayWhen(a, next)), ...dayLines(a).map(t => el('span','sub', t)));
  add(box, el('div','dday', dday(next.left)), w, planLine()); return box;
}
// 한 줄 적기. 화면을 다시 그려도 적던 내용은 남음
const draft = {id:'', cat:'', date:'', title:'', amount:'', error:'', busy:false};
function quickForm(){
  const f = el('form','quick'), cat = el('select'), date = el('input'), title = el('input'), amount = el('input'), go_ = el('button','primary', draft.busy ? '저장 중…' : '추가'), err = el('p','err', draft.error);
  options(cat, recordCats(), draft.cat); cat.id = 'k-cat'; cat.setAttribute('aria-label','분류');
  date.type = 'date'; date.value = draft.date || TODAY; date.id = 'k-date'; date.required = true; date.setAttribute('aria-label','날짜');
  title.id = 'k-title'; title.maxLength = 100; title.value = draft.title; title.placeholder = '한 줄로 적기 (예: 성과금 입금)'; title.setAttribute('aria-label','내용');
  amount.id = 'k-amount'; amount.value = draft.amount; amount.placeholder = '금액 (선택)'; amount.setAttribute('aria-label','금액');
  const lock = () => { amount.disabled = draft.busy || !['money','car','stock'].includes(groupOf(cat.value)); };
  // 내용이 바뀌면 새 기록으로 취급
  const note = () => { Object.assign(draft, {id:'', cat: cat.value, date: date.value === TODAY ? '' : date.value, title: title.value, amount: amount.value}); };
  cat.onchange = () => { note(); lock(); }; date.onchange = note; title.oninput = note; amount.oninput = note; lock(); err.hidden = !draft.error;
  for (const e of [cat, date, title, go_]) e.disabled = draft.busy;
  go_.id = 'k-add';
  f.onsubmit = async ev => {
    ev.preventDefault(); if (draft.busy) return;
    const n = amount.disabled ? 0 : (groupOf(cat.value) === 'stock' ? parseSigned : parseWon)(amount.value), day = date.value, text = title.value.trim(), kind = cat.value;
    if (!text) return title.focus();
    if (Number.isNaN(n)) { draft.error = '금액은 35,000 이나 35만 처럼 적어 주세요.'; render(); return $('k-amount').focus(); }
    draft.id = draft.id || uid(); draft.busy = true; draft.error = ''; render();
    try {
      const saved = await write('saveRecord', {id: draft.id, cat: kind, date: day, title: text, amount: n, photos: []}, 0, token);
      records = put(records, saved); opened[day.slice(0,4)] = true; Object.assign(draft, {id:'', title:'', amount:'', busy:false}); render(); toast('저장했어요.'); $('k-title')?.focus();
    } catch (e) { draft.busy = false; draft.error = `저장하지 못했어요. ${e.message}`; render(); }
  };
  add(f, cat, date, title, amount, go_, err); return f;
}

// ---- 홈 화면: 가족 시간표
const KINDS = {family:'가족', friend:'친구', wedding:'결혼'};
const kindName = k => KINDS[k] || '가족';
// 가족은 나이로 가름: 어리면 자녀(태어난 지·입학), 55세부터는 어른(생신·환갑·칠순). 예전에 자녀·부모님으로 넣은 것도 그대로 따름
function relOf(p){
  if (p.kind === 'child' || p.kind === 'parent' || p.kind === 'wedding' || p.kind === 'friend') return p.kind;
  const age = new Date().getFullYear() - p.year;
  return age <= 19 ? 'child' : age >= 55 ? 'parent' : 'adult';
}
const between = (a, b) => Math.round((b - a) / 86400000);
const dot = d => `${d.getFullYear()}.${d.getMonth()+1}.${d.getDate()}`;
const noon = (y, m, d) => new Date(y, m, d, 12);
// 두 날짜 사이를 'N년 M개월' 로
function span(from, to){
  let m = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
  if (to.getDate() < from.getDate()) m--;
  if (m < 1) return `${between(from, to)}일`;
  return [m >= 12 ? `${Math.floor(m / 12)}년` : '', m % 12 ? `${m % 12}개월` : ''].filter(Boolean).join(' ');
}
const solarCache = new Map();
// 그해의 (양력 또는 음력) 월·일이 양력으로 언제인지
function solarOf(year, month, day, lunar){
  if (!lunar) { const d = noon(year, month - 1, day); return d.getMonth() === month - 1 ? d : noon(year, month, 0); }
  const key = `${year}-${month}-${day}`;
  if (!solarCache.has(key)) {
    let found = null, started = false;
    for (let i = 0; i < 460 && !found; i++) {
      const d = noon(year, 0, 15 + i);
      if (!started) { const p = lunarParts(d); started = !!p && p[0] === '1' && p[1] === 1; }
      if (started && onDate({lunar:true, month, day}, d)) found = d;
    }
    solarCache.set(key, found);
  }
  return solarCache.get(key);
}
// 가족에게만 덧붙이는 줄: 태어난 지·결혼한 지, 학교 입학, 환갑·칠순·팔순
function dayLines(a){
  const p = a.person; if (!p) return [];
  const first = solarOf(p.year, p.month, p.day, p.lunar);
  if (!first || first > today) return [];
  const days = `${(between(first, today) + 1).toLocaleString('ko-KR')}일째`;
  if (p.kind === 'wedding') {
    const long = span(first, today);
    return [`결혼한 지 ${days}${long.endsWith('일') ? '' : ` · ${long}`}`];
  }
  if (relOf(p) === 'child') {
    // 태어난 해 + 7년 3월에 초등학교 (조기 입학·유예는 반영하지 않음)
    const schools = [['초등학교','초',7], ['중학교','중',13], ['고등학교','고',16], ['대학교','대',19]].map(([name, short, n]) => ({name, short, date: noon(first.getFullYear() + n, 2, 2)}));
    const ahead = schools.filter(s => s.date >= today), next = ahead[0];
    const later = ahead.slice(1).map(s => `${s.short} ${s.date.getFullYear()}`).join(' · ');
    return [`태어난 지 ${days} · ${dot(first)} 태어남`, next && `${next.name} 입학 ${next.date.getFullYear()}년`, later && `이후 입학: ${later}`].filter(Boolean);
  }
  const age = today.getFullYear() - first.getFullYear() - (today < noon(today.getFullYear(), first.getMonth(), first.getDate()) ? 1 : 0);
  const marks = [['환갑',60], ['칠순',69], ['팔순',79], ['구순',89]].map(([name, n]) => ({name, n, date: solarOf(p.year + n, p.month, p.day, p.lunar)}));
  const next = ['adult', 'friend'].includes(relOf(p)) ? null : marks.find(m => m.date && m.date >= today);
  return [next && `${next.name} (만 ${next.n}세) ${dot(next.date)} · ${between(today, next.date) > 0 ? `${span(today, next.date)} 남음` : '오늘'}`, `지금 만 ${age}세`].filter(Boolean);
}
function dayRow({a, next}){
  const b = btn('row fam', undefined, () => openDay(a)), w = el('span');
  add(w, a.name, el('small','', dayWhen(a, next)), ...dayLines(a).map(t => el('small','more', t)));
  add(b, el('time','', dday(next.left)), w); return b;
}
// 가장 가까운 하루는 맨 위 알림에 있으므로 그다음부터 보여 줌
function familyPanel(){
  const list = soonest();
  return panel('가족 · 기념일', [btn('', '+ 가족', () => openPerson()), btn('', '+ 기념일', () => openAnni())],
    ...(list.length > 1 ? list.slice(1).map(dayRow) : [el('div','empty', list.length ? '다른 가족·기념일은 아직 없어요.' : '자녀·부모님 생일과 결혼한 날, 기념일을 등록하면 가까운 순서로 보여 드려요.')]));
}

// ---- 홈 화면: 챙길 것 (금액 없이 시기만)
const shift = (d, n) => iso(noon(d.getFullYear(), d.getMonth(), d.getDate() + n));
const taxRecords = t => records.filter(r => group(r) === 'money' && norm(r.title).includes(norm(t.name)));
function nextTax(t){
  const mine = taxRecords(t);
  let skipped = false;
  for (let y = Y; y <= Y + 2; y++) {
    const start = noon(y, t.month - 1, t.from), end = noon(y, t.month - 1, Math.min(t.to, noon(y, t.month, 0).getDate()));
    if (end < today) continue;
    // 납부 기간 앞뒤 15일 안에 기록이 있으면 이번 회차는 낸 것
    if (mine.some(r => r.date >= shift(start, -15) && r.date <= shift(end, 15))) { skipped = true; continue; }
    const last = byDate(mine.filter(r => r.date <= TODAY && Math.abs(toDate(r.date).getMonth() + 1 - t.month) <= 1))[0];
    return {t, start, end, skipped, last};
  }
  return null;
}
function taxRow({t, start, end, skipped, last}){
  const now = start <= today, b = btn('row', undefined, () => { $('q').value = t.name; words = t.name; render(); scrollTo({top:0}); }), w = el('span');
  const period = `${start.getFullYear() !== Y ? `${start.getFullYear()}년 ` : ''}${t.month}월 ${start.getDate()}일 ~ ${end.getDate()}일`;
  add(w, `${t.name} (${t.month}월)`, el('small','', now ? `지금 납부 기간 · 마감까지 ${between(today, end)}일` : period),
    skipped && el('small','', '이번 회차는 납부 기록이 있어요'), last && el('small','', `지난 납부 ${dot(toDate(last.date))}`));
  add(b, el('time','', dday(between(today, now ? end : start))), w); return b;
}
// 제목이 '차 이름 · 내용' 이면 차별로 나눔
function carRows(){
  const cars = new Map();
  for (const r of byDate(records.filter(r => group(r) === 'car' && r.date <= TODAY))) {
    const name = r.title.includes(' · ') ? r.title.split(' · ')[0] : '자동차', car = cars.get(name) || {};
    if (!car.insured && r.title.includes('보험')) car.insured = r;
    if (!car.oil && r.title.includes('엔진오일')) car.oil = r;
    cars.set(name, car);
  }
  const rows = [];
  const row = (record, when, title, sub) => { const b = btn('row', undefined, () => openRecord(record)), w = el('span'); add(w, title, el('small','', sub)); add(b, el('time','', when), w); return b; };
  for (const [name, car] of cars) {
    if (car.insured) {
      const from = toDate(car.insured.date), due = solarOf(from.getFullYear() + 1, from.getMonth() + 1, from.getDate(), false), left = between(today, due);
      rows.push({order: left, node: row(car.insured, left >= 0 ? dday(left) : '확인', `${name} 보험 갱신`,
        left >= 0 ? `${dot(due)} 예정 · 지난 갱신 ${dot(from)} 기준` : `${dot(due)} 이 지났어요. 갱신 기록을 확인해 주세요.`)});
    }
    if (car.oil) {
      const from = toDate(car.oil.date);
      rows.push({order: 100000, node: row(car.oil, `${between(from, today)}일`, `${name} 엔진오일 교체 후 ${span(from, today)}`,
        `${dot(from)} 교체${car.oil.km ? ` · 그때 ${car.oil.km.toLocaleString('ko-KR')} km` : ''}`)});
    }
  }
  return rows.sort((a, b) => a.order - b.order).map(x => x.node);
}
function carePanel(){
  const taxes = homeSet.taxes.map(nextTax).filter(Boolean).sort((a, b) => a.start - b.start), cars = carRows();
  return panel('챙길 것', [],
    el('h3','','세금 납부 시기'), ...(taxes.length ? taxes.map(taxRow) : [el('div','empty','설정에서 납부 시기를 추가해 주세요.')]),
    el('h3','','자동차'), ...(cars.length ? cars : [el('div','empty','자동차 기록에 보험이나 엔진오일이 있으면 보여 드려요.')]));
}

// ---- 홈 화면: 최근, 작년 이맘때
function recentPanel(){
  const list = byDate(records.filter(r => r.date <= TODAY && r.cat !== '경조사비')).slice(0, 5);
  return panel('최근 기록', [btn('', '전체 보기', () => go('list'))], ...(list.length ? list.map(r => line(r, true)) : [el('div','empty','아직 기록이 없어요.')]));
}
// 홈: 일기 쓰기 버튼, 계획 중인 나들이 (누르면 바로 그 계획으로)
function diaryButton(){
  const box = el('section','glass pad homebtn');
  add(box, btn('primary', '✎ 오늘 일기 쓰기', () => openDiary(null)));
  return box;
}
function homeTrips(){
  const list = trips.filter(t => t.status === 'plan' && (t.end || t.date || '9999') >= TODAY).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  const cards = list.slice(0, 3).map(t => { const c = tripCard(t); c.onclick = () => openTrip(t); return c; });
  return panel('다가오는 나들이', [btn('', list.length > 3 ? `전체 ${list.length}건` : '나들이 보기', () => go('trip'))],
    cards.length ? add(el('div','tgrid'), ...cards) : add(el('div','empty'), '계획 중인 나들이가 없어요. ', btn('', '+ 나들이 계획', () => { go('trip'); openTrip(null); })));
}
function lastYearPanel(){
  const middle = noon(Y - 1, today.getMonth(), today.getDate()), from = shift(middle, -30), to = shift(middle, 30);
  const list = byDate(records.filter(r => r.date >= from && r.date <= to && r.cat !== '경조사비')).slice(0, 8);
  return panel('작년 이맘때', [el('span','meta', `${Y - 1}년 ${middle.getMonth()+1}월 ${middle.getDate()}일 앞뒤 30일`)],
    ...(list.length ? list.map(r => line(r, true)) : [el('div','empty','작년 이맘때 기록이 없어요.')]));
}

// ---- 홈 화면: 연도별 원천징수와 마이자산·주식 수익금
// 해외주식 기준의 어림값: (수익금 - 기본공제 250만원) × 22% (지방소득세 포함)
const estimateTax = gain => gain > 2500000 ? Math.floor((gain - 2500000) * 22 / 100) : 0;
let chartYear = '';
function yearly(){
  const years = new Map(), of = y => { if (!years.has(y)) years.set(y, {wage:0, typed:null, paid:0, asset:0, on:''}); return years.get(y); };
  for (const r of records) {
    const y = r.date.slice(0,4);
    if (r.cat === homeSet.chartCat && r.amount > 0) of(y).wage += r.amount;
    if (r.cat === homeSet.stockCat && (r.amount || r.tax || r.asset)) {
      const v = of(y); v.paid += r.tax || 0;
      if (r.amount) v.typed = (v.typed || 0) + r.amount;
      if (r.asset && r.date >= v.on) { v.asset = r.asset; v.on = r.date; }   // 같은 해에 여러 번 적으면 마지막 날짜의 자산
    }
  }
  let taxes = 0;
  return [...years.keys()].sort().map(y => {
    const v = years.get(y), before = years.get(String(Number(y) - 1));
    // 수익금을 적지 않은 해는 마이자산의 전년 대비 증감
    const auto = v.typed === null && !!v.asset && !!before?.asset;
    const gain = v.typed !== null ? v.typed : auto ? v.asset - before.asset : null;
    const tax = v.paid || (gain !== null ? estimateTax(gain) : 0);
    taxes += tax;
    return {y, wage: v.wage, asset: v.asset, gain, auto, tax, known: gain !== null || v.paid > 0, guess: !v.paid && tax > 0, taxes};
  });
}
function addStock(year = String(Y - 1)){
  openRecord(null, homeSet.stockCat, `${year}-12-31`);
  if ($('rdlg').open) $('f-title').value = `${year}년 주식 현황`;
}
// 표의 마이자산 칸: 그해의 주식 기록을 열거나, 없으면 새로
function editStock(year){
  const mine = byDate(records.filter(r => r.cat === homeSet.stockCat && r.date.startsWith(year)));
  mine.length ? openRecord(mine.find(r => r.asset) || mine[0]) : addStock(year);
}
function chartPanel(){
  const title = `${homeSet.chartCat || '연도별'} · 주식 수익금`;
  const hasStock = catNames().includes(homeSet.stockCat);
  const done = (...nodes) => { const right = []; if (lockState.on && lockState.open) right.push(btn('', '다시 잠그기', lockNow)); if (hasStock) right.push(btn('', '+ 주식 기록', () => addStock())); const p = panel(title, right, ...nodes); p.classList.add('wide'); return p; };
  if (isShut(homeSet.chartCat) || isShut(homeSet.stockCat)) {
    const p = panel(title, [], el('div','empty','🔒 금액이 잠겨 있어요.'), btn('primary', '비밀번호로 보기', () => openUnlock()));
    p.classList.add('wide'); return p;
  }
  const all = yearly(), list = all.slice(-15);
  const help = hasStock ? null : el('p','note', "설정에서 입력 칸 종류가 '주식'인 분류를 만들고 차트의 주식 분류로 고르면 함께 보여요.");
  if (!list.length) return done(el('div','empty','원천징수나 주식 기록이 있으면 연도별 막대로 보여 드려요.'), help);
  const most = Math.max(1, ...list.map(v => Math.max(v.wage, Math.abs(v.gain || 0))));
  const high = n => `${Math.max(2, Math.round(n / most * 128))}px`;
  const detail = el('div','chart-detail'), chart = el('div','chart'), buttons = new Map();
  const before = v => all.find(x => x.y === String(Number(v.y) - 1));
  const change = v => { const p = before(v); if (!v.wage || !p?.wage) return ''; const n = (v.wage / p.wage - 1) * 100; return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`; };
  const stockText = v => !v.known && !v.asset ? '주식 기록 없음' : [v.asset && `마이자산 ${won(v.asset)}`, v.gain !== null && `수익금 ${won(v.gain)}${v.auto ? ' (자산 증감)' : ''}`,
    v.known && `양도세 ${won(v.tax)}${v.guess ? ' (추정)' : ''}`].filter(Boolean).join(' · ');
  const say = v => {
    chartYear = v.y;
    detail.replaceChildren(el('b','', `${v.y}년`), el('span','', v.wage ? `${homeSet.chartCat} ${won(v.wage)}${change(v) ? ` · 전년 대비 ${change(v)}` : ''}` : `${homeSet.chartCat} 기록 없음`), el('span','', stockText(v)));
    for (const [key, b] of buttons) b.setAttribute('aria-pressed', key === v.y);
  };
  chart.setAttribute('role','group'); chart.setAttribute('aria-label', '연도별 원천징수와 주식 수익금 막대 차트');
  for (const v of list) {
    const b = btn('col', undefined, () => say(v)), track = el('span','track');
    if (v.wage) { const i = el('i','s1'); i.style.height = high(v.wage); track.append(i); }
    if (v.gain) { const i = el('i', v.gain < 0 ? 's2 loss' : 's2'); i.style.height = high(Math.abs(v.gain)); track.append(i); }
    add(b, track, el('small','', `’${v.y.slice(2)}`));
    b.setAttribute('aria-label', `${v.y}년 ${homeSet.chartCat} ${won(v.wage)}, ${stockText(v)}`); b.onmouseenter = () => say(v); buttons.set(v.y, b); chart.append(b);
  }
  say(list.find(v => v.y === chartYear) || list[list.length - 1]);
  const legend = el('p','legend');
  for (const [cls, text] of [['s1', homeSet.chartCat], ['s2', '주식 수익금'], ['s2 loss', '손실']]) add(legend, add(el('span'), el('i', cls), text));
  const last = all[all.length - 1];
  const sum = all.some(v => v.known) ? el('p','chart-sum', `양도세 합계 ${won(last.taxes)}${all.some(v => v.guess) ? ' (추정 포함)' : ''}`) : null;
  const table = el('table'), head = el('thead'), rows = el('tbody'), box = el('details','table'), top = el('tr'), scroll = el('div','scrollx');
  for (const t of ['연도', homeSet.chartCat, '마이자산', '수익금', '양도세']) top.append(el('th', t === '연도' ? '' : 'r', t));
  head.append(top);
  for (const v of [...all].reverse()) {
    const tr = el('tr');
    const asset = el('td','r');
    if (hasStock) { const b = btn('cell', v.asset ? v.asset.toLocaleString('ko-KR') : '+ 입력', () => editStock(v.y)); b.setAttribute('aria-label', `${v.y}년 마이자산 ${v.asset ? '고치기' : '입력'}`); asset.append(b); }
    else asset.textContent = '-';
    add(tr, el('td','', `${v.y}`), el('td','r', v.wage ? v.wage.toLocaleString('ko-KR') : '-'), asset,
      el('td','r', v.gain === null ? '-' : `${v.gain.toLocaleString('ko-KR')}${v.auto ? '†' : ''}`), el('td','r', v.known ? `${v.tax.toLocaleString('ko-KR')}${v.guess ? '*' : ''}` : '-'));
    rows.append(tr);
  }
  add(table, head, rows); scroll.append(table);
  add(box, el('summary','', '표로 보기'), scroll, el('p','note','* 는 추정 세액이에요. 해외주식 기준 (수익금 - 250만원) × 22%이며, 국내주식·계좌 혜택·실제 신고액과 다를 수 있어요. † 는 수익금을 비워 두어 마이자산의 전년 대비 증감으로 계산한 값이에요(입출금은 반영되지 않아요). 마이자산 칸을 누르면 입력해요.'));
  return done(legend, detail, chart, sum, box, help);
}

// ---- 금액 잠금
let afterUnlock = null, unlockedAt = 0, hiddenAt = 0;
function openUnlock(then){
  if ($('kdlg').open) return;
  afterUnlock = then || null; $('k-pass').value = ''; $('k-err').hidden = true; $('kdlg').showModal(); $('k-pass').focus();
}
// 화면에 있는 잠근 금액을 지움
function shut(){
  token = '';
  if (!lockState.on) return;
  lockState = {...lockState, open:false};
  records = records.map(r => lockState.cats.includes(r.cat) ? {...r, amount:0, tax:0, asset:0, memo:'', photos:[], hidden:true} : r);
  if ($('rdlg').open && editing && lockState.cats.includes(editing.cat) && !$('rdlg').dataset.busy) $('rdlg').close();
  if ($('kjdlg').open && lockState.cats.includes(KJ) && !$('kjdlg').dataset.busy) $('kjdlg').close();
  if ($('ddlg').open && lockState.cats.includes($('d-cat').value) && !$('ddlg').dataset.busy) {
    saveDraft(); $('ddlg').close(); photos = [];
    setTimeout(() => toast('잠겨서 일기 창을 닫았어요. 쓰던 글은 화면을 닫기 전까지 남아 있어요.'), 50);
  }
  hideDrafts(); render();
}
function lockNow(){ const old = token; shut(); if (old) call('relock', old).catch(() => {}); toast('잠갔어요.'); }
async function reload(){ changes++; for (let i = 0; i < 100 && loading; i++) await new Promise(r => setTimeout(r, 100)); await load(); }
$('kform').onsubmit = ev => {
  ev.preventDefault();
  const password = $('k-pass').value; if (!password) return $('k-pass').focus();
  during($('kdlg'), $('k-open'), $('k-err'), async () => {
    token = await call('unlock', password); unlockedAt = Date.now(); $('k-pass').value = '';
    await reload(); $('kdlg').close();
    const then = afterUnlock; afterUnlock = null; if (then) setTimeout(then);
  });
};
function openLockSettings(){
  const on = lockState.on;
  $('lhead').textContent = on ? '금액 잠금 바꾸기' : '금액 잠금 설정';
  for (const id of ['l-now','l-new','l-again']) $(id).value = '';
  $('l-now-box').hidden = $('l-off').hidden = !on;
  $('l-new-label').textContent = on ? '새 비밀번호 (바꿀 때만)' : '새 비밀번호 (4자 이상)';
  const chosen = on ? lockState.cats : [homeSet.chartCat, homeSet.stockCat];
  $('l-cats').replaceChildren(...cats.map(c => { const l = el('label','check'), box = el('input'); box.type = 'checkbox'; box.value = c.name; box.checked = chosen.includes(c.name); add(l, box, c.group === 'diary' ? `일기: ${c.name}` : c.name); return l; }));
  $('l-err').hidden = true;
  const send = async change => {
    const got = await call('setLock', change);
    token = got.token; unlockedAt = Date.now();
    for (const id of ['l-now','l-new','l-again']) $(id).value = '';
    await reload(); $('ldlg').close();
  };
  armDelete($('l-off'), () => during($('ldlg'), $('l-off'), $('l-err'), async () => {
    if (!$('l-now').value) throw new Error('지금 비밀번호를 넣어 주세요.');
    await send({password: $('l-now').value, off: true}); toast('잠금을 껐어요.');
  }), '잠금 끄기');
  $('lform').onsubmit = ev => {
    ev.preventDefault();
    const password = $('l-now').value, newPassword = $('l-new').value, picked = [...$('l-cats').querySelectorAll('input:checked')].map(i => i.value);
    during($('ldlg'), $('l-save'), $('l-err'), async () => {
      if (on && !password) throw new Error('지금 비밀번호를 넣어 주세요.');
      if (!on && !newPassword) throw new Error('비밀번호를 정해 주세요.');
      if (newPassword !== $('l-again').value) throw new Error('새 비밀번호 두 칸이 서로 달라요.');
      await send({password, newPassword, cats: picked}); toast(on ? '바꿨어요.' : '잠금을 설정했어요. 지금은 열려 있어요.');
    });
  };
  $('ldlg').showModal();
}
function lockPanel(){
  if (!lockState.on) return panel('금액 잠금', [], el('div','empty','원천징수처럼 남에게 보이기 싫은 분류에 비밀번호를 걸 수 있어요.'), btn('', '잠금 설정', openLockSettings));
  return panel('금액 잠금', [el('span','meta', lockState.open ? '지금 열림' : '잠김')], el('p','note', `잠근 분류: ${lockState.cats.join(', ') || '없음'}. 30분이 지나거나 화면을 2분 넘게 벗어나면 다시 잠겨요.`),
    btn('', lockState.open ? '지금 잠그기' : '잠금 풀기', () => lockState.open ? lockNow() : openUnlock()), btn('', '비밀번호·분류 바꾸기', openLockSettings));
}

// ---- 설정 탭: 홈 화면에 쓰는 값
async function saveHome(change){
  const next = {people: homeSet.people, taxes: homeSet.taxes, chartCat: homeSet.chartCat, stockCat: homeSet.stockCat, ...change};
  homeSet = await write('saveHome', next, homeSet.rev); render();
}
function simpleRows(entries){
  return entries.map(([name, sub, open]) => { const row = el('div','item'), main = btn('name', undefined, open); add(main, el('span','', name), el('small','', sub)); row.append(main); return row; });
}
function themePanel(){
  const now = () => document.documentElement.dataset.theme === 'modern' ? '모던(밝게)' : '아크(어둡게)', box = el('div','chips');
  const paint = () => [...box.children].forEach(b => b.setAttribute('aria-pressed', b.textContent === now()));
  for (const [name, t] of [['아크(어둡게)', 'arc'], ['모던(밝게)', 'modern']]) box.append(btn('', name, () => { setTheme(t); paint(); }));
  paint(); return panel('화면 색', [], box);
}
function drawHomeSettings(){
  const label = el('label','', '홈 차트에 보여 줄 분류'), select = el('select');
  select.id = 'h-chart'; options(select, recordCats(), homeSet.chartCat); if (!recordCats().includes(homeSet.chartCat)) select.value = homeSet.chartCat || recordCats()[0];
  select.onchange = async () => { select.disabled = true; try { await saveHome({chartCat: select.value}); toast('저장했어요.'); } catch (e) { toast(e.message); render(); } };
  label.append(select);
  const second = el('label','', '차트의 주식 분류'), stock = el('select');
  stock.id = 'h-stock'; const stocks = cats.filter(c => c.group === 'stock').map(c => c.name);
  stock.replaceChildren(...(stocks.length ? stocks.map(n => new Option(n, n)) : [new Option("'주식' 종류의 분류가 없어요", '')]));
  stock.value = stocks.includes(homeSet.stockCat) ? homeSet.stockCat : stock.options[0].value; stock.disabled = !stocks.length;
  stock.onchange = async () => { stock.disabled = true; try { await saveHome({stockCat: stock.value}); toast('저장했어요.'); } catch (e) { toast(e.message); render(); } };
  second.append(stock);
  $('home-box').replaceChildren(themePanel(), lockPanel(),
    panel('가족 (홈 화면)', [btn('', '+ 가족', () => openPerson())], ...(homeSet.people.length
      ? simpleRows(homeSet.people.map(p => [p.name, `${kindName(p.kind)} · ${p.year}.${p.month}.${p.day}${p.lunar ? ' (음력)' : ''}`, () => openPerson(p)]))
      : [el('div','empty','등록한 가족이 없어요.')])),
    panel('세금 납부 시기 (홈 화면)', [btn('', '+ 납부 시기', () => openTax())],
      ...simpleRows(homeSet.taxes.map((t, n) => [`${t.name} (${t.month}월)`, `${t.from}일 ~ ${t.to}일`, () => openTax(n)])), label, second));
}
for (const [key, name] of Object.entries(KINDS)) $('h-kind').append(new Option(name, key));
for (let m = 1; m <= 12; m++) { $('h-month').append(new Option(`${m}월`, m)); $('t-month').append(new Option(`${m}월`, m)); }
for (let d = 1; d <= 31; d++) $('h-day').append(new Option(`${d}일`, d));
const kindLabel = () => { $('h-ylabel').textContent = $('h-kind').value === 'wedding' ? '결혼한 해' : '태어난 해'; };
$('h-kind').onchange = kindLabel;
function openPerson(p){
  const id = p ? p.id : uid();
  $('hhead').textContent = p ? '가족 정보 고치기' : '가족 추가';
  $('h-kind').value = p ? (KINDS[p.kind] ? p.kind : 'family') : 'family'; $('h-name').value = p?.name || ''; $('h-year').value = p?.year || ''; $('h-month').value = p?.month || 1; $('h-day').value = p?.day || 1; $('h-lunar').checked = !!p?.lunar;
  kindLabel(); $('h-err').hidden = true; $('h-del').hidden = !p;
  armDelete($('h-del'), () => during($('hdlg'), $('h-del'), $('h-err'), async () => {
    await saveHome({people: homeSet.people.filter(x => x.id !== id)}); $('hdlg').close(); toast('삭제했어요.');
  }));
  $('hform').onsubmit = ev => {
    ev.preventDefault();
    const item = {id, kind: $('h-kind').value, name: $('h-name').value.trim(), year: Number($('h-year').value), month: Number($('h-month').value), day: Number($('h-day').value), lunar: $('h-lunar').checked};
    if (!item.name) return $('h-name').focus();
    during($('hdlg'), $('h-save'), $('h-err'), async () => {
      await saveHome({people: put(homeSet.people, item)}); $('hdlg').close(); toast('저장했어요.');
    });
  };
  $('hdlg').showModal();
}
function openTax(n){
  const old = n === undefined ? null : homeSet.taxes[n];
  $('thead').textContent = old ? '납부 시기 고치기' : '납부 시기 추가';
  $('t-name').value = old?.name || ''; $('t-month').value = old?.month || today.getMonth() + 1; $('t-from').value = old?.from || 1; $('t-to').value = old?.to || 31;
  $('t-err').hidden = true; $('t-del').hidden = !old;
  armDelete($('t-del'), () => during($('tdlg'), $('t-del'), $('t-err'), async () => {
    await saveHome({taxes: homeSet.taxes.filter(x => x !== old)}); $('tdlg').close(); toast('삭제했어요.');
  }));
  $('tform').onsubmit = ev => {
    ev.preventDefault();
    const item = {name: $('t-name').value.trim(), month: Number($('t-month').value), from: Number($('t-from').value), to: Number($('t-to').value)};
    if (!item.name) return $('t-name').focus();
    during($('tdlg'), $('t-save'), $('t-err'), async () => {
      await saveHome({taxes: old ? homeSet.taxes.map(x => x === old ? item : x) : [...homeSet.taxes, item]}); $('tdlg').close(); toast('저장했어요.');
    });
  };
  $('tdlg').showModal();
}

// ---- 화면
let tab = 'home', words = '', filter = '전체', month = new Date(Y, today.getMonth(), 1, 12), picked = TODAY;
// 일기 탭: 보기 방식, 보는 달, 거르기, 달력에서 고른 날
const dv = {view:'book', month:'', cat:'전체', type:'전체', stars:0, again:false, book:false, day:''};
const MONTHS_EN = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
const DAYS_EN = ['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'];
const diaries = () => records.filter(isDiary);
const filtering = () => dv.cat !== '전체' || dv.type !== '전체' || !!dv.stars || dv.again || dv.book;
// 장소 조건(종류·별점·다시 갈 곳)은 장소 한 곳이 모두 만족해야 함
const placeFits = p => (dv.type === '전체' || p.type === dv.type) && (!dv.stars || p.stars >= dv.stars) && (!dv.again || p.again);
const matched = () => diaries().filter(r => (dv.cat === '전체' || r.cat === dv.cat) && (!dv.book || r.book)
  && ((dv.type === '전체' && !dv.stars && !dv.again) || placesOf(r).some(placeFits)));
// 날짜별로 묶음. 같은 날은 먼저 적은 것부터
function byDay(list){
  const days = new Map();
  for (const r of [...list].sort((a,b) => b.date.localeCompare(a.date) || (a.updated || 0) - (b.updated || 0))) { if (!days.has(r.date)) days.set(r.date, []); days.get(r.date).push(r); }
  return days;
}
// 그날의 기념일. 시작한 해가 있으면 몇 주년·만 몇 세인지
function marksOn(date){
  const d = toDate(date);
  return allDays().filter(a => (!a.year || d.getFullYear() >= a.year) && onDate(a, d)).map(a => {
    const y = d.getFullYear() - (a.lunar && a.month >= 11 && d.getMonth() <= 1 ? 1 : 0), n = a.year ? y - a.year : 0;
    return `♥ ${a.name}${n > 0 ? ` ${isBirthday(a) ? `만 ${n}세` : `${n}주년`}` : ''}`;
  });
}
const childDays = date => homeSet.people.filter(p => relOf(p) === 'child').map(p => {
  const born = solarOf(p.year, p.month, p.day, p.lunar), d = toDate(date);
  return born && born <= d ? `${p.name} 태어난 지 ${(between(born, d) + 1).toLocaleString('ko-KR')}일째` : '';
}).filter(Boolean);
// 사진이 대부분 세로인지 가로인지에 맞춰 칸 모양을 정함 (덜 잘리게)
function arrange(box){
  const imgs = [...box.querySelectorAll('img')];
  if (!imgs.every(i => i.naturalWidth)) return;
  const most = fits => imgs.filter(fits).length * 2 > imgs.length;
  box.classList.toggle('tall', most(i => i.naturalHeight > i.naturalWidth * 1.1));
  box.classList.toggle('wide', most(i => i.naturalWidth > i.naturalHeight * 1.1));
}
function diaryPhotos(list){
  const box = el('div', `dpics ${list.length < 5 ? `n${list.length}` : 'many'}`);
  // 5장부터: 3장씩 채우고, 남는 수에 맞춰 앞의 2장 또는 4장은 두 칸 줄로
  const halves = list.length < 5 ? 0 : [0, 4, 2][list.length % 3];
  list.forEach((photo, n) => {
    const b = btn('dpic', undefined, () => viewPhoto(list, n, false)), img = el('img'), [full, small] = photo.split(':');
    b.setAttribute('aria-label', `사진 ${n+1} 크게 보기`); img.alt = `사진 ${n+1}`; img.dataset.photo = full; img.dataset.small = small;
    if (n < halves) b.classList.add('half');
    img.onload = () => arrange(box); b.append(img); box.append(b); paint(img); watch(img);
  });
  return box;
}
const marking = new Set();
async function toggleBook(r){
  if (marking.has(r.id)) return;
  marking.add(r.id); render();
  try {
    const {hidden, ...item} = r, {res: saved} = await enqueue(r.id, r.updated, b => write('saveRecord', {...item, book: !r.book}, b, token));
    records = put(records, saved); toast(saved.book ? '책자에 담았어요.' : '책자에서 뺐어요.');
  } catch (e) { toast(e.message); }
  marking.delete(r.id); render();
}
function entry(r, many){
  const box = el('section','dentry'), chips_ = el('div','dchips');
  box.dataset.id = r.id;
  box.append(add(el('div','dtitle'), el('h3','', r.title), many && el('span','dcat', r.cat)));
  const places = placesOf(r), several = places.length > 1;
  for (const p of places) chips_.append(add(el('span','dchip dplace'), el('span','', `📍 ${p.area}`), p.type && el('small','', p.type),
    p.stars ? el('b','', '★'.repeat(p.stars) + '☆'.repeat(5 - p.stars)) : null, several && p.again && el('small','', '↻ 다시 갈 곳')));
  if (r.who) chips_.append(el('span','dchip', `함께 ${r.who}`));
  if (!several && places[0]?.again) chips_.append(el('span','dchip', '다시 갈 곳'));
  if (chips_.children.length) box.append(chips_);
  if (r.hidden) { add(box, el('div','', '🔒 잠긴 일기예요.'), add(el('div','dacts'), btn('', '잠금 풀기', () => openUnlock()))); return box; }
  if (r.photos.length) box.append(diaryPhotos(r.photos), ...quick.photoHint(r.photos));
  if (r.memo) box.append(el('div','dtext', r.memo));
  const mark = btn('', r.book ? '📖 책자에 담음' : '📖 책자에 담기', () => toggleBook(r));
  mark.setAttribute('aria-pressed', !!r.book); mark.disabled = marking.has(r.id);
  box.append(add(el('div','dacts'), mark, btn('', '고치기', () => openDiary(r))));
  return box;
}
// 하루 한 쪽
function dayPage(date, items, number){
  const d = toDate(date), page = el('article','dpage'), when = el('div','dwhen');
  page.dataset.date = date;
  when.append(`${MONTHS_EN[d.getMonth()]} ${d.getFullYear()}`, el('br'), DAYS_EN[d.getDay()]);
  page.append(add(el('div','dhead'), el('div','dnum', String(d.getDate())), when, items.length === 1 && el('span','dcat', items[0].cat)));
  const marks = el('div','dmarks');
  marks.append(...marksOn(date).map(t => el('span','love', t)), ...childDays(date).map(t => el('span','', t)));
  if (marks.children.length) page.append(marks);
  page.append(...items.map(r => entry(r, items.length > 1)));
  page.append(add(el('div','dfoot'), el('span','', `${d.getFullYear()} DIARY`), el('span','', String(number))));
  return page;
}
const monthTitle = m => `${m.slice(0,4)}년 ${Number(m.slice(5))}월`;
const monthMove = (m, n) => iso(new Date(Number(m.slice(0,4)), Number(m.slice(5)) - 1 + n, 1, 12)).slice(0, 7);
function diaryBar(){
  const pickType = el('select'), pickStars = el('select'), row = el('div','filters');
  pickType.id = 'dv-type'; pickType.setAttribute('aria-label','장소 종류');
  pickType.replaceChildren(new Option('장소 종류 전체', '전체'), ...types.map(t => new Option(t, t))); pickType.value = dv.type;
  pickType.onchange = () => { dv.type = pickType.value; render(); };
  pickStars.id = 'dv-stars'; pickStars.setAttribute('aria-label','장소 별점');
  pickStars.replaceChildren(...[[0,'별점 전체'], [3,'별 3개 이상'], [4,'별 4개 이상'], [5,'별 5개']].map(([v, t]) => new Option(t, v))); pickStars.value = dv.stars;
  pickStars.onchange = () => { dv.stars = Number(pickStars.value); render(); };
  const flag = (key, name) => { const b = btn('', name, () => { dv[key] = !dv[key]; render(); }); b.setAttribute('aria-pressed', dv[key]); return b; };
  add(row, pickType, pickStars, flag('again', '다시 갈 곳'), flag('book', '책자에 담은 것'));
  const view = chips(['일기장', '달력', '오늘'], dv.again ? '' : dv.view === 'cal' ? '달력' : dv.view === 'day' ? '오늘' : '일기장', v => { dv.view = v === '달력' ? 'cal' : v === '오늘' ? 'day' : 'book'; dv.again = false; render(); });
  view.id = 'dv-view';
  const cat = chips(['전체', ...diaryCats()], dv.cat, v => { dv.cat = v; render(); });
  cat.id = 'dv-cat';
  return panel('일기', [btn('', '+ 일기', () => openDiary(null, diaryDate()))], view, cat, row);
}
// 지난해 같은 날의 일기
function yearAgo(){
  const list = byDate(diaries().filter(r => r.date.slice(5) === TODAY.slice(5) && Number(r.date.slice(0,4)) < Y));
  if (!list.length) return null;
  const years = [...new Set(list.map(r => Number(r.date.slice(0,4))))];
  return panel(`${Y - years[0]}년 전 오늘`, [], ...list.map(r => {
    const b = line(r, true); b.onclick = () => { Object.assign(dv, {view:'book', month: r.date.slice(0,7), cat:'전체', type:'전체', stars:0, again:false, book:false}); render();
      document.querySelector(`.dpage[data-date="${r.date}"]`)?.scrollIntoView({block:'start'}); };
    return b;
  }));
}
// [오늘]: 같은 월·일에 적은 일기를 올해부터 5년 치 한 화면에. ‹ › 로 하루씩, 월·일을 골라 아무 날이나 볼 수 있음
function sameDayView(){
  const md = dv.md || TODAY.slice(5), month_ = Number(md.slice(0, 2)), day_ = Number(md.slice(3));
  const days = byDay(matched().filter(r => r.date.slice(5) === md && Number(r.date.slice(0,4)) > Y - 5 && Number(r.date.slice(0,4)) <= Y));
  const move = n => { dv.md = iso(new Date(2024, month_ - 1, day_ + n, 12)).slice(5); render(); };   // 2024는 2월 29일이 있는 해
  const prev = btn('', '‹', () => move(-1)), next = btn('', '›', () => move(1)), pickM = el('select'), pickD = el('select');
  prev.id = 'dv-day-prev'; next.id = 'dv-day-next'; prev.setAttribute('aria-label','하루 전'); next.setAttribute('aria-label','하루 뒤');
  pickM.id = 'dv-md-m'; pickM.setAttribute('aria-label','월'); pickD.id = 'dv-md-d'; pickD.setAttribute('aria-label','일');
  pickM.replaceChildren(...Array.from({length: 12}, (_, i) => new Option(`${i + 1}월`, i + 1))); pickM.value = month_;
  pickD.replaceChildren(...Array.from({length: new Date(2024, month_, 0).getDate()}, (_, i) => new Option(`${i + 1}일`, i + 1))); pickD.value = day_;
  const set = (m, d) => { dv.md = iso(new Date(2024, m - 1, Math.min(d, new Date(2024, m, 0).getDate()), 12)).slice(5); render(); };
  pickM.onchange = () => set(Number(pickM.value), day_); pickD.onchange = () => set(month_, Number(pickD.value));
  const home = md === TODAY.slice(5) ? null : btn('', '오늘', () => { dv.md = ''; render(); }); if (home) home.id = 'dv-day-today';
  const allBtn = btn('', dv.all ? '하루씩' : '전체', () => { dv.all = !dv.all; render(); }); allBtn.id = 'dv-day-all';
  if (dv.all) {
    const inRange = byDay(matched().filter(r => Number(r.date.slice(0,4)) > Y - 5 && Number(r.date.slice(0,4)) <= Y)), groups = new Map(), top = add(el('div','pager'), allBtn);
    for (const date of inRange.keys()) { const k = date.slice(5); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(date); }
    const keys = [...groups.keys()].sort();
    if (!keys.length) return [top, el('div','empty glass pad', `${Y - 4}년부터 ${Y}년까지 적은 일기가 없어요.`)];
    const out = [top, el('p','note', `${Y - 4}~${Y}년 · 일기가 있는 ${keys.length}개 날짜, ${inRange.size}편`)], yearDays = {};
    for (const k of byDay(diaries()).keys()) (yearDays[k.slice(0,4)] = yearDays[k.slice(0,4)] || []).unshift(k);
    for (const k of keys) {
      out.push(el('div','dgroup', `${Number(k.slice(0,2))}월 ${Number(k.slice(3))}일`));
      for (const date of groups.get(k)) {
        const yr = date.slice(0, 4), page = dayPage(date, inRange.get(date), yearDays[yr].indexOf(date) + 1);
        page.classList.add('compact');
        out.push(el('div','dago', Number(yr) === Y ? `${yr}년 · 올해` : `${yr}년 · ${Y - Number(yr)}년 전`), page);
      }
    }
    return out;
  }
  const bar = add(el('div','pager'), prev, pickM, pickD, next, home, allBtn);
  if (!days.size) return [bar, el('div','empty glass pad', `${month_}월 ${day_}일에 적은 일기가 ${Y - 4}년부터 ${Y}년까지는 없어요.`)];
  const out = [bar, el('p','note', `${month_}월 ${day_}일 · ${Y - 4}~${Y}년 중 ${days.size}년에 일기가 있어요`)];
  for (const [date, items] of days) {
    const yr = date.slice(0, 4), n = [...byDay(diaries()).keys()].filter(k => k.startsWith(yr)).reverse().indexOf(date) + 1, page = dayPage(date, items, n);
    page.classList.add('compact');
    out.push(el('div','dago', Number(yr) === Y ? `${yr}년 · 올해` : `${yr}년 · ${Y - Number(yr)}년 전`), page);
  }
  return out;
}
function bookView(){
  const list = matched(), days = byDay(list), months = [...new Set([...days.keys()].map(k => k.slice(0,7)))];
  if (!months.length) return [el('div','empty glass pad', diaries().length ? '고른 조건에 맞는 일기가 없어요.' : '아직 일기가 없어요. [+ 일기]로 첫 날을 적어 보세요.')];
  if (!months.includes(dv.month)) dv.month = months.find(m => m <= TODAY.slice(0,7)) || months[months.length - 1];
  const at = months.indexOf(dv.month), inMonth = [...days.keys()].filter(k => k.startsWith(dv.month));
  const pager = foot => {
    const select = el('select'), older = btn('', '‹', () => { dv.month = months[at + 1]; render(); }), newer = btn('', '›', () => { dv.month = months[at - 1]; render(); });
    select.id = foot ? 'dv-month-end' : 'dv-month'; select.setAttribute('aria-label','연도와 달');
    select.replaceChildren(...months.map(m => new Option(`${monthTitle(m)} (${[...days.keys()].filter(k => k.startsWith(m)).length}일)`, m))); select.value = dv.month;
    select.onchange = () => { dv.month = select.value; render(); };
    older.disabled = at === months.length - 1; newer.disabled = at === 0; older.setAttribute('aria-label','이전 달'); newer.setAttribute('aria-label','다음 달');
    older.id = foot ? 'dv-older-end' : 'dv-older'; newer.id = foot ? 'dv-newer-end' : 'dv-newer';
    return add(el('div','pager'), older, select, newer);
  };
  // 쪽 번호는 그 해의 첫 일기부터
  const year = [...byDay(diaries()).keys()].filter(k => k.startsWith(dv.month.slice(0,4))).reverse();
  return [pager(false), ...inMonth.map(date => dayPage(date, days.get(date), year.indexOf(date) + 1)), ...(inMonth.length > 1 ? [pager(true)] : [])];
}
function calendarView(){
  const shownMonth = dv.month || TODAY.slice(0,7), first = toDate(`${shownMonth}-01`), days = byDay(matched()), grid = el('div','grid');
  dv.month = shownMonth;
  if (!dv.day.startsWith(shownMonth)) dv.day = [...days.keys()].find(k => k.startsWith(shownMonth)) || (TODAY.startsWith(shownMonth) ? TODAY : `${shownMonth}-01`);
  grid.append(...WEEK.map(w => el('div','w', w)));
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay(), 12);
  const cells = Math.ceil((first.getDay() + new Date(first.getFullYear(), first.getMonth()+1, 0).getDate()) / 7) * 7;
  for (let i = 0; i < cells; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12), key = iso(d), found = days.get(key) || [], love = marksOn(key), marks = el('span','marks');
    const b = btn('day', undefined, () => { dv.day = key; render(); });
    b.id = `dd-${key}`; if (d.getMonth() !== first.getMonth()) b.classList.add('out'); if (key === TODAY) b.classList.add('today'); if (love.length) b.classList.add('anni');
    b.setAttribute('aria-pressed', key === dv.day); b.setAttribute('aria-label', [`${nice(key)}, 일기 ${found.length}건`, ...love].join(', '));
    if (love.length) marks.append(el('span','heart','♥'));
    for (let n = 0; n < Math.min(found.length, 3); n++) marks.append(el('i','k-diary'));
    add(b, el('span','', String(d.getDate())), marks); grid.append(b);
  }
  const move = n => { dv.month = monthMove(shownMonth, n); dv.day = ''; render(); };
  const prev = btn('', '‹', () => move(-1)), next = btn('', '›', () => move(1)); prev.id = 'dv-prev'; next.id = 'dv-next'; prev.setAttribute('aria-label','이전 달'); next.setAttribute('aria-label','다음 달');
  const chosen = days.get(dv.day), year = [...byDay(diaries()).keys()].filter(k => k.startsWith(dv.day.slice(0,4))).reverse();
  return [panel(monthTitle(shownMonth), [prev, next], grid, el('p','note','● 일기 · ♥ 기념일')),
    ...(chosen ? [dayPage(dv.day, chosen, year.indexOf(dv.day) + 1)]
      : [panel(nice(dv.day), [], el('div','empty','이 날은 일기가 없어요.'), ...marksOn(dv.day).map(t => el('div','', t)), btn('', '+ 이 날 일기', () => openDiary(null, dv.day)))])];
}
const diaryDate = () => dv.view === 'cal' && dv.day ? dv.day : '';
// 네이버지도에서 장소 이름으로 찾기. 설치형 앱(안드로이드)은 지도 앱을 바로 열고(없으면 웹 지도),
// 그 밖에는 웹 지도를 새 창으로 엽니다. 갤럭시탭은 PC 화면으로 보일 때가 있어 터치도 함께 확인합니다.
function mapLink(name){
  // 구글 웹 화면은 코드 속 주소의 빗금 두 개 뒤를 설명으로 보고 잘라 버릴 수 있어 나눠 적음
  const slashes = '/' + '/';
  const q = encodeURIComponent(name), web = 'https:' + slashes + 'map.naver.com/p/search/' + q, a = el('a','maplink','네이버지도');
  const ua = navigator.userAgent, android = /Android/i.test(ua) || (/Linux/i.test(ua) && navigator.maxTouchPoints > 1);
  if (typeof cloud !== 'undefined' && android) {
    a.href = 'intent:' + slashes + 'search?query=' + q + '&appname=journal.app#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;S.browser_fallback_url=' + encodeURIComponent(web) + ';end';
  } else { a.href = web; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  a.setAttribute('aria-label', `${name} 네이버지도에서 보기`);
  return a;
}
// [다시 갈 곳]: 일기 대신 장소 목록. 같은 이름은 한 줄로 묶고 가장 최근에 표시한 때의 내용을 보여 줌
function againView(){
  const spotKey = name => name.trim().toLowerCase().replace(/\s+/g, ' '), spots = new Map(), visits = new Map();
  for (const r of diaries()) for (const p of placesOf(r)) { const k = spotKey(p.area); if (!visits.has(k)) visits.set(k, new Set()); visits.get(k).add(r.date); }
  for (const r of byDate(matched())) for (const p of placesOf(r).filter(placeFits)) if (!spots.has(spotKey(p.area))) spots.set(spotKey(p.area), {...p, date: r.date});
  const rows = [...spots.entries()].map(([key, p]) => {
    const row = el('div','spot'), where = btn('where', undefined, () => openSpot(p.date)), info = el('small');
    add(info, p.type && el('span','', p.type), p.stars ? el('b','', '★'.repeat(p.stars) + '☆'.repeat(5 - p.stars)) : null,
      el('span','', `${p.date.replaceAll('-', '.')} 방문`), visits.get(key).size > 1 && el('span','', `모두 ${visits.get(key).size}번`));
    add(where, el('strong','', p.area), info);
    return add(row, where, mapLink(p.area));
  });
  if (!rows.length) return [el('div','empty glass pad', dv.cat !== '전체' || dv.type !== '전체' || dv.stars || dv.book
    ? '고른 조건에 맞는 장소가 없어요.' : '아직 없어요. 일기에서 장소의 [다시 가고 싶어요]를 체크하면 여기에 모여요.')];
  return [panel(`다시 갈 곳 ${rows.length}곳`, [], ...rows)];
}
// 목록의 장소를 누르면 그날 일기로
function openSpot(date){
  Object.assign(dv, {view:'book', month: date.slice(0,7), cat:'전체', type:'전체', stars:0, again:false, book:false}); render();
  document.querySelector(`.dpage[data-date="${date}"]`)?.scrollIntoView({block:'start'});
}
const VIEWS = {
  home(){
    const box = el('div','home');
    add(box, homeTrips(), lastYearPanel(), familyPanel(), carePanel(), chartPanel(), recentPanel());
    return [alertCard(), diaryButton(), box];
  },
  list(){
    const list = records.filter(r => !isDiary(r) && r.cat !== '경조사비' && (filter === '전체' || r.cat === filter));
    return [panel('한 줄 기록', [], quickForm()), chips(['전체', ...recordCats()], filter, v => { filter = v; if (v !== '전체') { draft.cat = v; draft.id = ''; } render(); }), ...archive(list)];
  },
  diary(){
    if (dv.again) return [diaryBar(), ...againView()];
    return [diaryBar(), dv.view === 'day' ? null : yearAgo(), ...(dv.view === 'cal' ? calendarView() : dv.view === 'day' ? sameDayView() : bookView())].filter(Boolean);
  },
  anni(){
    const grid = el('div','grid'); grid.append(...WEEK.map(w => el('div','w', w)));
    const start = new Date(month.getFullYear(), month.getMonth(), 1 - month.getDay(), 12);
    const cells = Math.ceil((month.getDay() + new Date(month.getFullYear(), month.getMonth()+1, 0).getDate()) / 7) * 7;
    const visible = shown();
    const onDay = key => ({v: records.filter(r => r.date === key && r.cat !== '경조사비'), a: allDays().filter(a => onDate(a, toDate(key))), p: visible.filter(p => p.date <= key && key <= p.end)});
    for (let i = 0; i < cells; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12), key = iso(d), found = onDay(key), b = btn('day', undefined, () => { picked = key; render(); }), marks = el('span','marks');
      if (d.getMonth() !== month.getMonth()) b.classList.add('out'); if (key === TODAY) b.classList.add('today'); if (found.a.length) b.classList.add('anni');
      b.id = `d-${key}`;
      b.setAttribute('aria-pressed', key === picked); b.setAttribute('aria-label', [`${nice(key)}, 기록 ${found.v.length}건`, ...found.a.map(a => a.name), ...found.p.map(p => `개인일정 ${p.title}`)].join(', '));
      if (found.a.length) marks.append(el('span','heart','♥'));
      if (found.p.length) marks.append(el('i','plan-mark'));
      for (const g of [...new Set(found.v.map(group))]) marks.append(el('i', `k-${g}`));
      add(b, el('span','', String(d.getDate())), marks); grid.append(b);
    }
    const found = onDay(picked), move = n => { month = new Date(month.getFullYear(), month.getMonth()+n, 1, 12); render(); };
    const prev = btn('', '‹', () => move(-1)), next = btn('', '›', () => move(1)); prev.id = 'prev'; next.id = 'next'; prev.setAttribute('aria-label','이전 달'); next.setAttribute('aria-label','다음 달');
    const two = el('div','two');
    add(two, panel(`${month.getFullYear()}년 ${month.getMonth()+1}월`, [prev, next], grid,
        el('p','note','♥ 기념일 · ■ 개인일정 · ● 기록 (겹치는 일정은 하나만 보여요)'),
        el('h3','', nice(picked)), ...found.a.map(a => btn('', `♥ ${a.name}`, () => openDay(a))), ...found.p.map(planRow), ...(found.v.length ? found.v.map(r => line(r)) : [el('div','empty','이 날은 기록이 없어요.')]), btn('', '+ 이 날 기록 추가', () => openRecord(null, null, picked))),
      add(el('div','view'),
        familyPanel(),
        planPanel()));
    return [alertCard(), two];
  },
  gyeong: kjView,
  trip: tripView,
};
// ---- 경조사: '경조사비' 분류의 기록을 받은 것·준 것으로 모아 봄 (구분은 기록의 type 칸에 둠)
const KJ = '경조사비', KJ_GET = '받은 것', KJ_GIVE = '준 것';
const kj = {dir:'전체', person:null, q:''};
const kjAll = () => records.filter(r => r.cat === KJ);
const kjDir = r => r.type === KJ_GET ? KJ_GET : KJ_GIVE;
function kjSums(list){ let give = 0, get = 0; for (const r of list) { if (kjDir(r) === KJ_GET) get += r.amount; else give += r.amount; } return {give, get}; }
function kjRow(r){
  const b = btn('arch', undefined, () => openKj(r)), text = el('span','text');
  add(text, add(el('span','kjname'), el('b','', r.who || '(이름 없음)'), ` · ${r.title}`), r.memo && el('small','', r.memo));
  add(b, el('time','', md(r.date)), el('span', `tag ${kjDir(r) === KJ_GET ? 'in' : 'k-money'}`, kjDir(r)), text, el('span','amt', r.hidden ? '🔒' : won(r.amount)));
  return b;
}
const KJ_NY = '나연 측';
const kjNy = r => (r.memo || '').startsWith(KJ_NY);
function kjView(){
  if (!cats.some(c => c.name === KJ)) return [panel('경조사', [], el('div','empty', `설정의 분류에 '${KJ}'(돈 분류)를 먼저 만들어 주세요. 이름이 같아야 이 화면에 모여요.`))];
  const all = kjAll(), locked = all.some(r => r.hidden);
  const stat = (name, v, go) => { const e = el(go ? 'button' : 'div', 'stat glass'); if (go) { e.type = 'button'; e.onclick = go; } return add(e, el('small','', name), el('b','', locked ? '🔒' : v)); };
  const out = [], box = el('div'), q = el('input', 'search'), stBox = el('div');
  q.type = 'search'; q.placeholder = '이름·내용·메모 찾기'; q.value = kj.q || ''; q.setAttribute('aria-label', '경조사 검색');
  const draw = () => {
    const w = (kj.q || '').trim().toLowerCase(), hit = r => !w || [r.who, r.title, r.memo, r.type].some(x => (x || '').toLowerCase().includes(w));
    const dirOk = r => kj.dir === '전체' || kjDir(r) === kj.dir;
    const mine = all.filter(r => !kjNy(r) && dirOk(r) && hit(r)), ny = all.filter(r => kjNy(r) && dirOk(r) && hit(r));
    const shown = w ? [...mine, ...ny] : mine, fs = kjSums(shown);
    stBox.replaceChildren(kj.dir === '전체'
      ? add(el('div','stats'), stat('받은 것', won(fs.get), () => { kj.dir = KJ_GET; render(); }), stat('준 것', won(fs.give), () => { kj.dir = KJ_GIVE; render(); }))
      : add(el('div','stats'), stat(kj.dir + ' 합계 (누르면 전체)', won(kj.dir === KJ_GET ? fs.get : fs.give), () => { kj.dir = '전체'; render(); }), stat('건수', shown.length + '건')));
    const one = w && shown.length && shown.every(r => (r.who || '') === (shown[0].who || '')) ? (shown[0].who || '') : null;
    const rowOf = r => { const b = kjRow(r); b.onclick = () => { if (!w && r.who) { kj.q = r.who; q.value = r.who; try { history.pushState({kj:1}, ''); } catch (e) {} draw(); scrollTo({top:0}); } else openKj(r); }; return b; };
    const clear = btn('', '← 전체 보기', () => { if (history.state && history.state.kj) return history.back(); kj.q = ''; q.value = ''; draw(); });
    const sub = kjSums(shown), title = one ? `${one} 님의 기록` : w ? '검색 결과' : '내역';
    const parts = [panel(title, [el('span','', `${shown.length}건${one && !locked ? ' · 받 ' + won(sub.get) + ' · 준 ' + won(sub.give) : ''}`), ...(w ? [clear] : [])], ...(shown.length ? [add(el('div','kjgrid'), ...byDate(shown).map(rowOf))] : [el('div','empty', w ? '찾는 기록이 없어요.' : all.length ? '기록이 없어요.' : '아직 경조사 기록이 없어요. 오른쪽 아래 + 경조사 로 적어 보세요.')]))];
    if (!w && ny.length) {
      const ns = kjSums(ny), d = el('details', 'glass'), sm = el('summary', '', `${KJ_NY} · ${ny.length}건 · ${locked ? '🔒' : won(ns.get + ns.give)} (눌러서 펼치기)`);
      sm.style.cssText = 'cursor:pointer;padding:14px 16px;font-weight:700';
      add(d, sm, add(el('div','kjgrid'), ...byDate(ny).map(rowOf))); parts.push(d);
    }
    box.replaceChildren(...parts);
  };
  q.oninput = () => { kj.q = q.value; draw(); };
  out.push(chips(['전체', KJ_GET, KJ_GIVE], kj.dir, v => { kj.dir = v; render(); }), q, stBox);
  out.push(btn('', '여러 건 붙여 넣기', () => openKjb()));
  if (locked) out.push(btn('', '🔒 금액 풀기', () => openUnlock()));
  draw(); out.push(box);
  return out;
}
addEventListener('popstate', () => { if (tab === 'gyeong' && kj.q) { kj.q = ''; render(); } });
let kjEdit = null, kjId = '';
function openKj(r){
  if (lockedCat(KJ) && !token) return openUnlock(() => openKj(r ? records.find(x => x.id === r.id) : null));
  kjEdit = r || null; kjId = r ? r.id : uid();
  $('kj-head').textContent = r ? '경조사 고치기' : '경조사 적기';
  $('kj-date').value = r?.date || TODAY; $('kj-dir').value = r ? kjDir(r) : KJ_GET;
  $('kj-who').value = r?.who || (kj.person || ''); $('kj-title').value = r?.title || '';
  $('kj-amount').value = r?.amount ? r.amount.toLocaleString('ko-KR') : ''; $('kj-memo').value = r?.memo || '';
  $('kj-names').replaceChildren(...[...new Set(kjAll().map(x => x.who).filter(Boolean))].map(n => new Option(n)));
  $('kj-err').hidden = true; $('kj-save').disabled = false; $('kj-del').hidden = !r;
  armDelete($('kj-del'), () => { records = records.filter(x => x.id !== r.id); $('kjdlg').close(); render(); toast('삭제하고 있어요…');
    behind(r.id, r.updated, b => write('deleteRecord', r.id, b, token), () => { records = records.filter(x => x.id !== r.id); render(); toast('삭제했어요. 시트의 휴지통 칸에 남아요.'); }); });
  $('kjdlg').showModal();
}
$('kjform').onsubmit = ev => {
  ev.preventDefault();
  const bad = (id, text) => { $('kj-err').textContent = text; $('kj-err').hidden = false; $(id).focus(); };
  const amount = parseWon($('kj-amount').value); if (Number.isNaN(amount)) return bad('kj-amount', '숫자는 10만 이나 100,000 처럼 적어 주세요.');
  const who = $('kj-who').value.trim(), title = $('kj-title').value.trim();
  if (!who) return bad('kj-who', '이름을 적어 주세요.'); if (!title) return bad('kj-title', '어떤 일인지 적어 주세요.');
  const item = {...(kjEdit || {}), id: kjId, cat: KJ, date: $('kj-date').value, type: $('kj-dir').value, who, title, amount, memo: $('kj-memo').value.trim()};
  const base = kjEdit?.updated || 0;
  const send = {...item, photos: item.photos || []};
  {
    const prev = records.find(x => x.id === send.id);
    records = put(records, {...send, updated: base}); $('kjdlg').close(); render(); toast('저장하고 있어요…');
    return behind(send.id, base, b => write('saveRecord', send, b, token), (saved, more) => { records = settle(records, saved, more); render(); toast('저장했어요.'); },
      msg => { records = prev ? put(records, prev) : records.filter(x => x.id !== send.id); render(); openKj({...send, updated: base}); if (!base) { $('kj-head').textContent = '경조사 적기'; $('kj-del').hidden = true; } showErr('kj-err', msg); });
  }
  during($('kjdlg'), $('kj-save'), $('kj-err'), async () => {
    const saved = await write('saveRecord', send, base, token);
    records = put(records, saved); $('kjdlg').close(); render(); toast('저장했어요.');
  });
};
// ---- 경조사 여러 건 붙여 넣기 (스프레드시트에서 복사한 줄). 같은 내용은 같은 번호가 되어 다시 해도 겹쳐 쌓이지 않음
function kjbParse(){
  const rows = [], bad = [], seen = new Map();
  $('kjb-text').value.split(/\r?\n/).forEach((line, n) => {
    if (!line.trim()) return;
    let who, amountText, memo = '';
    const cols = line.split('\t').map(x => x.trim());
    if (cols.length >= 2) [who, amountText, memo = ''] = cols;
    else { const m = line.trim().match(/^(.+?)\s+([\d,]+(?:원)?)\s*(.*)$/); if (m) [, who, amountText, memo] = m; }
    const amount = who && amountText !== undefined ? parseWon(amountText) : NaN;
    if (!who || Number.isNaN(amount) || !amount) return bad.push(n + 1);
    rows.push({who: who.slice(0, 40), amount, memo: memo.trim()});
  });
  const date = $('kjb-date').value, dir = $('kjb-dir').value, title = $('kjb-title').value.trim(), prefix = $('kjb-prefix').value.trim();
  for (const r of rows) {
    r.memo = [prefix, r.memo].filter(Boolean).join(' · ').slice(0, 1000);
    const key = [date, dir, title, r.who, r.amount, r.memo].join('|'), k = (seen.get(key) || 0) + 1; seen.set(key, k);
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57; for (const c of key + '|' + k) { const x = c.charCodeAt(0); h1 = Math.imul(h1 ^ x, 2654435761); h2 = Math.imul(h2 ^ x, 1597334677); }
    r.id = 'kjb-' + (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
    Object.assign(r, {date, type: dir, title});
  }
  return {rows, bad};
}
function kjbShow(){
  const {rows, bad} = kjbParse(), total = rows.reduce((a, r) => a + r.amount, 0);
  $('kjb-sum').textContent = rows.length || bad.length ? `${rows.length}건 · 합계 ${won(total)}${bad.length ? ` · 읽지 못한 줄 ${bad.length}개 (${bad.slice(0, 8).join(', ')}번째 줄)` : ''}` : '붙여 넣으면 건수와 합계를 보여 드려요.';
  return {rows, bad};
}
function openKjb(){
  if (lockedCat(KJ) && !token) return openUnlock(() => openKjb());
  $('kjb-date').value = TODAY; $('kjb-dir').value = KJ_GET; $('kjb-title').value = ''; $('kjb-prefix').value = ''; $('kjb-text').value = '';
  $('kjb-err').hidden = true; $('kjb-save').disabled = false; kjbShow(); $('kjbdlg').showModal();
}
for (const id of ['kjb-date', 'kjb-dir', 'kjb-title', 'kjb-prefix', 'kjb-text']) $(id).oninput = kjbShow;
$('kjbform').onsubmit = ev => {
  ev.preventDefault();
  const {rows, bad} = kjbShow(), err = text => { $('kjb-err').textContent = text; $('kjb-err').hidden = false; };
  if (!$('kjb-title').value.trim()) return err('어떤 일인지 적어 주세요.');
  if (!rows.length) return err('저장할 줄이 없어요.');
  if (bad.length && !confirm(`읽지 못한 줄 ${bad.length}개는 빼고 ${rows.length}건만 저장할까요?`)) return;
  const save = $('kjb-save');
  during($('kjbdlg'), save, $('kjb-err'), async () => {
    let done = 0;
    try {
      for (const r of rows) {
        save.textContent = `저장 중 ${done}/${rows.length}`;
        const saved = await write('saveRecord', {id: r.id, cat: KJ, date: r.date, type: r.type, who: r.who, title: r.title, amount: r.amount, memo: r.memo, photos: []}, 0, token);
        records = put(records, saved); done++;
      }
    } catch (e) { render(); throw new Error(`${done}건까지 저장했어요. ${e.message} 같은 내용으로 다시 저장하면 이어서 해요.`); }
    $('kjbdlg').close(); render(); toast(`${done}건 저장했어요.`);
  });
};
// ---- 나들이: 언제·어디로·루트·일정·먹을 곳을 한 장에 계획
const TK = {move:['🚗','이동'], eat:['🍽','식사'], see:['📍','구경'], cafe:['☕','카페'], rest:['🛏','쉼'], etc:['✦','기타']};
const THOW = {'자동차':'🚗','대중교통':'🚌','도보':'🚶','자전거':'🚲','기차':'🚆','비행기':'✈','배':'⛴'};
const TSTAT = {plan:'계획 중', idea:'가고 싶은 곳', done:'다녀왔어요'};
const TCHIPS = [['계획','plan'], ['가고 싶은 곳','idea'], ['다녀온 곳','done']];
const tr = {id:null, chip:'계획'};
const tDays = t => t.date && t.end && t.end > t.date ? Math.round((toDate(t.end) - toDate(t.date)) / 864e5) + 1 : 1;
const tSum = t => ({n: t.stops.length, cost: t.stops.reduce((a, s) => a + (s.cost || 0), 0), move: t.stops.reduce((a, s) => a + (s.min || 0), 0), meals: t.stops.filter(s => s.kind === 'eat').length});
const tMin = n => n >= 60 ? `${Math.floor(n / 60)}시간${n % 60 ? ' ' + (n % 60) + '분' : ''}` : `${n}분`;
const tWhen = t => !t.date ? '날짜 미정' : t.end && t.end > t.date ? `${nice(t.date)} ~ ${nice(t.end)}` : nice(t.date);
function tDd(t){
  if (!t.date || t.status !== 'plan') return '';
  const n = Math.round((toDate(t.date) - toDate(TODAY)) / 864e5);
  return n > 0 ? `D-${n}` : n === 0 ? '오늘' : t.end && t.end >= TODAY ? '진행 중' : '지난 계획';
}
const tDayName = (t, n) => `${n}일차${t.date ? ' · ' + nice(iso(new Date(toDate(t.date).getFullYear(), toDate(t.date).getMonth(), toDate(t.date).getDate() + n - 1, 12))) : ''}`;
function tripCard(t){
  const d = t.date ? toDate(t.date) : null, s = tSum(t), dd = tDd(t), date = el('span','tdate'), body = el('span','tinfo');
  add(date, el('small','', d ? `${d.getMonth() + 1}월` : '미정'), el('b','', d ? String(d.getDate()) : '–'), el('small','', d ? WEEK[d.getDay()] : ''));
  add(body, add(el('span','ttitle'), el('strong','', t.title), dd && el('em','tbadge', dd)),
    el('small','', [t.where && `📍 ${t.where}`, t.who && `👥 ${t.who}`].filter(Boolean).join('  ') || TSTAT[t.status]),
    s.n && el('small','', `일정 ${s.n}곳${s.meals ? ` · 식사 ${s.meals}끼` : ''}${s.cost ? ` · 예상 ${won(s.cost)}` : ''}`));
  const card = add(btn('tcard', undefined, () => openTripView(t.id)), date, body); card.dataset.tid = t.id; return card;
}
function tripView(){
  if (tr.id) { const t = trips.find(x => x.id === tr.id); if (t) return tripDetail(t); tr.id = null; }
  const now = (TCHIPS.find(c => c[0] === tr.chip) || TCHIPS[0]), bar = el('div','chips');
  for (const [name, st] of TCHIPS) { const b = btn('', `${name} ${trips.filter(t => t.status === st).length}`, () => { tr.chip = name; render(); }); b.setAttribute('aria-pressed', name === now[0]); bar.append(b); }
  const key = t => t.date || (t.status === 'done' ? '0000' : '9999');
  const list = trips.filter(t => t.status === now[1]).sort((a, b) => now[1] === 'done' ? key(b).localeCompare(key(a)) : key(a).localeCompare(key(b)));
  const empty = now[1] === 'plan' ? '아직 계획이 없어요. 오른쪽 아래 + 나들이 로 첫 계획을 세워 보세요.' : now[1] === 'idea' ? '가고 싶은 곳을 날짜 없이 모아 둘 수 있어요. + 나들이 에서 "가고 싶은 곳"으로 저장해 보세요.' : '다녀온 나들이가 여기에 모여요.';
  return [bar, panel(now[0], [el('span','', `${list.length}건`)], list.length ? add(el('div','tgrid'), ...list.map(tripCard)) : el('div','empty', empty))];
}
function openTripView(id){ tr.id = id; try { history.pushState({tr:1}, ''); } catch (e) {} render(); scrollTo({top:0}); }
function tripBack(){ if (history.state && history.state.tr) return history.back(); tr.id = null; render(); }
addEventListener('popstate', () => { if (tab === 'trip' && tr.id) { tr.id = null; render(); } });
function tripRoute(t){
  const box = el('div','route'), days = tDays(t), list = t.stops.filter(s => s.name);
  let day = 0;
  list.forEach((s, i) => {
    const dn = Math.min(s.day || 1, days);
    if (days > 1 && dn !== day) { day = dn; if (i) box.append(el('span','rarrow','▸')); box.append(el('span','rday', `${dn}일차`)); }
    else if (i) box.append(el('span','rarrow', `${s.how ? THOW[s.how] + ' ' : ''}${s.min ? tMin(s.min) + ' ' : ''}→`));
    const c = el('span', `rstop tk-${s.kind}`, `${TK[s.kind][0]} ${s.name}`);
    box.append(c);
  });
  return box;
}
function tripLine(t){
  const box = el('div','tl'), days = tDays(t);
  let day = 0;
  t.stops.forEach((s, i) => {
    const dn = Math.min(s.day || 1, days);
    if (days > 1 && dn !== day) { day = dn; box.append(el('div','tday', tDayName(t, dn))); }
    if (s.how || s.min) {
      const mv = el('div','tstop tmove'), rail = el('span','trail');
      add(mv, el('span'), rail, el('span','tgo', `${THOW[s.how] || '➜'} ${s.how || '이동'}${s.min ? ' · ' + tMin(s.min) : ''}`));
      box.append(mv);
    }
    const row = el('div', `tstop tk-${s.kind}`), body = el('div','tbox'), meta = el('div','tmeta');
    add(meta, el('span','tchip', TK[s.kind][1]), s.booked && el('span','tchip ok', '예약 완료'), s.cost ? el('span','tchip', `예상 ${won(s.cost)}`) : null);
    add(body, el('div','tname', `${TK[s.kind][0]} ${s.name || s.note}`), s.menu && el('div','tmenu', `🍴 ${s.menu}`), s.name && s.note && el('div','tnote', s.note), meta, s.name && s.kind !== 'move' ? mapLink(s.name) : null);
    add(row, el('span','ttime', s.time || ''), add(el('span','trail'), el('i')), body);
    box.append(row);
  });
  return box;
}
function tripPack(t){
  if (!t.packing.length) return null;
  const box = el('div','pack'), done = t.packing.filter(p => p.done).length;
  t.packing.forEach((p, i) => {
    const c = el('input'); c.type = 'checkbox'; c.checked = p.done; c.id = `tp-pack-${i}`;
    c.onchange = async () => {
      c.disabled = true;
      try { const {res: saved} = await enqueue(t.id, t.updated, b => write('saveTrip', {...t, packing: t.packing.map((x, j) => j === i ? {...x, done: c.checked} : x)}, b)); trips = put(trips, saved); render(); }
      catch (e) { toast(e.message); render(); }
    };
    box.append(add(el('label','check'), c, p.t));
  });
  return panel(`준비물 ${done}/${t.packing.length}`, [], box);
}
async function tripToDiary(t){
  try { if (t.status !== 'done') { const {res: saved} = await enqueue(t.id, t.updated, b => write('saveTrip', {...t, status:'done'}, b)); trips = put(trips, saved); t = saved; tr.chip = '다녀온 곳'; render(); } }
  catch (e) { return toast(e.message); }
  const named = t.stops.filter(s => s.name), places = named.filter(s => ['see','eat','cafe','rest'].includes(s.kind)).map(s => s.name.slice(0, 40));
  const memo = t.stops.filter(s => s.name || s.note).map(s => [s.time, s.name || s.note, s.menu && `(${s.menu})`].filter(Boolean).join(' ')).join('\n');
  openDiary(null, t.date || TODAY);
  if (!$('ddlg').open) return;
  fillDiary({...diaryFrom(null, t.date || TODAY), title: t.title, who: t.who, area: places[0] || t.where.slice(0, 40), more: places.slice(1, 5).map(a => ({area: a, type: defaultType(), stars: 0, again: false})), memo});
}
// 공유용 파일: 혼자 열리는 html 한 장. 비용은 빼고(개인 자료), 일정·준비물·지도 링크만 담음
function tripHtml(t){
  const e = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const days = tDays(t), map = n => `https:${'/' + '/'}map.naver.com/p/search/${encodeURIComponent(n)}`;
  let day = 0, rows = '';
  t.stops.forEach(s => {
    const dn = Math.min(s.day || 1, days);
    if (days > 1 && dn !== day) { day = dn; rows += `<h2>${e(tDayName(t, dn))}</h2>`; }
    if (s.how || s.min) rows += `<div class="go">${THOW[s.how] || '➜'} ${e(s.how || '이동')}${s.min ? ' · ' + e(tMin(s.min)) : ''}</div>`;
    rows += `<div class="stop"><span class="time">${e(s.time || '')}</span><div><b>${TK[s.kind][0]} ${e(s.name || s.note)}</b>`
      + (s.booked ? ' <i>예약 완료</i>' : '') + (s.menu ? `<div>🍴 ${e(s.menu)}</div>` : '') + (s.name && s.note ? `<div class="note">${e(s.note)}</div>` : '')
      + (s.name && s.kind !== 'move' ? `<div><a href="${map(s.name)}">네이버지도</a></div>` : '') + `</div></div>`;
  });
  const pack = t.packing.length ? `<h2>준비물</h2><ul>${t.packing.map(p => `<li>${e(p.t)}</li>`).join('')}</ul>` : '';
  const sub = [t.where && `📍 ${t.where}`, t.who && `👥 ${t.who}`].filter(Boolean).map(e).join(' &nbsp;·&nbsp; ');
  if (!rows) rows = '<p class="when">일정은 아직 정하지 않았어요.</p>';
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(t.title)}</title><style>`
    + `body{margin:0;background:#fbf6ee;color:#3a3128;font:16px/1.6 system-ui,"Apple SD Gothic Neo","Malgun Gothic",sans-serif}main{max-width:620px;margin:0 auto;padding:22px 18px 48px}`
    + `h1{font-size:24px;margin:0 0 4px}h2{font-size:16px;margin:26px 0 8px;color:#b4552d;border-bottom:1px solid #e8dccb;padding-bottom:4px}.when{color:#7a6a58}`
    + `.stop{display:flex;gap:12px;padding:9px 0;border-bottom:1px dashed #e8dccb}.time{flex:none;width:48px;color:#b4552d;font-variant-numeric:tabular-nums}`
    + `.go{margin:2px 0 2px 60px;color:#8a7a68;font-size:13.5px}.note{color:#7a6a58;font-size:14px}i{font-style:normal;font-size:12px;background:#e6f2e2;color:#3c7a35;border-radius:9px;padding:1px 7px}`
    + `a{color:#2a6fb0}ul{padding-left:20px}li{margin:3px 0}footer{margin-top:30px;color:#a89a88;font-size:12px}</style></head><body><main>`
    + `<h1>${e(t.title)}</h1><div class="when">${e(tWhen(t))}</div><div class="when">${sub}</div>${rows}${pack}<footer>일상 기록에서 만든 파일이에요.</footer></main></bo${'dy>'}</ht${'ml>'}`;
}
async function shareTrip(t){
  const html = tripHtml(t), name = `${t.title.replace(/[\\/:*?"<>|]/g, ' ').trim() || '나들이'}.html`, file = new File([html], name, {type:'text/html'});
  try { if (navigator.canShare && navigator.canShare({files: [file]})) { await navigator.share({files: [file], title: t.title}); return; } }
  catch (err) { if (err && err.name === 'AbortError') return; }
  const url = URL.createObjectURL(file), a = el('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000); toast('공유용 파일을 만들었어요. 받은 파일을 보내 주세요.');
}
function tripDetail(t){
  const s = tSum(t), dd = tDd(t), stat = (name, v) => add(el('div','stat glass'), el('small','', name), el('b','', v));
  const head = panel(t.title, [btn('', '← 목록', tripBack), btn('', '공유용 파일 만들기', () => shareTrip(t)), btn('', '고치기', () => openTrip(t))],
    add(el('div','thero'), el('div','twhen', `${tWhen(t)}${dd ? ' · ' + dd : ''}`),
      el('div','tsub', [t.where && `📍 ${t.where}`, t.who && `👥 ${t.who}`, TSTAT[t.status]].filter(Boolean).join('  ·  ')), t.memo && el('p','tmemo', t.memo)));
  const out = [head];
  if (s.n) out.push(add(el('div','stats'), stat('일정', `${s.n}곳`), stat('식사', `${s.meals}끼`), stat('이동 시간', s.move ? tMin(s.move) : '–'), stat('예상 비용', s.cost ? won(s.cost) : '–')));
  if (t.stops.some(x => x.name)) out.push(panel('루트', [], tripRoute(t)));
  out.push(panel('일정표', [], ...(s.n ? [tripLine(t)] : [el('div','empty','일정을 아직 안 적었어요. 고치기에서 시간·장소·먹을 것을 줄마다 적어 보세요.')])));
  const pack = tripPack(t); if (pack) out.push(pack);
  out.push(add(el('div','acts tacts'), btn('', '다녀왔어요 → 일기 쓰기', () => tripToDiary(t))));
  return out;
}
let tpStops = [], tpEdit = null, tpId = '';
const tpDaysNow = () => { const a = $('tp-date').value, b = $('tp-end').value; return a && b && b > a ? Math.round((toDate(b) - toDate(a)) / 864e5) + 1 : 1; };
function drawTpStops(){
  const days = tpDaysNow();
  $('tp-stops').replaceChildren(...tpStops.map((s, i) => {
    const box = el('div', `tedit tk-${s.kind}`), r1 = el('div','trow'), r3 = el('div','trow'), r5 = el('div','trow'), r6 = el('div','trow acts2');
    const inp = (type, val, ph, set, id, max) => { const e = el('input'); e.type = type; e.value = val || ''; e.placeholder = ph; e.id = `tp-${id}-${i}`; if (max) e.maxLength = max; e.oninput = () => set(e.value); e.setAttribute('aria-label', ph); return add(el('label','tcap'), el('small','', ph), e); };
    const pick = (list, val, set, id, label) => { const e = el('select'); e.id = `tp-${id}-${i}`; e.replaceChildren(...list); e.value = val; e.onchange = () => set(e.value); e.setAttribute('aria-label', label); return add(el('label','tcap'), el('small','', label), e); };
    if (days > 1) r1.append(pick(Array.from({length: days}, (_, n) => new Option(`${n + 1}일차`, n + 1)), Math.min(s.day || 1, days), v => { s.day = Number(v); }, 'day', '며칠째'));
    r1.append(inp('time', s.time, '시간', v => { s.time = v; }, 'time'),
      pick(Object.entries(TK).map(([k, v]) => new Option(`${v[0]} ${v[1]}`, k)), s.kind, v => { s.kind = v; drawTpStops(); }, 'kind', '종류'));
    const name = inp('text', s.name, '장소 (예: 두물머리)', v => { s.name = v; }, 'name', 60);
    const rows = [r1, add(el('div','trow'), name)];
    if (s.kind === 'eat' || s.kind === 'cafe') rows.push(add(el('div','trow'), inp('text', s.menu, '먹을 것 (예: 칼국수)', v => { s.menu = v; }, 'menu', 80)));
    rows.push(add(el('div','trow'), inp('text', s.note, '메모 (예: 주차 무료, 웨이팅 있음)', v => { s.note = v; }, 'note', 300)));
    add(r3, pick([new Option('선택 안 함', ''), ...Object.entries(THOW).map(([k, v]) => new Option(`${v} ${k}`, k))], s.how || '', v => { s.how = v; }, 'how', '여기까지 이동 방법'),
      inp('number', s.min || '', '걸리는 시간(분)', v => { s.min = Number(v) || 0; }, 'min'), inp('number', s.cost || '', '예상 비용(원)', v => { s.cost = Number(v) || 0; }, 'cost'));
    r3.querySelectorAll('input[type=number]').forEach(e => { e.min = 0; e.inputMode = 'numeric'; });
    rows.push(r3);
    const booked = el('input'); booked.type = 'checkbox'; booked.checked = !!s.booked; booked.id = `tp-booked-${i}`; booked.onchange = () => { s.booked = booked.checked; };
    add(r6, add(el('label','check'), booked, '예약했어요'),
      Object.assign(btn('', '↑', () => { if (i) { [tpStops[i - 1], tpStops[i]] = [tpStops[i], tpStops[i - 1]]; drawTpStops(); } }), {id: `tp-up-${i}`, ariaLabel: '위로'}),
      Object.assign(btn('', '↓', () => { if (i < tpStops.length - 1) { [tpStops[i + 1], tpStops[i]] = [tpStops[i], tpStops[i + 1]]; drawTpStops(); } }), {id: `tp-down-${i}`}),
      btn('drop', '이 줄 빼기', () => { tpStops.splice(i, 1); drawTpStops(); }));
    rows.push(r6);
    return add(box, ...rows);
  }));
}
function openTrip(t, more){
  tpEdit = t || null; tpId = t ? t.id : uid();
  $('tphead').textContent = t ? '나들이 계획 고치기' : '새 나들이 계획';
  $('tp-title').value = t?.title || ''; $('tp-date').value = t?.date || ''; $('tp-end').value = t?.end || '';
  $('tp-status').value = t?.status || (tr.chip === '가고 싶은 곳' ? 'idea' : 'plan');
  $('tp-where').value = t?.where || ''; $('tp-who').value = t?.who || ''; $('tp-memo').value = t?.memo || '';
  $('tp-pack').value = (t?.packing || []).map(p => p.t).join('\n');
  tpStops = (t?.stops || []).map(s => ({...s, day: s.day || 1}));
  if (more || !t) tpStops.push({day: 1, time: '', kind: 'see', name: '', note: '', menu: '', cost: 0, booked: false, how: '', min: 0});
  $('tp-err').hidden = true; $('tp-del').hidden = !t;
  armDelete($('tp-del'), () => { trips = trips.filter(x => x.id !== t.id); tr.id = null; $('tpdlg').close(); render(); toast('삭제하고 있어요…');
    behind(t.id, t.updated, b => write('deleteTrip', t.id, b), () => { trips = trips.filter(x => x.id !== t.id); render(); toast('삭제했어요. 시트의 휴지통 칸에 남아요.'); }); });
  $('tp-date').onchange = $('tp-end').onchange = drawTpStops;
  $('tp-addstop').onclick = () => { tpStops.push({day: Math.min(tpStops.length ? tpStops[tpStops.length - 1].day || 1 : 1, tpDaysNow()), time: '', kind: 'see', name: '', note: '', menu: '', cost: 0, booked: false, how: '', min: 0}); drawTpStops(); $(`tp-name-${tpStops.length - 1}`).focus(); };
  $('tp-sort').onclick = () => { tpStops.sort((a, b) => ((a.day || 1) - (b.day || 1)) || (a.time || '99:99').localeCompare(b.time || '99:99')); drawTpStops(); };
  drawTpStops();
  $('tpform').onsubmit = ev => {
    ev.preventDefault();
    const title = $('tp-title').value.trim(); if (!title) return $('tp-title').focus();
    const was = new Map((tpEdit?.packing || []).map(p => [p.t, p.done])), days = tpDaysNow();
    const packing = $('tp-pack').value.split('\n').map(x => x.trim().slice(0, 40)).filter(Boolean).map(x => ({t: x, done: !!was.get(x)}));
    const item = {id: tpId, title, date: $('tp-date').value, end: $('tp-end').value, where: $('tp-where').value.trim(), who: $('tp-who').value.trim(), status: $('tp-status').value, memo: $('tp-memo').value.trim(),
      stops: tpStops.map(s => ({...s, day: Math.min(s.day || 1, days), cost: Number(s.cost) || 0, min: Number(s.min) || 0})), packing};
    const base = tpEdit?.updated || 0, prev = trips.find(x => x.id === item.id);
    trips = put(trips, {...item, updated: base});
    tr.chip = TCHIPS.find(c => c[1] === item.status)[0]; tab = 'trip'; tr.id = item.id;
    $('tpdlg').close(); try { history.pushState({tr:1}, ''); } catch (e) {} render(); scrollTo({top:0}); toast('저장하고 있어요…');
    behind(item.id, base, b => write('saveTrip', item, b), (saved, more) => { trips = settle(trips, saved, more); render(); toast('저장했어요.'); },
      msg => { trips = prev ? put(trips, prev) : trips.filter(x => x.id !== item.id); tr.id = null; render(); openTrip({...item, updated: base}); if (!base) { $('tphead').textContent = '새 나들이 계획'; $('tp-del').hidden = true; } showErr('tp-err', msg); });
  };
  $('tpdlg').showModal();
}
const NAV = [['home','⌂','홈'], ['diary','✎','일기'], ['anni','♥','기념일'], ['trip','⚑','나들이'], ['list','▤','기록'], ['gyeong','✉','경조사'], ['set','⚙','설정']];
function go(name){ tab = name; if (name === 'trip') tr.id = null; words = ''; $('q').value = ''; if (name === 'set') enterSettings(); render(); scrollTo({top:0}); }
function render(){
  quick.keep();
  drawState();
  const setting = ready && tab === 'set' && !words;
  $('add').hidden = !ready || setting; $('setbox').hidden = !setting; $('view').hidden = setting;
  $('add').textContent = tab === 'diary' && !words ? '+ 일기' : tab === 'gyeong' && !words ? '+ 경조사' : tab === 'trip' && !words ? '+ 나들이' : '+ 기록';
  $('nav').replaceChildren(...NAV.map(([key, icon, name]) => { const b = btn('', undefined, () => go(key)), i = el('i','', icon); i.setAttribute('aria-hidden','true'); add(b, i, name); if (key === tab && !words) b.setAttribute('aria-current','page'); return b; }));
  if (!ready) return $('view').replaceChildren();
  if (setting) { $('view').replaceChildren(); drawHomeSettings(); drawCats(); return drawSettings(); }
  // 다시 그려도 입력하던 칸의 커서를 유지
  const now = document.activeElement, keep = $('view').contains(now) && now.id ? {id: now.id, from: now.selectionStart, to: now.selectionEnd} : null;
  if (words) {
    const parts = words.toLowerCase().split(/\s+/).filter(Boolean), found = records.filter(r => parts.every(w => wordsOf(r).includes(w)));
    const marked = allDays().filter(a => parts.every(w => a.name.toLowerCase().includes(w)));
    const planned = shown().filter(p => parts.every(w => `${p.title} 개인일정 ${p.date}`.toLowerCase().includes(w)));
    $('view').replaceChildren(panel(`'${words}' 찾은 결과 ${found.length + marked.length + planned.length}건`, [], ...marked.map(a => btn('', `♥ ${a.name}`, () => openDay(a))), ...planned.map(planRow)), ...(found.length || !(marked.length + planned.length) ? archive(found) : []));
  } else $('view').replaceChildren(...VIEWS[tab]());
  if (keep) { const e = $(keep.id); if (e) { e.focus({preventScroll:true}); if (typeof keep.from === 'number') try { e.setSelectionRange(keep.from, keep.to); } catch {} } }
}

// ---- 자세히 적기·고치기
let toastTimer;
function toast(text){ $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 3200); }
function armDelete(button, run, label = '삭제'){ button.textContent = label; delete button.dataset.armed; button.onclick = () => { if (button.dataset.armed) { delete button.dataset.armed; button.textContent = label; return run(); } button.dataset.armed = '1'; button.textContent = `한 번 더 누르면 ${label}`; }; }
// 저장하는 동안에는 창의 단추를 잠그고 닫히지 않게 함
async function during(dialog, button, errorBox, work){
  if (dialog.dataset.busy) return;
  const before = button.textContent, locked = [...dialog.querySelectorAll('button,input,select,textarea')].filter(e => !e.disabled);
  dialog.dataset.busy = '1'; errorBox.hidden = true; locked.forEach(e => e.disabled = true); button.textContent = /삭제/.test(before) ? '삭제 중…' : /연결/.test(before) ? '연결 중…' : '저장 중…';
  try { await work(); }
  catch (e) { errorBox.textContent = e.message; errorBox.hidden = false; }
  delete dialog.dataset.busy; locked.forEach(e => e.disabled = false); button.textContent = before;
}
let editing = null, newId = '', photos = [], photoBox = 'f-thumbs';
function drawThumbs(){
  $(photoBox).replaceChildren(...photos.map((photo, n) => { const b = btn('pic', undefined, () => viewPhoto(photos, n, true)); b.setAttribute('aria-label', `사진 ${n+1} 크게 보기`); b.append(thumb(photo)); return b; }));
}
async function viewPhoto(list, n, removable){
  const photo = list[n], img = $('p-img'), note = $('p-note');
  armDelete($('p-remove'), () => { photos.splice(photos.indexOf(photo), 1); $('pdlg').close(); drawThumbs(); saveDraft(); toast('저장을 누르면 사진이 빠져요.'); }, '이 사진 빼기');
  $('p-remove').hidden = !removable;
  img.removeAttribute('src'); note.textContent = ''; $('pdlg').dataset.photo = '';
  $('pdlg').showModal();
  if (typeof photo !== 'string') { img.src = photo.full || photo.url; return; }
  const id = photo.split(':')[0]; $('pdlg').dataset.photo = id; note.textContent = '불러오는 중이에요…';
  try {
    const had = photoData.get(id) || await quick.devicePhoto(id);
    if ($('pdlg').dataset.photo !== id) return;
    if (had) { img.src = had; note.textContent = ''; return; }
    await quick.forPhoto();
    if ($('pdlg').dataset.photo !== id) return;
    const data = (await call('getPhotos', [id]))[id];
    quick.keepPhoto(id, data);
    if ($('pdlg').dataset.photo !== id) return;
    if (data) { img.src = data; note.textContent = ''; } else note.textContent = '드라이브에서 사진을 찾지 못했어요.';
  } catch (e) { note.textContent = e.message; }
}
function showFields(){
  const g = groupOf($('f-cat').value);
  for (const e of $('rform').querySelectorAll('[data-g]')) e.hidden = !e.dataset.g.split(' ').includes(g);
  $('l-title').textContent = '내용';
  $('l-amount').textContent = g === 'car' ? '비용 (선택)' : g === 'stock' ? '수익금 (손실은 앞에 -, 비우면 마이자산 증감)' : '금액 (선택)';
  $('f-amount').inputMode = g === 'stock' ? 'text' : 'numeric';
}
$('f-cat').onchange = showFields;
function openRecord(r, cat, date){
  if (r && isDiary(r)) return openDiary(r);
  if (r?.hidden) return openUnlock(() => { const found = records.find(x => x.id === r.id); if (found && !found.hidden) openRecord(found); });
  editing = r || null; newId = r ? r.id : uid(); photos = [...(r?.photos || [])]; photoBox = 'f-thumbs';
  $('rhead').textContent = r ? '기록 고치기' : '새 기록';
  options($('f-cat'), recordCats(), r?.cat || cat || (filter !== '전체' ? filter : draft.cat)); $('f-date').value = r?.date || date || TODAY;
  for (const k of ['title','memo','shop','who']) $('f-' + k).value = r?.[k] || '';
  for (const k of ['amount','km','tax','asset']) $('f-' + k).value = r?.[k] ? r[k].toLocaleString('ko-KR') : '';
  $('f-photo').value = ''; $('r-err').hidden = true; $('r-save').disabled = false;
  $('r-del').hidden = !r;
  armDelete($('r-del'), () => { records = records.filter(x => x.id !== r.id); $('rdlg').close(); render(); toast('삭제하고 있어요…');
    behind(r.id, r.updated, b => write('deleteRecord', r.id, b, token), () => { records = records.filter(x => x.id !== r.id); render(); toast('삭제했어요. 시트의 휴지통 칸에 남아요.'); }); });
  drawThumbs(); showFields(); $('rdlg').showModal();
}
// 사진 고르기 (기록·일기 입력창이 함께 씀)
let shrinking = 0;
async function pickPhotos(input, saveButton, errorBox){
  const picks = [...input.files]; input.value = '';
  const target = photos;
  shrinking++; saveButton.disabled = true;
  for (const f of picks) {
    if (target.length >= 20) { errorBox.textContent = '사진은 한 번에 20장까지예요.'; errorBox.hidden = false; break; }
    try { target.push(await shrink(f)); if (target === photos) drawThumbs(); }
    catch (e) { errorBox.textContent = e.message; errorBox.hidden = false; }
  }
  if (!--shrinking) saveButton.disabled = false;
}
$('f-photo').onchange = () => pickPhotos($('f-photo'), $('r-save'), $('r-err'));
$('d-photo').onchange = () => pickPhotos($('d-photo'), $('d-save'), $('d-err'));
// 새로 고른 사진을 드라이브에 올림. 올린 것은 바로 바꿔 두어, 저장이 실패해 다시 눌러도 또 올리지 않음
async function uploadPhotos(list, button, done){
  for (let n = 0; n < list.length; n++) {
    const p = list[n]; if (typeof p === 'string') continue;
    button.textContent = `사진 올리는 중 ${n+1}/${list.length}`;
    const ref = await call('uploadPhoto', p.full.split(',')[1], p.small.split(',')[1]);
    photoData.set(ref.split(':')[1], p.small); list[n] = ref; done?.();
  }
  button.textContent = '저장 중…';
}
const fail = (id, text) => { $('r-err').textContent = text; $('r-err').hidden = false; $(id).focus(); };
$('rform').onsubmit = ev => {
  ev.preventDefault(); if (shrinking) return;
  const cat = $('f-cat').value, g = groupOf(cat);
  // 분류를 그대로 두면 지금 안 보이는 칸의 값도 남김
  const item = {...(editing && editing.cat === cat ? editing : {}), id: newId, cat, date: $('f-date').value, title: $('f-title').value.trim(), memo: $('f-memo').value.trim()};
  if (editing?.planId) item.planId = editing.planId;
  if (!item.title) return fail('f-title', '내용을 적어 주세요.');
  for (const k of g === 'money' ? ['amount'] : g === 'car' ? ['amount','km'] : g === 'stock' ? ['asset','amount','tax'] : []) { const n = (g === 'stock' && k === 'amount' ? parseSigned : parseWon)($('f-' + k).value); if (Number.isNaN(n)) return fail('f-' + k, '숫자는 35,000 이나 35만 처럼 적어 주세요.'); item[k] = n; }
  if (g === 'car') item.shop = $('f-shop').value.trim();
  if (g === 'memo') item.who = $('f-who').value.trim();
  const base = editing?.updated || 0;
  if (photos.every(p => typeof p === 'string')) {
    // 새 사진이 없으면(잠그는 분류도) 화면은 바로 넘기고 저장은 뒤에서(대기열은 기기에 남기지 않음)
    const send = {...item, photos: photos.slice()}, prev = records.find(x => x.id === send.id);
    records = put(records, {...send, updated: base}); opened[send.date.slice(0,4)] = true; $('rdlg').close(); render(); toast('저장하고 있어요…');
    return behind(send.id, base, b => write('saveRecord', send, b, token), (saved, more) => { records = settle(records, saved, more); render(); toast('저장했어요.'); },
      msg => { records = prev ? put(records, prev) : records.filter(x => x.id !== send.id); render(); openRecord({...send, updated: base}); if (!base) { $('rhead').textContent = '새 기록'; $('r-del').hidden = true; } showErr('r-err', msg); });
  }
  during($('rdlg'), $('r-save'), $('r-err'), async () => {
    await uploadPhotos(photos, $('r-save'));
    const saved = await write('saveRecord', {...item, photos}, base, token);
    records = put(records, saved); opened[saved.date.slice(0,4)] = true; $('rdlg').close(); render(); toast('저장했어요.');
  });
};

// ---- 일기 쓰기. 저장하기 전의 글은 이 기기에 임시로 남김 (새로 고른 사진은 빼고)
const DRAFT = 'diary-draft:';
const memoryDrafts = new Map();   // 잠그는 분류의 글은 기기에 남기지 않고 화면이 켜져 있는 동안만
const lockedCat = cat => lockState.on && lockState.cats.includes(cat);
function readDraft(key){
  if (memoryDrafts.has(key)) return memoryDrafts.get(key);
  try { return JSON.parse(localStorage.getItem(DRAFT + key)); } catch { return null; }
}
function keepDraft(key, value){
  memoryDrafts.delete(key);
  try { localStorage.removeItem(DRAFT + key); } catch {}
  if (!value) return;
  if (!lockedCat(value.cat)) try { return localStorage.setItem(DRAFT + key, JSON.stringify(value)); } catch {}
  memoryDrafts.set(key, value);
}
const storedDrafts = () => { try { return Object.keys(localStorage).filter(k => k.startsWith(DRAFT)); } catch { return []; } };
// 잠그는 분류가 된 임시 글은 기기에서 지우고 화면에만 둠
function hideDrafts(){
  for (const name of storedDrafts()) { const key = name.slice(DRAFT.length), v = readDraft(key); if (v && lockedCat(v.cat)) keepDraft(key, v); }
}
function clearDrafts(){ memoryDrafts.clear(); for (const name of storedDrafts()) try { localStorage.removeItem(name); } catch {} }
// 설치형 앱에서 로그아웃하면 임시 글도 지움
document.addEventListener('click', ev => { if (ev.target.id === 'logout') clearDrafts(); }, true);

let dEdit = null, dOriginal = null, dKey = '', dId = '', dStars = 0, dMore = [], dHold = false, dFilling = false;
const copyPlaces = list => (list || []).map(p => ({area: p.area || '', type: p.type || '', stars: p.stars || 0, again: !!p.again}));
const diaryFrom = (r, date) => ({base: r?.updated || 0, id: r?.id || uid(), date: r?.date || date || TODAY,
  cat: r?.cat || (dv.cat !== '전체' ? dv.cat : diaryCats()[0]), title: r?.title || '', memo: r?.memo || '', who: r?.who || '', area: r?.area || '',
  type: r?.type || defaultType(), again: !!r?.again, book: !!r?.book, stars: r?.stars || 0, more: copyPlaces(r?.more), photos: [...(r?.photos || [])]});
const diaryValues = () => ({base: dEdit?.updated || 0, id: dId, date: $('d-date').value, cat: $('d-cat').value, title: $('d-title').value, memo: $('d-memo').value,
  who: $('d-who').value, area: $('d-area').value, type: $('d-type').value, again: $('d-again').checked, book: $('d-book').checked, stars: dStars, more: copyPlaces(dMore),
  photos: photos.filter(p => typeof p === 'string')});
const SAME_KEYS = ['date','cat','title','memo','who','area','type','again','book','stars','more','photos'];
const sameDiary = (a, b) => SAME_KEYS.every(k => JSON.stringify(a[k]) === JSON.stringify(b[k]));
function saveDraft(){
  if (!$('ddlg').open || photoBox !== 'd-thumbs' || dHold || dFilling) return;
  const v = diaryValues();
  const worth = dEdit ? !sameDiary(v, dOriginal) : !!(v.title.trim() || v.memo.trim() || v.who.trim() || v.area.trim() || v.more.some(p => p.area.trim()) || v.photos.length);
  keepDraft(dKey, worth ? v : null);
}
function rateButtons(box, value, pick, name){
  box.replaceChildren(...[1,2,3,4,5].map(n => { const b = btn('', n <= value ? '★' : '☆', () => pick(value === n ? 0 : n)); b.setAttribute('aria-label', `${name}별점 ${n}점`); return b; }));
}
function drawRate(){ rateButtons($('d-rate'), dStars, n => { dStars = n; drawRate(); saveDraft(); }, ''); }
const showPlace = () => {
  const first = !!$('d-area').value.trim();
  $('d-place').hidden = !first;
  $('d-addplace').hidden = dMore.length >= 4 || (!first && !dMore.length);
};
// 두 번째부터의 장소 입력 칸. 장소를 더하거나 뺄 때만 다시 그림
function drawPlaces(){
  $('d-more').replaceChildren(...dMore.map((p, i) => {
    const n = i + 2, box = el('div','xplace'), more = el('div','place'), name = el('input'), kind = el('select'), line = el('div','starline'), rate = el('div','rate'), again = el('input');
    name.id = `d-area-${n}`; name.maxLength = 40; name.value = p.area; name.placeholder = '예: 해변 앞 카페';
    kind.id = `d-type-${n}`; options(kind, types, p.type || defaultType()); p.type = kind.value;
    rate.id = `d-rate-${n}`; rate.setAttribute('role','group'); rate.setAttribute('aria-label', `장소 ${n} 별점`);
    again.type = 'checkbox'; again.id = `d-again-${n}`; again.checked = p.again;
    const stars = () => rateButtons(rate, p.stars, v => { p.stars = v; stars(); saveDraft(); }, `장소 ${n} `);
    const show = () => { more.hidden = !name.value.trim(); };
    // 입력 창의 임시 저장보다 먼저 값을 옮겨 둠
    name.oninput = () => { p.area = name.value; show(); };
    kind.oninput = kind.onchange = () => { p.type = kind.value; };
    again.oninput = again.onchange = () => { p.again = again.checked; };
    const drop = btn('drop', '이 장소 빼기', () => { dMore.splice(i, 1); drawPlaces(); showPlace(); saveDraft(); });
    stars(); show();
    add(line, el('span','', '장소 별점'), rate);
    add(more, add(el('label','', '장소 종류'), kind), line, add(el('label','check'), again, '다시 가고 싶어요'));
    return add(box, add(el('label','', `장소 ${n}`), name), more, drop);
  }));
}
$('d-addplace').onclick = () => {
  if (dMore.length >= 4) return;
  dMore.push({area: '', type: defaultType(), stars: 0, again: false});
  drawPlaces(); showPlace(); $(`d-area-${dMore.length + 1}`).focus(); saveDraft();
};
function fillDiary(v){
  dFilling = true; dId = v.id; dStars = v.stars; dMore = copyPlaces(v.more); photos = [...v.photos];
  options($('d-cat'), diaryCats(), v.cat); options($('d-type'), types, v.type);
  for (const k of ['date','title','memo','who','area']) $('d-' + k).value = v[k] || '';
  $('d-again').checked = !!v.again; $('d-book').checked = !!v.book;
  drawRate(); drawPlaces(); drawThumbs(); showPlace(); dFilling = false;
}
function openDiary(r, date){
  if (r?.hidden) return openUnlock(() => { const found = records.find(x => x.id === r.id); if (found && !found.hidden) openDiary(found); });
  if (!diaryCats().length) return toast('설정에서 일기 분류를 먼저 만들어 주세요.');
  dEdit = r || null; dKey = r ? r.id : 'new'; dOriginal = diaryFrom(r, date); photoBox = 'd-thumbs';
  const kept = readDraft(dKey);
  let values = dOriginal, note = '';
  dHold = false;
  if (kept && (!r || kept.base === r.updated)) { values = {...dOriginal, ...kept}; note = '쓰던 내용을 불러왔어요. 새로 고른 사진은 다시 골라 주세요.'; $('d-fresh').textContent = '처음부터'; }
  else if (kept) { dHold = true; note = '임시로 남긴 글이 있는데, 그 뒤에 다른 곳에서 바뀌었어요.'; $('d-fresh').textContent = '임시 글 불러오기'; }
  $('dhead').textContent = r ? '일기 고치기' : '새 일기';
  $('d-note-text').textContent = note; $('d-note').hidden = !note;
  $('d-photo').value = ''; $('d-err').hidden = true; $('d-save').disabled = false; $('d-del').hidden = !r;
  fillDiary(values);
  armDelete($('d-del'), () => { const key = dKey; records = records.filter(x => x.id !== r.id); $('ddlg').close(); render(); toast('삭제하고 있어요…');
    behind(r.id, r.updated, b => write('deleteRecord', r.id, b, token), () => { records = records.filter(x => x.id !== r.id); keepDraft(key, null); render(); toast('삭제했어요. 시트의 휴지통 칸에 남아요.'); }); });
  $('ddlg').showModal();
}
$('d-fresh').onclick = () => {
  if (dHold) {
    const kept = readDraft(dKey); dHold = false;
    if (kept) fillDiary({...dOriginal, ...kept});
    $('d-note-text').textContent = '임시 글을 불러왔어요. 저장하면 지금 내용을 바꿔요.'; $('d-fresh').textContent = '처음부터';
  } else {
    if (!confirm('쓰던 내용을 지우고 처음 상태로 돌아갈까요?')) return;
    keepDraft(dKey, null); fillDiary(dEdit ? diaryFrom(dEdit) : diaryFrom(null, dOriginal.date)); $('d-note').hidden = true;
  }
};
$('dform').addEventListener('input', () => { showPlace(); saveDraft(); });
$('dform').addEventListener('change', ev => { if (ev.target.id !== 'd-photo') saveDraft(); });
$('d-close').onclick = () => {
  if (photos.some(p => typeof p !== 'string') && !confirm('새로 고른 사진은 임시로 남지 않아요. 닫을까요?')) return;
  saveDraft(); $('ddlg').close();
};
$('dform').onsubmit = ev => {
  ev.preventDefault(); if (shrinking || $('ddlg').dataset.busy) return;
  const v = diaryValues(), area = v.area.trim(), say = (id, text) => { $('d-err').textContent = text; $('d-err').hidden = false; $(id).focus(); };
  if (!v.date) return say('d-date', '날짜를 골라 주세요.');
  if (!v.title.trim()) return say('d-title', '제목을 적어 주세요.');
  const {hidden, ...old} = dEdit || {};
  const [first, ...more] = placesOf({...v, area, more: v.more.map(p => ({...p, area: p.area.trim()}))});
  const item = {...old, id: dId, cat: v.cat, date: v.date, title: v.title.trim(), memo: v.memo.trim(), who: v.who.trim(),
    area: first?.area || '', type: first?.type || '', stars: first?.stars || 0, again: !!first?.again, more, book: v.book};
  const base = dEdit?.updated || 0, key = dKey;
  dHold = false;
  if (photos.every(p => typeof p === 'string') && !lockedCat(item.cat)) {
    const send = {...item, photos: photos.slice()}, prev = records.find(x => x.id === send.id);
    records = put(records, {...send, updated: base}); $('ddlg').close();
    dv.month = send.date.slice(0,7); dv.day = send.date; render(); toast('저장하고 있어요…');
    return behind(send.id, base, b => write('saveRecord', send, b, token), (saved, more) => { records = settle(records, saved, more); keepDraft(key, null); render(); toast('저장했어요.'); },
      msg => { records = prev ? put(records, prev) : records.filter(x => x.id !== send.id); render(); openDiary(prev || null); showErr('d-err', msg); });
  }
  during($('ddlg'), $('d-save'), $('d-err'), async () => {
    await uploadPhotos(photos, $('d-save'), saveDraft);
    const saved = await write('saveRecord', {...item, photos}, base, token);
    records = put(records, saved); keepDraft(key, null); $('ddlg').close();
    dv.month = saved.date.slice(0,7); dv.day = saved.date; render(); toast('저장했어요.');
  });
};
for (let m = 1; m <= 12; m++) $('a-month').append(new Option(`${m}월`, m));
for (let d = 1; d <= 31; d++) $('a-day').append(new Option(`${d}일`, d));
function openAnni(a){
  const id = a ? a.id : uid();
  $('ahead').textContent = a ? '기념일 고치기' : '새 기념일';
  $('a-name').value = a?.name || ''; $('a-month').value = a?.month || today.getMonth()+1; $('a-day').value = a?.day || today.getDate(); $('a-year').value = a?.year || ''; $('a-lunar').checked = !!a?.lunar;
  $('a-err').hidden = true; $('a-del').hidden = !a;
  armDelete($('a-del'), () => { annis = annis.filter(x => x.id !== a.id); $('adlg').close(); render(); toast('삭제하고 있어요…');
    behind(a.id, a.updated, b => write('deleteAnni', a.id, b), () => { annis = annis.filter(x => x.id !== a.id); render(); toast('삭제했어요.'); }); });
  $('aform').onsubmit = ev => {
    ev.preventDefault();
    const item = {id, name: $('a-name').value.trim(), month: Number($('a-month').value), day: Number($('a-day').value), year: Number($('a-year').value) || 0, lunar: $('a-lunar').checked};
    if (!item.name) return $('a-name').focus();
    const most = item.lunar ? 30 : [31,29,31,30,31,30,31,31,30,31,30,31][item.month-1];
    if (item.day > most) { $('a-err').textContent = `${item.month}월은 ${most}일까지 고를 수 있어요.`; $('a-err').hidden = false; return; }
    const base = a?.updated || 0;
    const prev = annis.find(x => x.id === item.id);
    annis = put(annis, {...item, updated: base}); $('adlg').close(); render(); toast('저장하고 있어요…');
    behind(item.id, base, b => write('saveAnni', item, b), (saved, more) => { annis = settle(annis, saved, more); render(); toast('저장했어요.'); },
      msg => { annis = prev ? put(annis, prev) : annis.filter(x => x.id !== item.id); render(); openAnni({...item, updated: base}); if (!base) { $('ahead').textContent = '새 기념일'; $('a-del').hidden = true; } showErr('a-err', msg); });
  };
  $('adlg').showModal();
}

// ---- 설정 탭: 분류
let listBusy = false;
async function changeList(change){
  const data = await write('changeList', change, token);
  apply(data); if (saving) setTimeout(load, 800);
  render();
}
async function quickChange(change){
  if (listBusy) return;
  listBusy = true; render();
  try { await changeList(change); } catch (e) { toast(e.message); }
  listBusy = false; render();
}
function listRows(kind, entries){
  return entries.map(([name, sub], n) => {
    const row = el('div','item'), main = btn('name', undefined, () => openList(kind, name));
    add(main, el('span','', name), el('small','', sub));
    const up = btn('move', '↑', () => quickChange({kind, op:'move', name, dir:-1})), down = btn('move', '↓', () => quickChange({kind, op:'move', name, dir:1}));
    up.setAttribute('aria-label', `${name} 위로`); down.setAttribute('aria-label', `${name} 아래로`);
    main.disabled = listBusy; up.disabled = listBusy || n === 0; down.disabled = listBusy || n === entries.length - 1;
    add(row, main, up, down); return row;
  });
}
const usesType = (r, name) => r.type === name || (r.more || []).some(p => p.type === name);
function drawCats(){
  const used = (key, name) => records.filter(r => key === 'type' ? usesType(r, name) : r[key] === name).length;
  const label = el('label','', '틱틱 지난 일정을 남길 분류'), select = el('select');
  select.id = 'c-plan'; options(select, recordCats(), planCat); select.disabled = listBusy;
  select.onchange = () => quickChange({kind:'cat', op:'plan', name: select.value}); label.append(select);
  $('cat-box').replaceChildren(
    panel('기록 분류', [btn('', '+ 분류', () => openList('cat'))], el('p','note','이름을 누르면 고치거나 지울 수 있어요.'),
      ...listRows('cat', cats.filter(c => c.group !== 'diary').map(c => [c.name, `${GROUPS[c.group] || c.group} · ${used('cat', c.name)}건`])), label),
    panel('일기 분류', [btn('', '+ 일기 분류', () => openList('cat', undefined, true))],
      ...listRows('cat', cats.filter(c => c.group === 'diary').map(c => [c.name, `일기 ${used('cat', c.name)}건`]))),
    panel('장소 종류 (일기)', [btn('', '+ 종류', () => openList('type'))],
      ...(types.length ? listRows('type', types.map(t => [t, `${used('type', t)}건`])) : [el('div','empty','장소 종류가 없어요.')])));
}
function openList(kind, name, asDiary){
  const isCat = kind === 'cat', old = name !== undefined, diary = isCat && (old ? groupOf(name) === 'diary' : !!asDiary);
  const what = !isCat ? '장소 종류' : diary ? '일기 분류' : '분류';
  const count = old ? records.filter(r => isCat ? r.cat === name : usesType(r, name)).length : 0;
  const side = diary ? diaryCats() : recordCats();
  $('chead').textContent = old ? `${what} 고치기` : `새 ${what}`;
  $('c-name').value = old ? name : '';
  $('c-group-box').hidden = !isCat || diary;
  $('c-group').replaceChildren(...Object.entries(GROUPS).filter(([key]) => (key === 'diary') === diary).map(([key, text]) => new Option(text, key)));
  $('c-group').value = diary ? 'diary' : old ? groupOf(name) : 'memo';
  const one = diary ? '일기' : '기록';
  const note = !count ? '' : isCat ? `이 분류의 ${one} ${count}건. 이름을 바꾸면 ${one}도 함께 바뀌어요.` : `이 종류의 일기 ${count}건. 이름을 바꾸면 일기도 함께 바뀌고, 삭제하면 일기에는 지금 이름이 남아요.`;
  $('c-note').textContent = note; $('c-note').hidden = !note;
  $('c-move-box').hidden = !(isCat && count);
  $('c-move').replaceChildren(new Option('옮길 분류 고르기', ''), ...side.filter(n => n !== name).map(n => new Option(n, n)));
  $('c-err').hidden = true; $('c-del').hidden = !old || (isCat && side.length === 1);
  armDelete($('c-del'), () => during($('cdlg'), $('c-del'), $('c-err'), async () => {
    const moveTo = $('c-move').value;
    if (isCat && count && !moveTo) throw new Error('기록을 옮길 분류를 골라 주세요.');
    await changeList({kind, op:'delete', name, moveTo}); $('cdlg').close(); toast('삭제했어요.');
  }));
  $('cform').onsubmit = ev => {
    ev.preventDefault();
    const to = $('c-name').value.trim(), picked = $('c-group').value;
    if (!to) return $('c-name').focus();
    during($('cdlg'), $('c-save'), $('c-err'), async () => {
      await changeList({kind, op: old ? 'edit' : 'add', name, to, group: picked}); $('cdlg').close(); toast('저장했어요.');
    });
  };
  $('cdlg').showModal();
}

// ---- 설정 탭: 틱틱과 저장 위치
let listChoices = null;
function sayError(e){ $('s-err').textContent = e.message; $('s-err').hidden = false; }
function drawSettings(){
  const on = planInfo.connected, select = $('s-list');
  $('s-status').textContent = planInfo.loading && !on ? '확인하는 중이에요…' : on ? `연결됨 · ${planInfo.listName || '목록을 골라 주세요'}` : '연결되어 있지 않아요.';
  $('s-token-box').hidden = $('s-help').hidden = $('s-on').hidden = on;
  $('s-list-box').hidden = $('s-off').hidden = !on;
  const sign = JSON.stringify(listChoices?.lists || null);
  if (select.dataset.sign !== sign) {
    select.dataset.sign = sign;
    select.replaceChildren(...(listChoices ? [new Option('목록 고르기', ''), ...listChoices.lists.map(p => new Option(p.name, p.id))] : [new Option('불러오는 중…', '')]));
  }
  if (listChoices) select.value = listChoices.listId;
  for (const [id, url] of [['s-sheet', links.sheet], ['s-folder', links.folder]]) { $(id).hidden = !url; if (url) $(id).href = url; }
}
async function loadLists(){
  if (!planInfo.connected) return;
  try { listChoices = await call('getLists'); } catch (e) { sayError(e); }
  drawSettings();
}
function enterSettings(){
  if ($('sform').dataset.busy) return;
  $('s-err').hidden = true; $('s-token').value = ''; listChoices = null;
  armDelete($('s-off'), () => during($('sform'), $('s-off'), $('s-err'), async () => {
    await call('disconnectTickTick'); planTurn++; plans = []; listChoices = null; planInfo = {connected:false, listName:'', error:'', loading:false}; render();
  }), '연결 끊기');
  loadLists();
}
const openSettings = () => go('set');
$('sform').onsubmit = ev => {
  ev.preventDefault(); if (planInfo.connected) return;
  const token = $('s-token').value.trim(); if (!token) return $('s-token').focus();
  during($('sform'), $('s-on'), $('s-err'), async () => {
    const got = await call('connectTickTick', token);
    $('s-token').value = ''; listChoices = got;
    planInfo = {connected:true, listName: got.lists.find(p => p.id === got.listId)?.name || '', error:'', loading:false};
    drawSettings(); await loadPlans();
  }).then(drawSettings);
};
$('s-list').onchange = () => {
  const id = $('s-list').value; if (!id) return;
  during($('sform'), $('s-on'), $('s-err'), async () => { await call('chooseList', id); listChoices.listId = id; plans = []; await loadPlans(); }).then(drawSettings);
};
$('s-reload').onclick = () => { load(); toast('새로 불러와요.'); };

for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('cancel', e => { if (d.dataset.busy) e.preventDefault(); });
  // 뒤로 가기 등으로 억지로 닫혀도 저장은 계속되므로 다시 열어 둠
  d.addEventListener('close', () => { if (d.dataset.busy && !d.open) setTimeout(() => { if (d.dataset.busy && !d.open) d.showModal(); }); });
}
// ---- 우클릭 메뉴(모든 화면)와 Alt+숫자 탭 이동
const cmenu = el('div','cmenu'); cmenu.hidden = true; cmenu.setAttribute('role','menu'); document.body.append(cmenu);
const cmenuClose = () => { cmenu.hidden = true; };
function showMenu(tg, cx, cy){
  const items = [], it = (label, fn, hint) => items.push({label, fn, hint}), sep = () => { if (items.length && items[items.length - 1] !== 'sep') items.push('sep'); };
  const row = tg.closest('button.arch, button.tcard, button.row, button.day');
  if (row) {
    it('열기 · 고치기', () => row.click());
    const t = row.dataset.tid && trips.find(x => x.id === row.dataset.tid);
    if (t) it('공유용 파일 만들기', () => shareTrip(t));
    sep();
  }
  const now = tab === 'trip' && tr.id && trips.find(x => x.id === tr.id);
  if (now) { it('이 나들이 고치기', () => openTrip(now)); it('이 나들이 공유용 파일 만들기', () => shareTrip(now)); it('← 나들이 목록', tripBack); sep(); }
  it('새 기록', () => openRecord(null, null, null)); it('새 일기', () => openDiary(null, diaryDate())); it('새 기념일', () => openAnni()); it('새 가족', () => openPerson());
  it('새 나들이 계획', () => openTrip(null)); it('새 경조사 기록', () => openKj(null)); sep();
  NAV.forEach(([key,, name], i) => it(`${name}(으)로 이동`, () => go(key), `Alt+${i + 1}`));
  cmenu.replaceChildren(...items.map(x => x === 'sep' ? el('hr') : add(btn('', undefined, () => { cmenuClose(); x.fn(); }), el('span','', x.label), x.hint ? el('kbd','', x.hint) : null)));
  cmenu.hidden = false;
  const w = cmenu.offsetWidth, h = cmenu.offsetHeight;
  cmenu.style.left = `${Math.max(4, Math.min(cx, innerWidth - w - 8))}px`; cmenu.style.top = `${Math.max(4, Math.min(cy, innerHeight - h - 8))}px`;
}
document.addEventListener('contextmenu', ev => {
  const tg = ev.target;
  if (!ready || document.querySelector('dialog[open]') || !(tg instanceof Element) || tg.closest('input,textarea,select,a,.cmenu')) return;
  ev.preventDefault(); showMenu(tg, ev.clientX, ev.clientY);
});
// 폰: 길게 누르면 같은 메뉴
let lp = null, lpShown = 0;
document.addEventListener('touchstart', ev => {
  clearTimeout(lp); const t = ev.touches[0], tg = ev.target;
  if (ev.touches.length !== 1 || !ready || document.querySelector('dialog[open]') || !(tg instanceof Element) || tg.closest('input,textarea,select,a,.cmenu,nav,#add')) return;
  lp = setTimeout(() => { lpShown = Date.now(); showMenu(tg, t.clientX, t.clientY); }, 600);
}, {passive: true});
for (const n of ['touchmove', 'touchend', 'touchcancel']) document.addEventListener(n, () => clearTimeout(lp), {passive: true});
document.addEventListener('click', ev => { if (Date.now() - lpShown < 700 && !ev.target.closest('.cmenu')) { ev.preventDefault(); ev.stopPropagation(); } }, true);
document.addEventListener('mousedown', ev => { if (Date.now() - lpShown < 700) return; if (!ev.target.closest || !ev.target.closest('.cmenu')) cmenuClose(); }, true);
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') cmenuClose();
  const m = /^Digit([1-9])$/.exec(ev.code);
  if (ev.altKey && !ev.ctrlKey && !ev.metaKey && m && NAV[m[1] - 1] && ready && !document.querySelector('dialog[open]')) { ev.preventDefault(); cmenuClose(); go(NAV[m[1] - 1][0]); }
});
addEventListener('scroll', cmenuClose, true); addEventListener('blur', cmenuClose); addEventListener('resize', cmenuClose);
$('add').onclick = () => tab === 'diary' && !words ? openDiary(null, diaryDate()) : tab === 'gyeong' && !words ? openKj(null) : tab === 'trip' && !words ? openTrip(null) : openRecord(null, null, tab === 'anni' && !words ? picked : null);
$('q').oninput = () => { words = $('q').value.trim(); render(); };
// 다른 기기에서 바꾼 내용을 가져오기: 화면으로 돌아왔을 때 1분이 지났으면 새로 불러옴
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  const was = TODAY; setToday(); tick();
  if (was !== TODAY) { if (picked === was) picked = TODAY; render(); }
  if (Date.now() - loadedAt > 60000 && !saving && !document.querySelector('dialog[open]') && quick.may()) load();
});

// ---- 우주 배경과 시계 (업무 대시보드와 같은 시각별 색)
const sky = [[0,'#05080f','#7fc4ff','#ffc24d','#ffc24d'],[5.5,'#05080f','#ff9d6b','#6fb8ff','#6fb8ff'],[8,'#05080f','#ffd65c','#58c8ff','#58c8ff'],
  [12,'#05080f','#63e2ff','#ffc24d','#ffc24d'],[15.5,'#05080f','#ffc24d','#58c8ff','#58c8ff'],[18,'#05080f','#ff7d47','#ffd06a','#ffd06a'],[20.5,'#05080f','#ffa63d','#58c8ff','#58c8ff']];
function tick(){
  const d = new Date();
  $('time').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  $('date').textContent = `${d.getFullYear()}.${pad(d.getMonth()+1)}.${pad(d.getDate())} (${WEEK[d.getDay()]})`;
  const h = d.getHours() + d.getMinutes()/60, c = [...sky].reverse().find(x => h >= x[0]);
  ['--bg','--a','--b','--planet'].forEach((name, n) => document.documentElement.style.setProperty(name, c[n+1]));
}
const canvas = $('stars'), ctx = canvas.getContext('2d');
let points = [];
function makeStars(){
  const r = devicePixelRatio || 1, w = innerWidth, h = innerHeight; canvas.width = w*r; canvas.height = h*r; ctx.setTransform(r,0,0,r,0,0);
  let seed = 7; const rnd = () => (seed = (seed*16807) % 2147483647) / 2147483647;
  points = Array.from({length: Math.round(w*h/2800)}, () => { const big = rnd() > .975; return {x:rnd()*w, y:rnd()*h, r: big ? 1.1+rnd()*.7 : .25+rnd()*.7, a:.25+rnd()*.6, p:rnd()*6.28, big, c:['255,255,255','188,208,255','255,236,214'][Math.floor(rnd()*3)]}; });
}
function draw(t){
  ctx.clearRect(0,0,innerWidth,innerHeight);
  for (const s of points) { const a = s.a * (.75 + .25*Math.sin(t/1400 + s.p));
    if (s.big) { const g = ctx.createRadialGradient(s.x,s.y,0,s.x,s.y,s.r*6); g.addColorStop(0,`rgba(${s.c},${a*.5})`); g.addColorStop(1,`rgba(${s.c},0)`); ctx.fillStyle = g; ctx.fillRect(s.x-s.r*6,s.y-s.r*6,s.r*12,s.r*12); }
    ctx.fillStyle = `rgba(${s.c},${a})`; ctx.beginPath(); ctx.arc(s.x,s.y,s.r,0,6.2832); ctx.fill(); }
}
const still = matchMedia('(prefers-reduced-motion: reduce)');
makeStars(); draw(0); tick(); render(); quick.start();
setInterval(() => { if (!still.matches && !document.hidden) draw(performance.now()); }, 140);
setInterval(tick, 15000);
// 한 번 풀면 이 화면(로그인)을 닫거나 새로 고치기 전까지 유지. '다시 잠그기'로만 잠김
addEventListener('resize', () => { makeStars(); draw(performance.now()); });
