// 구글 로그인과 자료 주고받기. 자료는 이 화면에 없고, 본인 계정으로 로그인해야
// Apps Script API 를 거쳐 불러옵니다. (API 실행 배포의 접근 권한은 "나만")
const cloud = (() => {
  const KEY = 'journal-login';
  const conf = window.APP_CONFIG || {};
  const ready = () => !!(conf.clientId && conf.deploymentId && (conf.scopes || []).length);
  const NEED = '로그인이 필요해요. [다시 시도]를 눌러 주세요.';
  // 화면 뒤에서 하는 일: 화면에 내용이 있는데 로그인이 끝났으면 로그인 창을 띄우지 않고 넘어감
  const QUIET = ['loadPlans', 'getLists', 'getPhotos', 'relock'];
  const PICK = 'journal-pick';   // 다음 로그인에서는 계정을 고르게 함
  let saved = read(), client = null, waiting = null, partial = false;
  const pickNext = on => { try { on ? localStorage.setItem(PICK, '1') : localStorage.removeItem(PICK); } catch {} };
  const shown = () => quick.shown();   // 화면에 보여 주는 내용이 있음 (아래의 ready 는 설정 확인용)
  // 보통은 계정 고르기를 건너뜀. 권한을 빠뜨렸거나, 다른 계정이었거나, 로그아웃한 뒤에는 다시 물음
  function ask(){
    if (partial) return 'consent';
    try { return localStorage.getItem(PICK) ? 'select_account' : ''; } catch { return ''; }
  }

  // 로그인 표(access token)는 한 시간쯤 지나면 만료됩니다. 그때까지만 이 기기에 둡니다.
  function read(){
    try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); return s && s.until > Date.now() ? s : null; }
    catch { return null; }
  }
  function keep(value){
    saved = value;
    try { value ? localStorage.setItem(KEY, JSON.stringify(value)) : localStorage.removeItem(KEY); } catch {}
    const out = document.getElementById('logout');
    if (out) out.hidden = !value && !shown();
  }
  const valid = () => !!saved && saved.until > Date.now();

  const box = () => document.getElementById('login');
  const say = text => { document.getElementById('login-note').textContent = text || ''; };
  function finish(error){
    const now = waiting; waiting = null;
    if (box().open) box().close();
    if (now) error ? now.bad(error) : now.ok();
  }

  function answer(reply){
    if (!waiting) return;
    if (reply.error) { say('로그인하지 못했어요. 다시 눌러 주세요.'); return; }
    if (!google.accounts.oauth2.hasGrantedAllScopes(reply, ...conf.scopes)) {
      partial = true; say('요청한 권한을 모두 선택해야 자료를 불러올 수 있어요. 다시 눌러 주세요.'); return;
    }
    partial = false;
    keep({token: reply.access_token, until: Date.now() + (Number(reply.expires_in || 3600) - 60) * 1000});
    finish();
    setTimeout(() => quick.signedIn());
  }
  function start(){
    if (!ready()) { say('아직 연결 설정 전이에요.'); return; }
    if (!window.google || !google.accounts || !google.accounts.oauth2) { say('구글 로그인 준비 중이에요. 잠시 뒤 다시 눌러 주세요.'); return; }
    if (!client) client = google.accounts.oauth2.initTokenClient({
      client_id: conf.clientId, scope: conf.scopes.join(' '), callback: answer,
      error_callback: error => say(error && error.type === 'popup_failed_to_open'
        ? '로그인 창이 막혔어요. 팝업을 허용하고 다시 눌러 주세요.' : '로그인 창이 닫혔어요. 다시 눌러 주세요.')});
    say('');
    client.requestAccessToken({prompt: ask()});
  }
  // 여러 곳에서 한꺼번에 불러도 로그인 창은 하나
  function login(){
    if (waiting) return waiting.promise;
    let ok, bad;
    const promise = new Promise((a, b) => { ok = a; bad = b; });
    waiting = {promise, ok, bad};
    say(ready() ? '' : '아직 연결 설정 전이에요.');
    box().showModal();
    return promise;
  }

  // [로그인하고 새로 불러오기]: 누른 김에 구글 로그인 창까지 바로 엶
  function signIn(){
    if (valid()) return Promise.resolve();
    const promise = login();
    start();
    return promise;
  }

  async function call(name, args, again){
    if (!valid()) {
      if (QUIET.includes(name) && shown()) throw new Error(NEED);
      await login();
    }
    let response;
    try {
      response = await fetch(`https://script.googleapis.com/v1/scripts/${encodeURIComponent(conf.deploymentId)}:run`, {
        method: 'POST', cache: 'no-store',
        headers: {Authorization: `Bearer ${saved.token}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({function: name, parameters: args})});
    } catch { throw new Error('인터넷에 연결하지 못했어요.'); }
    if (response.status === 401 && !again) {   // 로그인 표가 만료됨: 서버에서 실행되기 전이라 다시 보내도 됨
      keep(null);
      return call(name, args, true);
    }
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        keep(null); pickNext(true); quick.clear();
        throw new Error('이 계정으로는 열 수 없어요. 대시보드를 만든 구글 계정으로 로그인해 주세요.');
      }
      throw new Error(`구글에서 처리하지 못했어요. (${response.status})`);
    }
    if (!body) throw new Error('구글의 답을 읽지 못했어요.');
    if (body.error) {
      const detail = (body.error.details || [])[0] || {};
      throw new Error(detail.errorMessage || body.error.message || '처리하지 못했어요.');
    }
    pickNext(false);
    const result = body.response && body.response.result;
    return result === undefined ? null : result;
  }

  addEventListener('DOMContentLoaded', () => {
    document.getElementById('login-go').onclick = start;
    document.getElementById('login-close').onclick = () => finish(new Error(NEED));
    box().addEventListener('cancel', event => { event.preventDefault(); finish(new Error(NEED)); });
    const out = document.getElementById('logout');
    out.hidden = !valid() && !shown();
    // 로그아웃하면 이 기기에 둔 내용도 지움
    out.onclick = async () => { await quick.clear(true); keep(null); pickNext(true); location.reload(); };
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  return {call: (name, args) => call(name, args), signedIn: valid, signIn};
})();
