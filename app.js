/* 로그인 화면과 현황판 실행기. 이 파일에는 회사 자료가 없다. 화면 파일과 숫자는 로그인한 뒤 저장소에서 받는다. */
(() => {
  'use strict';
  const URL_ = 'https://lbrrsxvdnddeksvfsbpa.supabase.co', KEY = 'sb_publishable_5uS6RYmogTOJcdNlxyNi5g_F-e-moGR';
  const sb = window.supabase.createClient(URL_, KEY);
  const $ = (i) => document.getElementById(i);
  let started = false, newest = '';

  const show = (what, text, canSwitch) => {
    $('login').hidden = what !== 'login'; $('wait').hidden = what !== 'wait'; $('gate').hidden = what === 'none';
    if (what === 'wait') { $('msg').textContent = text; $('out2').hidden = !canSwitch; }
    if (what === 'login') $('em').focus();
  };

  /* ── 현황판이 쓰는 기능 (dash · claude) ── */
  const RAW = {}, META = {}, CALC = {}, VAL = {}, DRAW = {}, dirty = new Set();
  const seen = (el) => el.getClientRects().length > 0;
  const paint = (n, el) => { try { DRAW[n](el); } catch (e) { console.error('draw ' + n, e); } };
  /* 보이는 칸을 먼저 다 고른 뒤 그린다(그릴 때마다 화면 크기를 다시 재면 느려진다) */
  const flush = () => { const on = [...dirty].filter((x) => !x.el.isConnected || seen(x.el)); on.forEach((x) => dirty.delete(x)); on.forEach((x) => { if (x.el.isConnected) paint(x.n, x.el); }); };
  const mark = (n) => {
    for (const x of [...dirty]) if (x.n === n) dirty.delete(x);
    [...document.querySelectorAll('[data-draw="' + n + '"]')].map((el) => [el, seen(el)]).forEach(([el, on]) => { if (!on) dirty.add({n, el}); if (on || !el.childNodes.length) paint(n, el); });
  };
  /* d3.csvParse는 new Function을 써서 이 페이지의 보안 설정(CSP)에 막힌다. 같은 결과를 직접 만든다. */
  const table = (text) => { const [head = [], ...rows] = d3.csvParseRows(text); const out = rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || '']))); out.columns = head; return out; };
  let ready = false;
  const dash = {
    calc(n, o) { CALC[n] = o; delete VAL[n]; },
    data(n) {
      if (n in VAL) return VAL[n];
      if (n in RAW) return (VAL[n] = {status: 'ok', data: table(RAW[n])});
      const c = CALC[n]; if (!c) return {status: 'error', error: new Error('없는 자료: ' + n)};
      const xs = c.inputs.map((k) => dash.data(k));
      let v; if (xs.some((x) => x.status !== 'ok')) v = {status: 'error'};
      else try { v = {status: 'ok', data: c.fn(...xs.map((x) => x.data))}; } catch (e) { console.error('calc ' + n, e); v = {status: 'error', error: e}; }
      return (VAL[n] = v);
    },
    draw(n, f) { if (typeof f === 'function') { DRAW[n] = f; if (ready) mark(n); } else if (ready && DRAW[n]) mark(n); },
    setLink(v) { try { history.replaceState(null, '', '#' + encodeURIComponent(v)); } catch (e) { /* 주소만 못 바꿈 */ } }
  };
  const store = (uid) => {
    const mine = 'data/users/' + uid + '/';
    const own = (p) => { if (!p.startsWith(mine)) throw new Error('쓸 수 없는 자리: ' + p); return p.slice(mine.length); };
    const need = ({data, error}) => { if (error) throw error; return data; };
    const snap = (d) => ({exists: d != null, data: () => d == null ? undefined : d, metadata: {fromCache: false}});
    const doc = (p) => ({
      get: async () => p.startsWith('datasets/') ? snap(META[p.slice(9)]) : snap((need(await sb.from('user_docs').select('data').eq('path', own(p)).maybeSingle()) || {}).data),
      set: async (v) => { need(await sb.from('user_docs').upsert({user_id: uid, path: own(p), data: v, updated_at: new Date().toISOString()})); },
      delete: async () => { need(await sb.from('user_docs').delete().eq('user_id', uid).eq('path', own(p))); }
    });
    return {doc, collection: (c) => ({
      doc: (k) => doc(c + '/' + k),
      get: async () => { const a = own(c + '/'); const r = need(await sb.from('user_docs').select('path,data').gte('path', a).lt('path', a + '\uffff')); return {docs: r.filter((x) => x.path.startsWith(a)).map((x) => ({id: x.path.slice(a.length), data: () => x.data})), metadata: {fromCache: false}}; }
    })};
  };

  const start = async (user) => {
    if (started) return; started = true;
    show('wait', '현황판을 불러오는 중이에요…');
    const files = await sb.from('app_files').select('path,body');
    if (files.error) throw files.error;
    const F = Object.fromEntries(files.data.map((r) => [r.path, r.body]));
    if (!F['index.html']) { show('wait', '이 계정(' + user.email + ')은 아직 현황판을 볼 수 없어요. 관리자에게 등록을 부탁해 주세요.', true); return; }
    const list = await sb.from('datasets').select('id'); if (list.error) throw list.error;
    await Promise.all(list.data.map(async ({id}) => {
      const r = await sb.from('datasets').select('csv,meta,updated_at').eq('id', id).single(); if (r.error) throw r.error;
      RAW[id] = r.data.csv.replace(/^\ufeff/, ''); META[id] = r.data.meta; if (r.data.updated_at > newest) newest = r.data.updated_at;
    }));
    const db = store(user.id);
    window.dash = dash;
    window.claude = {use: async (n) => n === 'db' ? db : n === 'user' ? {id: async () => user.id} : null};
    show('none'); $('bar').hidden = false; $('who').textContent = user.email;
    /* 화면을 넣고 스크립트는 적힌 순서대로 실행 */
    const t = document.createElement('template'); t.innerHTML = F['index.html'];
    const js = [...t.content.querySelectorAll('script')]; js.forEach((s) => s.remove());
    t.content.querySelectorAll('link[rel="stylesheet"]').forEach((l) => { const s = document.createElement('style'); s.textContent = F[l.getAttribute('href')] || ''; l.replaceWith(s); });
    $('dash-root').append(t.content);
    const miss = [];
    for (const s of js) {
      const src = s.getAttribute('src'); if (src && F[src] == null) { miss.push(src); continue; }
      const x = document.createElement('script'); x.textContent = (src ? F[src] : s.textContent) + '\n//# sourceURL=' + (src || 'inline.js'); document.body.append(x);
    }
    if (miss.length) console.error('빠진 파일', miss);
    ready = true; Object.keys(DRAW).forEach(mark);
    let q = 0; const soon = () => { if (!q) q = setTimeout(() => { q = 0; flush(); }, 0); };
    new MutationObserver(soon).observe($('dash-root'), {subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-current', 'open']});
    document.title = '현황판';
    const look = async () => { if (document.hidden) return; const r = await sb.from('datasets').select('updated_at').order('updated_at', {ascending: false}).limit(1); if (r.data && r.data[0] && r.data[0].updated_at > newest) $('fresh').hidden = false; };
    setInterval(look, 5 * 60e3); document.addEventListener('visibilitychange', look);
  };
  const fail = (e) => { console.error(e); started = false; show('wait', '현황판을 불러오지 못했어요. 인터넷 연결을 확인하고 페이지를 새로 열어 주세요.', true); };

  $('login').addEventListener('submit', async (ev) => {
    ev.preventDefault(); $('go').disabled = true; $('err').hidden = true;
    const {data, error} = await sb.auth.signInWithPassword({email: $('em').value.trim(), password: $('pw').value});
    $('go').disabled = false; $('pw').value = '';
    if (error) { $('err').textContent = error.status === 400 ? '이메일이나 비밀번호가 맞지 않아요.' : error.status === 429 ? '너무 여러 번 시도했어요. 잠시 뒤 다시 해 주세요.' : '로그인하지 못했어요. 잠시 뒤 다시 해 주세요.'; $('err').hidden = false; $('pw').focus(); return; }
    start(data.user).catch(fail);
  });
  /* 같은 컴퓨터를 쓰는 다음 사람에게 남지 않게 이 브라우저의 내용도 지움 */
  const out = async () => { try { await sb.auth.signOut({scope: 'local'}); } catch (e) { /* 아래에서 지움 */ } try { localStorage.clear(); } catch (e) { /* 막힘 */ } location.replace(location.pathname); };
  $('out').addEventListener('click', out); $('out2').addEventListener('click', out); $('fresh').addEventListener('click', () => location.reload());
  sb.auth.getSession().then(({data}) => data.session ? start(data.session.user).catch(fail) : show('login'), () => show('login'));
})();
