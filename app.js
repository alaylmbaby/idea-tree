/* 라플 아이디어 트리 · Supabase 버전 */
(() => {
const CFG = window.IDEA_TREE_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ORNC = ['#C0393B','#D9A85B','#2F7A60','#F3E9D8','#B8743C','#8E2A2E','#EBCB8B','#4C8C7A'];
const CARDC = ['#C0393B','#2F6B57','#D9A85B','#8E2A2E','#B8743C'];
const NG = 16;
const MASK = window.TREE_MASK || '';
const MW = 36, MH = 48, IMG_H = 955, STAGE_H = 1070; /* tree image 720x955 inside a 720x1070 stage */
const DEF_DL = '2026-12-18T18:00:00+09:00';
const BUCKET = 'attachments';
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const KST = d => new Date(d.getTime() + 9 * 3600e3);
const pad = n => String(n).padStart(2, '0');

const S = { sb: null, user: null, me: null, admin: false, cfg: { deadline: DEF_DL, published: false },
  orns: [], cards: [], myIdeas: [], refs: [], gallery: [], qna: [], stats: null, placing: null, refOpen: {}, adminRows: [], ready: false };

/* ---------- small ui helpers ---------- */
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', 2800); }
const mod = $('#mod'), sheet = $('#sheet');
function openM(html) { sheet.innerHTML = html; mod.classList.add('on'); const f = sheet.querySelector('input:not([type=file]),textarea') || sheet.querySelector('button'); f && f.focus(); }
function closeM() { mod.classList.remove('on'); sheet.innerHTML = ''; }
mod.addEventListener('click', e => { if (e.target === mod) closeM(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (mod.classList.contains('on')) closeM(); else if (S.placing) stopPlace(); } });
sheet.addEventListener('click', e => { const b = e.target.closest('[data-close]'); if (b) closeM(); });
function dlDate() { const d = new Date(S.cfg.deadline || DEF_DL); return isNaN(d) ? new Date(DEF_DL) : d; }
function closed() { return Date.now() > dlDate().getTime(); }
function fmtDl() { const k = KST(dlDate()); return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 ${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`; }
function fmtDay(x) { if (!x) return ''; const k = KST(new Date(x)); return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일`; }
function fmtTime(x) { if (!x) return ''; const k = KST(new Date(x)); return `${k.getUTCMonth() + 1}/${k.getUTCDate()} ${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`; }
function errMsg(e) { const m = (e && (e.message || e.error_description)) || ''; if (/row-level security|violates/i.test(m)) return '권한이 없거나 접수가 마감됐어요'; if (/network|fetch/i.test(m)) return '인터넷 연결을 확인해 주세요'; return '처리하지 못했어요. 잠시 뒤 다시 해 주세요'; }

/* ---------- links & files ---------- */
function safeUrl(u) { u = String(u || '').trim(); return /^https:\/\/[^\s]+$/i.test(u) ? u : ''; }
function kind(u) { const s = u.toLowerCase(); if (/youtu\.?be|vimeo/.test(s)) return '영상'; if (/\.pdf(\?|#|$)/.test(s)) return 'PDF'; if (/\.(pptx?|key)(\?|#|$)|presentation|\/slides/.test(s)) return 'PPT'; if (/\.(png|jpe?g|gif|webp)(\?|#|$)|figma/.test(s)) return '이미지'; if (/docs\.google|notion|\.docx?(\?|#|$)|\.hwpx?(\?|#|$)/.test(s)) return '문서'; if (/drive\.google|dropbox|onedrive|sharepoint/.test(s)) return '파일'; return '링크'; }
function attHtml(links) { const L = (links || []).map(l => ({ u: safeUrl(l.url) })).filter(l => l.u); if (!L.length) return ''; return '<div class="att">' + L.map(l => `<a href="${esc(l.u)}" target="_blank" rel="noopener"><b>${kind(l.u)}</b>${esc(l.u.replace(/^https:\/\/(www\.)?/, '').slice(0, 36))}</a>`).join('') + '</div>'; }
const OKT = { pdf:'application/pdf', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', mp4:'video/mp4', webm:'video/webm', txt:'text/plain', pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation', ppt:'application/vnd.ms-powerpoint', key:'application/x-iwork-keynote-sffkey', docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', hwp:'application/x-hwp', zip:'application/zip' };
function ftype(f) { const e = (f.name.split('.').pop() || '').toLowerCase(); return OKT[e] || ''; }
function fkind(tp) { tp = tp || ''; return tp.startsWith('image') ? '이미지' : tp.includes('pdf') ? 'PDF' : tp.startsWith('video') ? '영상' : /presentation|powerpoint|keynote/.test(tp) ? 'PPT' : '파일'; }
const okPath = p => /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,140}$/.test(p || '');
function fileHtml(files, edit) {
  const F = (files || []).filter(f => okPath(f.path)); if (!F.length) return '';
  const th = F.filter(f => (f.type || '').startsWith('image'));
  return (th.length && !edit ? '<div class="thumbs">' + th.map(f => `<a href="#" data-fp="${esc(f.path)}"><img data-sp="${esc(f.path)}" alt="${esc(f.name)}"></a>`).join('') + '</div>' : '')
    + '<div class="files">' + F.map((f, i) => `<span class="fchip"><a href="#" data-fp="${esc(f.path)}"><b>${fkind(f.type)}</b>${esc(f.name || '첨부 파일')}</a>${edit ? `<button type="button" data-fx="${i}">빼기</button>` : ''}</span>`).join('') + '</div>';
}
const urlCache = {};
async function signed(paths) {
  const need = [...new Set(paths)].filter(p => !urlCache[p] || urlCache[p].t < Date.now() - 50 * 60e3);
  if (need.length) { const { data } = await S.sb.storage.from(BUCKET).createSignedUrls(need, 3600); for (const d of data || []) if (d.signedUrl) urlCache[d.path] = { u: d.signedUrl, t: Date.now() }; }
  return p => urlCache[p]?.u || '';
}
async function fillThumbs(root) { const imgs = [...(root || document).querySelectorAll('img[data-sp]:not([src])')]; if (!imgs.length || !S.sb) return; try { const get = await signed(imgs.map(i => i.dataset.sp)); for (const i of imgs) { const u = get(i.dataset.sp); if (u) i.src = u; } } catch (_) {} }
document.addEventListener('click', async e => {
  const a = e.target.closest('[data-fp]'); if (!a) return; e.preventDefault();
  const w = window.open('', '_blank');
  try { const get = await signed([a.dataset.fp]); const u = get(a.dataset.fp); if (w) w.location = u; else location.href = u; } catch (_) { w && w.close(); toast('파일을 열지 못했어요'); }
});
function uploader(root, files) {
  const box = root.querySelector('[data-files]'), inp = root.querySelector('input[type=file]'), st = root.querySelector('.st');
  const draw = () => { box.innerHTML = fileHtml(files, true); }; draw();
  box.addEventListener('click', e => { const b = e.target.closest('[data-fx]'); if (!b) return; files.splice(+b.dataset.fx, 1); draw(); });
  inp.addEventListener('change', async () => {
    const list = [...inp.files]; inp.value = '';
    for (const f of list) {
      if (files.length >= 10) { st.textContent = '파일은 10개까지 올릴 수 있어요'; break; }
      const tp = ftype(f); if (!tp) { st.textContent = `${f.name}: 이미지, PDF, PPT, 영상, 문서 파일만 올릴 수 있어요`; continue; }
      if (f.size > 50 * 1024 * 1024) { st.textContent = `${f.name}: 50MB 이하만 올릴 수 있어요`; continue; }
      st.textContent = `올리는 중… ${f.name}`;
      const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
      const path = `${S.user.id}/${crypto.randomUUID()}.${ext}`;
      const { error } = await S.sb.storage.from(BUCKET).upload(path, f, { contentType: tp, upsert: false });
      if (error) { st.textContent = /exceed|size/i.test(error.message) ? '파일이 너무 커요' : '올리지 못했어요. 다시 해 주세요'; continue; }
      files.push({ path, name: f.name.slice(0, 100), type: tp, size: f.size }); draw(); st.textContent = '올렸어요. 제출을 눌러야 저장돼요';
    }
  });
}
const UPL = `<div class="upl"><label class="sm">파일 올리기<input type="file" multiple accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.ppt,.pptx,.key,.docx,.xlsx,.hwp,.mp4,.webm,.txt,.zip"></label><span class="st">이미지, PDF, PPT, 영상, 문서 · 파일당 50MB까지</span></div><div data-files></div>`;
function linkRow(l) { return `<div class="lrow"><input type="url" inputmode="url" placeholder="피그마·노션·유튜브 링크" value="${esc(l?.url || '')}" data-lu><button type="button" data-lx aria-label="링크 지우기">빼기</button></div>`; }
function bindLinks(rl, addBtn) {
  addBtn.addEventListener('click', () => { if (rl.children.length >= 10) return; rl.insertAdjacentHTML('beforeend', linkRow()); rl.lastElementChild.querySelector('input').focus(); });
  rl.addEventListener('click', e => { const b = e.target.closest('[data-lx]'); if (!b) return; const row = b.closest('.lrow'); if (rl.children.length > 1) row.remove(); else row.querySelector('input').value = ''; });
  return () => [...rl.querySelectorAll('[data-lu]')].map(i => i.value.trim()).filter(Boolean);
}
function ideaDl(it) { const has = (it.links || []).length || (it.files || []).length; return `<dl><dt>아이디어</dt><dd>${esc(it.body || '—')}</dd>${has ? `<dt>첨부</dt><dd>${fileHtml(it.files)}${attHtml(it.links)}</dd>` : ''}</dl>`; }

/* ---------- auth ---------- */
const enc = new TextEncoder();
function nameEmail(name) { const hex = [...enc.encode(name.normalize('NFC'))].map(b => b.toString(16).padStart(2, '0')).join(''); return `u${hex}@idea-tree.app`; }
function loginForm(then, mode) {
  mode = mode || 'in';
  openM(`<div class="authtabs" role="tablist"><button type="button" role="tab" data-mode="in" aria-selected="${mode === 'in'}">로그인</button><button type="button" role="tab" data-mode="up" aria-selected="${mode === 'up'}">회원가입</button></div>
  ${mode === 'up' ? '<div class="welcome-row"><img class="av wl" id="wAv" alt="" hidden><h3 class="welcome" id="wNick">환영합니다!</h3></div>' : ''}<p class="hint">${mode === 'in' ? '실명과 비밀번호로 로그인하세요. 한 번 로그인하면 이 기기에서는 계속 유지돼요.' : '닉네임은 가입 순서대로 자동으로 정해져요. 화면에는 실명 대신 닉네임만 보여요.'}</p>
  <form id="lf"><div class="f"><label for="lName">실명</label><input id="lName" maxlength="20" required autocomplete="username" placeholder="예: 홍길동">${mode === 'up' ? '<p class="fhint">동명이인이 있다면 이름 뒤에 숫자를 붙여 주세요. 예: 이혜진2<br>로그인할 때도 같은 이름을 써요.</p>' : ''}</div>
  <div class="f"><label for="lPw">비밀번호 <small>6자 이상</small></label><input id="lPw" type="password" minlength="6" required autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}"></div>
  ${mode === 'up' ? `<div class="f"><label for="lPw2">비밀번호 확인</label><input id="lPw2" type="password" minlength="6" required autocomplete="new-password"></div>
` : ''}
  <p class="err" id="lErr"></p><div class="foot"><button class="sm" type="button" data-close>취소</button><button class="btn b-gold" type="submit">${mode === 'in' ? '로그인' : '회원가입'}</button></div>
  ${mode === 'in' ? '<p class="note">비밀번호를 잊으셨으면 운영진에게 말해 주세요.</p>' : ''}</form>`);
  sheet.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => loginForm(then, b.dataset.mode)));
  let wantAv = null;
  if (mode === 'up' && S.sb) {
    S.sb.rpc('next_nick').then(({ data }) => { const h = sheet.querySelector('#wNick'); if (h && data) h.textContent = `환영합니다! 당신은 ${data}입니다!`; });
    S.sb.rpc('preview_avatar').then(({ data }) => { const im = sheet.querySelector('#wAv'); if (im && data >= 1 && data <= 20) { wantAv = data; im.src = `chars/c${data}.webp?v=2`; im.hidden = false; } });
  }
  sheet.querySelector('#lf').addEventListener('submit', async e => {
    e.preventDefault(); const er = sheet.querySelector('#lErr'); const btn = sheet.querySelector('[type=submit]');
    const name = sheet.querySelector('#lName').value.trim().replace(/\s+/g, ''), pw = sheet.querySelector('#lPw').value;
    if (!name) { er.textContent = '실명을 적어 주세요'; return; }
    if (pw.length < 6) { er.textContent = '비밀번호는 6자 이상이에요'; return; }
    btn.disabled = true;
    try {
      if (mode === 'in') {
        const { error } = await S.sb.auth.signInWithPassword({ email: nameEmail(name), password: pw });
        if (error) { er.textContent = /invalid/i.test(error.message) ? '실명이나 비밀번호가 맞지 않아요. 처음이면 ‘회원가입’을 눌러 주세요' : errMsg(error); btn.disabled = false; return; }
      } else {
        if (pw !== sheet.querySelector('#lPw2').value) { er.textContent = '비밀번호 확인이 달라요'; btn.disabled = false; return; }
        const { data, error } = await S.sb.auth.signUp({ email: nameEmail(name), password: pw, options: { data: wantAv ? { real_name: name, avatar: String(wantAv) } : { real_name: name } } });
        if (error) { er.textContent = /registered|exists/i.test(error.message) ? '이미 가입된 이름이에요. 내 계정이면 로그인해 주세요. 동명이인이면 이름 뒤에 숫자를 붙여 가입해 주세요 (예: 이혜진2)' : errMsg(error); btn.disabled = false; return; }
        if (!data.session) { er.textContent = '가입은 됐지만 바로 로그인되지 않았어요. 운영진에게 이메일 확인 설정을 꺼 달라고 해 주세요'; btn.disabled = false; return; }
      }
      await loadMe(); closeM(); renderAll(); refresh();
      if (mode === 'up' && S.me?.nick) toast(`환영해요! 내 닉네임: ${S.me.nick}`);
      then && then();
    } catch (x) { er.textContent = errMsg(x); btn.disabled = false; }
  });
}
async function loadMe() {
  const { data: { session } } = await S.sb.auth.getSession();
  S.user = session?.user || null; S.me = null; S.admin = false;
  if (!S.user) return;
  const { data } = await S.sb.from('profiles').select('real_name,nick,avatar').eq('id', S.user.id).maybeSingle();
  S.me = data || { real_name: S.user.user_metadata?.real_name || '', nick: S.user.user_metadata?.nick || '' };
  const { data: adm } = await S.sb.rpc('is_admin'); S.admin = !!adm;
}
function gate(then) { if (!S.sb) { toast('사이트 설정이 아직 안 됐어요. 운영진에게 알려 주세요'); return; } if (!S.user) { loginForm(then); return; } then(); }
function pwForm() {
  openM(`<h3>비밀번호 바꾸기</h3><form id="pf"><div class="f"><label for="pOld">현재 비밀번호</label><input id="pOld" type="password" required autocomplete="current-password"></div><div class="f"><label for="pNew">새 비밀번호 <small>6자 이상</small></label><input id="pNew" type="password" minlength="6" required autocomplete="new-password"></div><div class="f"><label for="pNew2">새 비밀번호 확인</label><input id="pNew2" type="password" minlength="6" required autocomplete="new-password"></div><p class="err" id="pErr"></p><div class="foot"><button class="sm" type="button" data-close>취소</button><button class="btn b-gold" type="submit">바꾸기</button></div></form>`);
  sheet.querySelector('#pf').addEventListener('submit', async e => { e.preventDefault(); const o = sheet.querySelector('#pOld').value, a = sheet.querySelector('#pNew').value, b = sheet.querySelector('#pNew2').value, er = sheet.querySelector('#pErr'), btn = sheet.querySelector('[type=submit]');
    if (a.length < 6) { er.textContent = '새 비밀번호는 6자 이상이에요'; return; } if (a !== b) { er.textContent = '새 비밀번호 확인이 달라요'; return; } if (a === o) { er.textContent = '지금과 다른 비밀번호로 정해 주세요'; return; }
    btn.disabled = true; const { error } = await S.sb.rpc('change_password', { p_old: o, p_new: a }); btn.disabled = false;
    if (error) { const m = error.message || ''; er.textContent = /wrong_password/.test(m) ? '현재 비밀번호가 맞지 않아요' : /too_short/.test(m) ? '새 비밀번호는 6자 이상이에요' : /not_logged_in/.test(m) ? '다시 로그인한 뒤 해 주세요' : /function|schema cache|404/i.test(m) ? '사이트 설정 업데이트가 필요해요. 운영진에게 알려 주세요' : errMsg(error); return; }
    closeM(); toast('비밀번호를 바꿨어요. 다음 로그인부터 새 비밀번호를 쓰세요'); });
}
function renderAcct() {
  const a = $('#acct'), me = $('#me');
  if (!S.sb) { a.innerHTML = ''; me.textContent = '사이트 설정(config.js)을 채워야 동작해요.'; return; }
  if (!S.user) { a.innerHTML = '<button class="sm" type="button" id="bLogin">로그인</button><button class="sm hi" type="button" id="bJoin">회원가입</button>'; me.innerHTML = '실명과 비밀번호로 로그인하면 아이디어를 낼 수 있어요.'; return; }
  a.innerHTML = `<a class="who" href="#mine" title="MY · 내 정보와 내 아이디어" aria-label="MY · ${esc(S.me?.nick || '')}">${avImg(S.me?.avatar, 'hd')}${esc(S.me?.nick || '')}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 3l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></a><button class="sm" type="button" id="bOut">로그아웃</button>`;
  me.innerHTML = `${esc(S.me?.real_name || '')}님 · 닉네임 ${esc(S.me?.nick || '')}`;
}
document.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.id === 'bLogin') loginForm();
  else if (t.id === 'bJoin') loginForm(null, 'up');
  else if (t.id === 'bOut') { await S.sb.auth.signOut(); S.user = null; S.me = null; S.admin = false; S.myIdeas = []; renderAll(); refresh(); }
  else if (t.id === 'bPw') pwForm();
});

/* ---------- data ---------- */
async function refresh() {
  if (!S.sb) return;
  try {
    const cfg = await S.sb.from('config').select('*').eq('id', 1).maybeSingle();
    if (cfg.data) S.cfg = cfg.data;
    { const q = await S.sb.rpc('qna_list'); S.qna = q.data || []; S.qnaLoaded = true; }
    if (S.user) {
      const [o, c, m, r] = await Promise.all([
        S.sb.rpc('tree_ornaments'), S.sb.rpc('card_list'),
        S.sb.from('ideas').select('*').eq('user_id', S.user.id).order('created_at'),
        S.sb.from('refs').select('*').order('created_at', { ascending: false })]);
      S.orns = o.data || []; S.cards = c.data || []; S.myIdeas = m.data || []; S.refs = r.data || [];
      if (S.cfg.published || S.admin) { const g = await S.sb.rpc('idea_gallery'); S.gallery = g.data || []; } else S.gallery = [];
    } else {
      const st = await S.sb.rpc('tree_stats'); S.stats = st.data?.[0] || st.data || null;
      S.orns = []; S.cards = []; S.myIdeas = []; S.refs = []; S.gallery = [];
    }
    S.ready = true; renderAll();
  } catch (e) { console.error(e); }
}

/* ---------- tree ---------- */
function inTree(x, y) { const iy = y * STAGE_H / IMG_H; if (iy < 0 || iy >= 1 || x < 0 || x >= 1) return false; const gx = Math.floor(x * MW), gy = Math.floor(iy * MH); return MASK[gy * MW + gx] === '1'; }
function renderTree() {
  const L = $('#layer'); let h = '';
  for (const o of S.orns) { if (typeof o.x !== 'number') continue; const c = ORNC[(o.color | 0) % ORNC.length];
    h += `<button class="orn${o.mine ? ' mine' : ''}" type="button" style="left:${o.x * 100}%;top:${o.y * 100}%;--c:${c}" data-o="${esc(o.id)}" aria-label="아이디어 · ${esc(o.nick || '익명')}"><span></span></button>`; }
  const show = S.cards.slice(0, 30);
  const pos = show.map(m => { const hh = hash(m.id); return { m, x: 7 + ((hh % 1000) / 1000) * 86, y: 84 + (((hh >> 10) % 1000) / 1000) * 5 }; }).sort((a, b) => a.y - b.y);
  for (const { m, x, y } of pos) h += `<button class="gift" type="button" style="left:${x}%;top:${y}%" data-g="${esc(m.id)}" aria-label="${esc(m.to_name || '모두')}에게 보낸 선물"><img src="gifts/g${((m.gift | 0) % NG) + 1}.webp" alt=""></button>`;
  if (S.cards.length > show.length) h += `<span class="more">+${S.cards.length - show.length}</span>`;
  L.innerHTML = h;
  const nO = S.user ? S.orns.length : (S.stats?.ideas ?? 0), nP = S.user ? new Set(S.orns.map(o => o.nick)).size : (S.stats?.people ?? 0), nC = S.user ? S.cards.length : (S.stats?.cards ?? 0);
  $('#sOrn').textContent = nO; $('#sPpl').textContent = nP; $('#sMsg').textContent = nC;
}
$('#layer').addEventListener('click', e => { if (S.placing) return; const o = e.target.closest('.orn'), g = e.target.closest('.gift'); if (o) showOrn(o.dataset.o); else if (g) showGift(g.dataset.g); });
function startPlace(id, fresh) { S.placing = id; $('#stage').classList.add('placing'); $('#treeSec').scrollIntoView({ behavior: 'smooth', block: 'start' }); toast(fresh ? '트리에 달았어요! 다른 자리를 원하면 트리를 눌러 주세요' : '트리에서 달 곳을 눌러 주세요'); if (fresh) { const b = document.querySelector(`.orn[data-o="${CSS.escape(id)}"]`); b && b.classList.add('new'); } }
function stopPlace() { S.placing = null; $('#stage').classList.remove('placing'); }
$('#stage').addEventListener('click', async e => {
  if (!S.placing) return;
  const r = $('#stage').getBoundingClientRect(); const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  if (!inTree(x, y)) { toast('초록 트리 위를 눌러 주세요'); return; }
  const id = S.placing; stopPlace();
  const { error } = await S.sb.from('ideas').update({ x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 }).eq('id', id);
  if (error) { toast(errMsg(error)); return; }
  toast('트리에 달았어요'); await refresh();
  const b = document.querySelector(`.orn[data-o="${CSS.escape(id)}"]`); b && b.classList.add('new');
});
function showOrn(id) {
  const o = S.orns.find(x => x.id === id) || {}; const tg = '<span class="tag">아이디어</span>';
  const mine = S.myIdeas.find(i => i.id === id);
  if (mine) { openM(`<div class="view">${tg}<h3>${esc(mine.title)}</h3><p class="meta">내 오너먼트</p>${ideaDl(mine)}<div class="foot">${closed() && !S.admin ? '' : `<button class="sm" type="button" data-move="${esc(id)}">위치 옮기기</button><button class="sm" type="button" data-edit="${esc(id)}">고치기</button>`}<button class="btn b-pine" type="button" data-close>닫기</button></div></div>`); bindView(); return; }
  const g = S.gallery.find(x => x.id === id);
  if (g) { openM(`<div class="view">${tg}<h3>${esc(g.title)}</h3><p class="meta">${esc(g.nick || '익명')}</p>${ideaDl(g)}<div class="foot"><button class="btn b-pine" type="button" data-close>닫기</button></div></div>`); fillThumbs(sheet); return; }
  openM(`<div class="view">${tg}<h3>${esc(o.nick || '익명')}의 오너먼트</h3><div class="lock"><b>마감 후에 열려요</b><p style="margin-top:6px;color:#C9D3EA">${fmtDl()} 마감 뒤, 운영진이 트리를 공개하면 내용을 볼 수 있어요.</p></div><div class="foot"><button class="btn b-pine" type="button" data-close>닫기</button></div></div>`);
}
function bindView() { fillThumbs(sheet); sheet.querySelector('[data-move]')?.addEventListener('click', e => { closeM(); startPlace(e.currentTarget.dataset.move); }); sheet.querySelector('[data-edit]')?.addEventListener('click', e => ideaForm(e.currentTarget.dataset.edit)); }
function showGift(id) {
  const m = S.cards.find(x => x.id === id); if (!m) return;
  openM(`<div class="view" style="text-align:center"><img src="gifts/g${((m.gift | 0) % NG) + 1}.webp" alt="" style="width:96px;height:auto;margin:0 auto 6px;display:block"><p class="meta">To.</p><h3>${esc(m.to_name || '모두에게')}</h3><p style="margin-top:14px;white-space:pre-wrap;font-size:17px;text-align:left">${esc(m.body)}</p><p class="meta" style="margin-top:14px;text-align:right">From. ${avImg(m.from_avatar, 'fr')}${esc(m.from_name || '익명')}</p><div class="foot"><button class="btn b-pine" type="button" data-close>닫기</button></div></div>`);
}

/* ---------- idea form ---------- */
function ideaForm(editId) {
  gate(() => {
    if (closed() && !S.admin) { toast('접수가 마감됐어요'); return; }
    const it = editId ? S.myIdeas.find(i => i.id === editId) : null;
    openM(`<h3>${it ? '아이디어 고치기' : '아이디어 제출하기'}</h3><p class="hint">자유롭게 내 주세요. 텍스트, 이미지, PDF, 목업 무엇이든 좋아요!</p>
    <form id="if"><div class="f"><label for="f_title">한 줄 제목</label><input id="f_title" maxlength="80" required value="${esc(it?.title || '')}" placeholder="예: 혼자 가는 라멘 지도"></div>
    <div class="f"><label for="f_body">아이디어</label><textarea id="f_body" maxlength="5000" required style="min-height:160px" placeholder="누구를 위한 건지, 무엇을 하는지, 어떻게 운영할지. 자유롭게 써 주세요.">${esc(it?.body || '')}</textarea></div>
    <div class="f" id="fFiles"><label>파일 첨부 <small>선택</small></label>${UPL}</div>
    <div class="f"><label>링크 <small>선택 · 피그마 목업, 노션, 유튜브</small></label><div class="links" id="fl">${((it?.links || []).length ? it.links : [null]).map(linkRow).join('')}</div><button class="sm" type="button" id="fAdd" style="margin-top:8px">링크 추가</button></div>
    <p class="err" id="iErr"></p>
    <div class="foot">${it ? '<button class="sm" type="button" id="iDel" style="margin-right:auto;color:#F08C8C">지우기</button>' : ''}<button class="sm" type="button" data-close>취소</button><button class="btn b-gold" type="submit">${it ? '저장' : '제출하고 트리에 달기'}</button></div></form>`);
    const files = (it?.files || []).map(f => ({ ...f })); uploader(sheet.querySelector('#fFiles'), files);
    const links = bindLinks(sheet.querySelector('#fl'), sheet.querySelector('#fAdd'));
    sheet.querySelector('#if').addEventListener('submit', async e => {
      e.preventDefault(); const er = sheet.querySelector('#iErr');
      const title = sheet.querySelector('#f_title').value.trim(), body = sheet.querySelector('#f_body').value.trim(), raw = links();
      if (!title || !body) { er.textContent = '제목과 아이디어를 채워 주세요'; return; }
      if (raw.some(u => !safeUrl(u))) { er.textContent = '링크는 https:// 로 시작하는 주소만 넣을 수 있어요'; return; }
      const row = { title, body, links: raw.slice(0, 10).map(url => ({ url })), files: files.slice(0, 10), updated_at: new Date().toISOString() };
      if (it) { const { error } = await S.sb.from('ideas').update(row).eq('id', it.id); if (error) { er.textContent = errMsg(error); return; } closeM(); toast('저장했어요'); refresh(); }
      else { const { data, error } = await S.sb.from('ideas').insert({ ...row, color: Math.floor(Math.random() * ORNC.length) }).select('id').single(); if (error) { er.textContent = errMsg(error); return; } closeM(); await refresh(); startPlace(data.id, true); }
    });
    const del = sheet.querySelector('#iDel');
    del && del.addEventListener('click', async () => { if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = '정말 지울까요?'; return; }
      const { error } = await S.sb.from('ideas').delete().eq('id', it.id); if (error) { toast(errMsg(error)); return; } closeM(); toast('지웠어요'); refresh(); });
  });
}
$('#bIdea').addEventListener('click', () => ideaForm());

/* ---------- card form ---------- */
function msgForm() {
  gate(() => {
    let g = Math.floor(Math.random() * NG), anon = false; const nick = S.me?.nick || '';
    openM(`<h3>선물보내기</h3><p class="hint">사랑의 메시지를 담아 선물을 보내요.<br>선물은 트리 아래에 놓이고, 모두가 볼 수 있습니다.</p>
    <form id="mf"><div class="f"><label for="mTo">받는 사람</label><input id="mTo" maxlength="30" placeholder="예: 운영팀, 모두에게, ○○님"></div>
    <div class="f"><label>선물 고르기 <small>그냥 두면 무작위로 골라 둔 선물이 가요</small></label><div class="gpick" id="gp">${Array.from({ length: NG }, (_, i) => `<button type="button" data-gp="${i}" aria-pressed="${i === g}" aria-label="선물 ${i + 1}"><img src="gifts/g${i + 1}.webp" alt=""></button>`).join('')}</div></div>
    <div class="f"><label for="mTx">카드</label><textarea id="mTx" maxlength="600" required placeholder="올 한 해 고마웠던 일, 내년에 같이 하고 싶은 일"></textarea></div>
    <p class="qhint">카드에는 “From. ${esc(nick)}”으로 보여요.</p>
    <p class="err" id="mErr"></p><div class="foot"><button class="sm" type="button" data-close>취소</button><button class="btn b-gold" type="submit">트리 아래 놓기</button></div></form>`);
    sheet.querySelector('#gp').addEventListener('click', e => { const b = e.target.closest('[data-gp]'); if (!b) return; g = +b.dataset.gp; sheet.querySelectorAll('[data-gp]').forEach(c => c.setAttribute('aria-pressed', c === b ? 'true' : 'false')); });
    sheet.querySelector('#mf').addEventListener('submit', async e => {
      e.preventDefault(); const to = sheet.querySelector('#mTo').value.trim() || '모두에게', body = sheet.querySelector('#mTx').value.trim();
      if (!body) { sheet.querySelector('#mErr').textContent = '카드 내용을 적어 주세요'; return; }
      const { error } = await S.sb.from('cards').insert({ to_name: to, body, gift: g, anonymous: anon });
      if (error) { sheet.querySelector('#mErr').textContent = errMsg(error); return; }
      closeM(); toast('트리 아래 선물을 놓았어요'); refresh();
    });
  });
}
$('#bMsg').addEventListener('click', msgForm); $('#bMsg2').addEventListener('click', msgForm);

/* ---------- lists ---------- */
function renderMine() {
  const L = $('#mineList'), I = $('#myInfo');
  I.innerHTML = S.user ? `<div class="myinfo"><div><span>실명</span><b>${esc(S.me?.real_name || '')}</b></div><div class="mychar">${avImg(S.me?.avatar, 'my')}<div><span>닉네임</span><b>${esc(S.me?.nick || '')}</b><small>자동 배정 · 변경 불가</small></div></div><div class="ctl"><button class="sm" type="button" id="bPw">비밀번호 바꾸기</button><button class="sm" type="button" id="bOut">로그아웃</button></div></div>` : '';
  if (!S.user) { L.innerHTML = '<div class="empty">로그인하면 내 정보와 내가 낸 아이디어를 볼 수 있어요.<br><button class="btn b-gold" type="button" id="bLogin">로그인</button></div>'; return; }
  if (!S.myIdeas.length) { L.innerHTML = '<div class="empty">아직 낸 아이디어가 없어요.<br><button class="btn b-gold" type="button" data-new2>과제 제출하기</button></div>'; return; }
  L.innerHTML = '<div class="list">' + S.myIdeas.map(it => `<div class="item" style="--c:${ORNC[(it.color | 0) % ORNC.length]}"><div class="dot"></div><div><h3>${esc(it.title)}</h3><p class="meta">${typeof it.x === 'number' ? '트리에 달림' : '아직 트리에 안 달림'} · ${fmtTime(it.created_at)}</p><p class="body">${esc(it.body)}</p>${fileHtml(it.files)}${attHtml(it.links)}</div><div class="ctl">${closed() && !S.admin ? '' : `<button class="sm" type="button" data-pl="${esc(it.id)}">${typeof it.x === 'number' ? '위치 옮기기' : '트리에 달기'}</button><button class="sm" type="button" data-ed="${esc(it.id)}">고치기</button>`}</div></div>`).join('') + '</div>';
  fillThumbs(L);
}
$('#mineList').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-new2')) ideaForm(); else if (b.dataset.pl) startPlace(b.dataset.pl); else if (b.dataset.ed) ideaForm(b.dataset.ed); });
function renderMsgs() {
  const L = $('#msgList');
  if (!S.user) { L.innerHTML = '<div class="empty">로그인하면 트리 아래 놓인 카드를 읽을 수 있어요.</div>'; return; }
  if (!S.cards.length) { L.innerHTML = '<div class="empty">아직 놓인 선물이 없어요. 첫 선물을 놓아 주세요.</div>'; return; }
  L.innerHTML = '<div class="mgrid">' + S.cards.map(m => { const c = CARDC[hash(m.id) % CARDC.length]; const can = m.mine || S.admin; return `<div class="card" style="--c:${c}"><img class="gi" src="gifts/g${((m.gift | 0) % NG) + 1}.webp" alt=""><p class="to">To. ${esc(m.to_name || '모두에게')}</p><p class="tx">${esc(m.body)}</p><p class="fr"><span>From. ${avImg(m.from_avatar, 'fr')}${esc(m.from_name || '익명')}</span>${can ? `<button type="button" data-dm="${esc(m.id)}">지우기</button>` : ''}</p></div>`; }).join('') + '</div>';
}
$('#msgList').addEventListener('click', async e => { const b = e.target.closest('[data-dm]'); if (!b) return; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '정말 지울까요?'; return; }
  const { error } = await S.sb.from('cards').delete().eq('id', b.dataset.dm); if (error) { toast(errMsg(error)); return; } toast('지웠어요'); refresh(); });
function renderGallery() {
  const on = !!S.cfg.published && !!S.user; $('#gallery').hidden = !on; $('#navGal').hidden = !on; if (!on) return;
  $('#galList').innerHTML = S.gallery.length ? S.gallery.map(g => `<div class="item" style="--c:${ORNC[(g.color | 0) % ORNC.length]}"><div class="dot"></div><div><h3>${esc(g.title)}</h3><p class="meta">${esc(g.nick || '익명')}</p><div class="view">${ideaDl(g)}</div></div></div>`).join('') : '<div class="empty">공개된 아이디어가 없어요.</div>';
  fillThumbs($('#galList'));
}
function ficon(name) { const e = ((name || '').split('.').pop() || '').toLowerCase();
  return e === 'pdf' ? ['pdf', 'PDF'] : /^(ppt|pptx|key)$/.test(e) ? ['ppt', e === 'key' ? 'KEY' : 'PPT'] : /^(doc|docx|hwp|txt)$/.test(e) ? ['doc', e === 'hwp' ? 'HWP' : e === 'txt' ? 'TXT' : 'DOC'] : /^(xls|xlsx|csv)$/.test(e) ? ['xls', 'XLS'] : /^(png|jpe?g|gif|webp)$/.test(e) ? ['img', 'IMG'] : /^(mp4|webm|mov)$/.test(e) ? ['vid', 'VIDEO'] : e === 'zip' ? ['etc', 'ZIP'] : ['etc', 'FILE']; }
function fsize(n) { n = +n || 0; return !n ? '' : n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + 'KB' : (n / 1048576).toFixed(1) + 'MB'; }
function lname(u) { const h = u.toLowerCase(); return /notion/.test(h) ? '노션 페이지' : /docs\.google\.com\/presentation/.test(h) ? '구글 슬라이드' : /docs\.google\.com\/spreadsheets/.test(h) ? '구글 시트' : /docs\.google/.test(h) ? '구글 문서' : /drive\.google/.test(h) ? '구글 드라이브' : /figma/.test(h) ? '피그마' : /youtu\.?be/.test(h) ? '유튜브' : '링크'; }
function attachBox(files, links) {
  const F = (files || []).filter(f => okPath(f.path)), L = (links || []).map(l => safeUrl(l.url)).filter(Boolean); if (!F.length && !L.length) return '';
  return `<div class="attach"><div class="h">📎 첨부 ${F.length + L.length}</div><div class="tiles">`
    + F.map(f => { const [c, t] = ficon(f.name); return `<a class="tile" href="#" data-fp="${esc(f.path)}"><span class="fi ${c}">${t}</span><div><b>${esc(f.name || '첨부 파일')}</b><span>${fsize(f.size) || '파일'}</span></div></a>`; }).join('')
    + L.map(u => `<a class="tile" href="${esc(u)}" target="_blank" rel="noopener"><span class="fi lnk">LINK</span><div><b>${esc(lname(u))}</b><span>${esc(u.replace(/^https:\/\/(www\.)?/, '').slice(0, 34))}</span></div></a>`).join('') + '</div></div>';
}
function renderRefs() {
  const L = $('#refList'); $('#rAdd').hidden = !S.admin;
  if (!S.user) { L.innerHTML = '<p class="note" style="margin-top:14px">로그인하면 회의록과 자료를 볼 수 있어요.</p>'; return; }
  if (!S.refs.length) { L.innerHTML = `<p class="note" style="margin-top:14px">${S.admin ? '아직 올린 자료가 없어요. 자료 올리기로 회의록과 기획 자료를 올려 주세요.' : '운영진이 곧 자료를 올릴 예정이에요.'}</p>`; return; }
  L.innerHTML = S.refs.map(x => { const nf = (x.files || []).filter(f => okPath(f.path)).length + (x.links || []).map(l => safeUrl(l.url)).filter(Boolean).length; const open = S.refOpen[x.id];
    return `<details class="ref" data-rid="${esc(x.id)}"${open ? ' open' : ''}><summary><div class="rt"><h4>${esc(x.title)}</h4><p class="rm">운영진 · ${fmtDay(x.created_at)}</p></div>${nf ? `<span class="rn">📎 ${nf}</span>` : ''}<span class="chev" aria-hidden="true"></span></summary><div class="rbody">${S.admin ? `<div class="rc"><button class="sm" type="button" data-re="${esc(x.id)}">고치기</button><button class="sm" type="button" data-rd="${esc(x.id)}">지우기</button></div>` : ''}${x.body ? `<p class="rb">${esc(x.body)}</p>` : ''}${attachBox(x.files, x.links)}</div></details>`; }).join('');
  L.querySelectorAll('details.ref').forEach(d => d.addEventListener('toggle', () => { S.refOpen[d.dataset.rid] = d.open; }));
}
$('#refList').addEventListener('click', async e => { const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.rt) { S.refOpen[b.dataset.rt] = !S.refOpen[b.dataset.rt]; renderRefs(); }
  else if (b.dataset.re) refForm(b.dataset.re);
  else if (b.dataset.rd) { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '정말 지울까요?'; return; } const { error } = await S.sb.from('refs').delete().eq('id', b.dataset.rd); if (error) toast(errMsg(error)); else { toast('지웠어요'); refresh(); } } });
function refForm(editId) {
  if (!S.admin) return; const x = editId ? S.refs.find(r => r.id === editId) : null;
  openM(`<h3>${x ? '자료 고치기' : '자료 올리기'}</h3><p class="hint">회의록은 내용을 그대로 붙여 넣거나 파일로 올려 주세요.</p>
  <form id="rf"><div class="f"><label for="r_title">제목</label><input id="r_title" maxlength="80" required value="${esc(x?.title || '')}" placeholder="예: 12/15 서비스 기획 회의록"></div>
  <div class="f"><label for="r_body">내용 <small>선택</small></label><textarea id="r_body" maxlength="20000" style="min-height:180px" placeholder="회의록이나 요약을 붙여 넣어 주세요">${esc(x?.body || '')}</textarea></div>
  <div class="f" id="rFiles"><label>파일 첨부 <small>선택</small></label>${UPL}</div>
  <div class="f"><label>링크 <small>선택</small></label><div class="links" id="rl">${((x?.links || []).length ? x.links : [null]).map(linkRow).join('')}</div><button class="sm" type="button" id="rLAdd" style="margin-top:8px">링크 추가</button></div>
  <p class="err" id="rErr"></p><div class="foot"><button class="sm" type="button" data-close>취소</button><button class="btn b-gold" type="submit">${x ? '저장' : '올리기'}</button></div></form>`);
  const files = (x?.files || []).map(f => ({ ...f })); uploader(sheet.querySelector('#rFiles'), files);
  const links = bindLinks(sheet.querySelector('#rl'), sheet.querySelector('#rLAdd'));
  sheet.querySelector('#rf').addEventListener('submit', async e => { e.preventDefault(); const er = sheet.querySelector('#rErr');
    const title = sheet.querySelector('#r_title').value.trim(), body = sheet.querySelector('#r_body').value.trim(), raw = links();
    if (!title) { er.textContent = '제목을 적어 주세요'; return; } if (raw.some(u => !safeUrl(u))) { er.textContent = '링크는 https:// 로 시작하는 주소만 넣을 수 있어요'; return; }
    const row = { title, body, files: files.slice(0, 10), links: raw.slice(0, 10).map(url => ({ url })), updated_at: new Date().toISOString() };
    const { error } = x ? await S.sb.from('refs').update(row).eq('id', x.id) : await S.sb.from('refs').insert(row);
    if (error) { er.textContent = errMsg(error); return; } closeM(); toast(x ? '저장했어요' : '자료를 올렸어요'); refresh(); });
}
$('#rAdd').addEventListener('click', () => refForm());

/* ---------- admin ---------- */
S.members = []; S.membersLoaded = false;
async function loadMembers() {
  const { data, error } = await S.sb.rpc('admin_members');
  if (error) { $('#mRows').innerHTML = `<tr><td colspan="8">${/function|schema cache/i.test(error.message || '') ? '사이트 설정 업데이트(schema.sql 다시 실행)가 필요해요' : '불러오지 못했어요'}</td></tr>`; return; }
  S.members = data || []; S.membersLoaded = true; renderMembers();
}
function renderMembers() {
  const R = S.members, z = n => n ? `<b>${n}</b>` : '<span class="zero">0</span>';
  $('#mCount').textContent = S.membersLoaded ? `${R.length}명` : '';
  $('#mRows').innerHTML = R.length ? R.map((m, i) => `<tr><td>${i + 1}</td><td><span class="mn">${avImg(m.avatar, 'qa')}${esc(m.nick)}${m.staff ? '<em>운영진</em>' : ''}</span></td><td>${esc(m.real_name)}</td><td>${fmtTime(m.joined_at)}</td><td>${z(m.ideas)}</td><td>${z(m.placed)}</td><td>${z(m.cards)}</td><td>${z(m.qna)}</td></tr>`).join('') : `<tr><td colspan="8">${S.membersLoaded ? '아직 가입한 사람이 없어요' : '불러오는 중…'}</td></tr>`;
}
$('#mLoad').addEventListener('click', () => loadMembers());
$('#mCsv').addEventListener('click', async () => { await loadMembers(); const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  save(`회원명부_${stamp()}.csv`, '\ufeff' + [['번호', '닉네임', '실명', '운영진', '가입 시각', '아이디어', '트리에 달림', '선물', 'Q&A'].map(q).join(','), ...S.members.map((m, i) => [i + 1, m.nick, m.real_name, m.staff ? 'O' : '', fmtTime(m.joined_at), m.ideas, m.placed, m.cards, m.qna].map(q).join(','))].join('\r\n'), 'text/csv;charset=utf-8'); });
function renderAdmin() {
  $('#admin').hidden = !S.admin; $('#navAdm').hidden = !S.admin; if (!S.admin) return;
  if (!S.mBusy) { S.mBusy = true; loadMembers().finally(() => { S.mBusy = false; }); }
  const np = new Set(S.orns.map(o => o.nick)).size;
  $('#aBars').innerHTML = [['참가자', np], ['트리 위 아이디어', S.orns.length], ['카드', S.cards.length]].map(([k, v]) => `<div class="bar"><span>${k}</span><span></span><b>${v}</b></div>`).join('');
  const k = KST(dlDate()); if (document.activeElement !== $('#aDl')) $('#aDl').value = `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}T${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`;
  $('#aDlNote').textContent = `지금 마감: ${fmtDl()}${closed() ? ' · 마감됨' : ''}`;
  $('#aPubState').textContent = S.cfg.published ? '공개 중 · 모두가 아이디어를 볼 수 있어요' : '아직 공개 전';
}
async function loadAll() { const { data, error } = await S.sb.rpc('admin_export'); if (error) throw error; S.adminRows = data || []; return S.adminRows; }
function renderRows() { const R = S.adminRows; $('#aRows').innerHTML = R.length ? R.map(r => `<tr><td>${esc(r.title)}</td><td>${esc(r.nick)}</td><td>${esc(r.real_name)}</td><td class="w">${esc(r.body)}</td><td>${fileHtml(r.files)}${attHtml(r.links)}</td></tr>`).join('') : '<tr><td colspan="5">아직 제출된 아이디어가 없어요.</td></tr>'; $('#aMsg').textContent = `${R.length}개`; }
function save(name, text, type) { const b = new Blob([text], { type }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
function stamp() { const k = KST(new Date()); return `${k.getUTCMonth() + 1}${pad(k.getUTCDate())}_${pad(k.getUTCHours())}${pad(k.getUTCMinutes())}`; }
function csv() { const h = ['제목', '닉네임', '실명', '아이디어', '링크', '첨부 파일', '올린 시각']; const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  return '﻿' + [h.map(q).join(','), ...S.adminRows.map(r => [r.title, r.nick, r.real_name, r.body, (r.links || []).map(l => l.url).join(' '), (r.files || []).map(f => f.name).join(' / '), fmtTime(r.created_at)].map(q).join(','))].join('\r\n'); }
$('#aLoad').addEventListener('click', async () => { try { $('#aMsg').textContent = '불러오는 중…'; await loadAll(); renderRows(); fillThumbs($('#aRows')); } catch (e) { $('#aMsg').textContent = '불러오지 못했어요'; } });
$('#aCsv').addEventListener('click', async () => { try { await loadAll(); renderRows(); save(`아이디어트리_${stamp()}.csv`, csv(), 'text/csv;charset=utf-8'); } catch (e) { $('#aMsg').textContent = '내려받지 못했어요'; } });
$('#aBak').addEventListener('click', async () => { try { $('#aMsg').textContent = '백업 만드는 중…'; const [i, c, r, cf] = await Promise.all([S.sb.rpc('admin_export'), S.sb.rpc('admin_cards'), S.sb.from('refs').select('*'), S.sb.from('config').select('*')]);
  if (i.error || c.error) throw i.error || c.error;
  save(`아이디어트리_백업_${stamp()}.json`, JSON.stringify({ savedAt: new Date().toISOString(), ideas: i.data, cards: c.data, refs: r.data, config: cf.data }, null, 1), 'application/json'); $('#aMsg').textContent = '백업을 내려받았어요'; } catch (e) { $('#aMsg').textContent = '백업하지 못했어요'; } });
$('#aDlSave').addEventListener('click', async () => { const v = $('#aDl').value; if (!v) return; const d = new Date(v + ':00+09:00'); if (isNaN(d)) return;
  const { error } = await S.sb.from('config').update({ deadline: d.toISOString() }).eq('id', 1); if (error) toast(errMsg(error)); else { toast('마감 시각을 저장했어요'); refresh(); } });
$('#aPub').addEventListener('click', async () => { const b = $('#aPub'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '모두에게 공개할까요?'; return; } b.dataset.sure = ''; b.textContent = '모든 아이디어 공개';
  const { error } = await S.sb.from('config').update({ published: true }).eq('id', 1); if (error) toast(errMsg(error)); else { toast('트리를 공개했어요'); refresh(); } });
$('#aUnpub').addEventListener('click', async () => { const b = $('#aUnpub'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '공개를 거둘까요?'; return; } b.dataset.sure = ''; b.textContent = '공개 취소';
  const { error } = await S.sb.from('config').update({ published: false }).eq('id', 1); if (error) toast(errMsg(error)); else { toast('공개를 거뒀어요'); refresh(); } });

/* ---------- render ---------- */
setInterval(() => renderVoteBtn(), 1000);
function renderDl() { $('#dl').textContent = fmtDl() + (closed() ? ' (마감됨)' : ''); document.querySelectorAll('.dlt').forEach(e => { e.textContent = fmtDl() + (closed() ? ' (마감됨)' : ''); }); $('#mineSub').textContent = closed() ? '접수가 마감됐어요. 공개 후 모든 아이디어를 볼 수 있어요.' : `${fmtDl()} 마감 전까지 고치고, 트리 위치를 옮기고, 지울 수 있어요.`; }
const NS = 20;
function avImg(n, cls) { n = +n; return n >= 1 && n <= 20 ? `<img class="av ${cls || ''}" src="chars/c${n}.webp?v=2" alt="">` : ''; }
function sockOf(nick) { const m = /(\d+)$/.exec(nick || ''); const n = m ? +m[1] : hash(nick || 'x'); return `socks/s${((n - 1) % NS + NS) % NS + 1}.webp`; }
function renderQna() {
  const L = $('#qnaList'), F = $('#qnaAsk');
  $('#qnaMe').src = sockOf(S.user ? S.me?.nick : '');
  F.classList.toggle('off', !S.user); $('#qnaText').disabled = !S.user; $('#qnaText').placeholder = S.user ? '질문을 적어 주세요' : '로그인하세요';
  F.querySelector('button').textContent = S.user ? '질문 올리기' : '로그인';
  if (!S.qna.length) { L.innerHTML = `<p class="note">${S.sb && !S.qnaLoaded ? '불러오는 중…' : '아직 질문이 없어요. 첫 질문을 양말에 넣어 주세요.'}</p>`; return; }
  const drafts = {}; let focusQ = null, caret = 0;
  L.querySelectorAll('.aform').forEach(f => { const i = f.querySelector('input'); if (i.value) drafts[f.dataset.q] = i.value; if (document.activeElement === i) { focusQ = f.dataset.q; caret = i.selectionStart || i.value.length; } });
  const badge = st => st ? '<em>운영진</em>' : '';
  L.innerHTML = '<div class="qgrid">' + S.qna.map(q => `<div class="qitem"><img class="qsock" src="${sockOf(q.nick)}" alt=""><div class="bubble"><div class="who"><span class="qtag">Q</span>${avImg(q.avatar, 'qa')}<b>${esc(q.nick || '익명')}</b>${badge(q.staff)}<span>· ${fmtTime(q.created_at)}</span>${q.mine || S.admin ? `<button type="button" data-qd="${esc(q.id)}">지우기</button>` : ''}</div><p>${esc(q.body)}</p></div>
    <div class="cmts">${(q.answers || []).map(a => `<div class="cmt"><img src="${sockOf(a.nick)}" alt=""><div class="cb"><span class="n">${avImg(a.avatar, 'qa')}<b>${esc(a.nick || '익명')}</b>${badge(a.staff)}${a.mine || S.admin ? `<button type="button" data-ad="${esc(a.id)}">지우기</button>` : ''}</span>${esc(a.body)}</div></div>`).join('')}
    ${S.user ? `<form class="cin aform" data-q="${esc(q.id)}"><img src="${sockOf(S.me?.nick)}" alt=""><input maxlength="2000" placeholder="댓글 달기" aria-label="댓글 달기"><button type="submit">등록</button></form>` : ''}</div></div>`).join('') + '</div>';
  L.querySelectorAll('.aform').forEach(f => { const i = f.querySelector('input'); if (drafts[f.dataset.q]) i.value = drafts[f.dataset.q]; if (f.dataset.q === focusQ) { i.focus(); try { i.setSelectionRange(caret, caret); } catch (_) {} } });
}
$('#qnaAsk').addEventListener('submit', async e => { e.preventDefault(); if (!S.user) { gate(() => {}); return; } const t = $('#qnaText'), v = t.value.trim(); if (!v) return; gate(async () => {
  const b = e.target.querySelector('button'); b.disabled = true; const { error } = await S.sb.from('qna').insert({ body: v }); b.disabled = false;
  if (error) { toast(errMsg(error)); return; } t.value = ''; toast('질문을 올렸어요'); refresh(); }); });
$('#qnaList').addEventListener('submit', async e => { const f = e.target.closest('.aform'); if (!f) return; e.preventDefault(); const i = f.querySelector('input'), v = i.value.trim(); if (!v) return;
  const { error } = await S.sb.from('qna_answers').insert({ question_id: f.dataset.q, body: v }); if (error) { toast(errMsg(error)); return; } i.value = ''; refresh(); });
$('#qnaList').addEventListener('click', async e => { const b = e.target.closest('[data-qd],[data-ad]'); if (!b) return; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '정말 지울까요?'; return; }
  const { error } = b.dataset.qd ? await S.sb.from('qna').delete().eq('id', b.dataset.qd) : await S.sb.from('qna_answers').delete().eq('id', b.dataset.ad);
  if (error) toast(errMsg(error)); else { toast('지웠어요'); refresh(); } });
{ const fitPad = () => { const h = document.querySelector('.top'); if (h) document.documentElement.style.scrollPaddingTop = (h.offsetHeight + 12) + 'px'; }; fitPad(); addEventListener('resize', fitPad); }
$('#navSubmit').addEventListener('click', e => { e.preventDefault(); $('#bIdea').click(); });
{ const dd = $('#ddNotice'), bt = dd.querySelector('.ddbtn');
  bt.addEventListener('click', e => { e.stopPropagation(); const o = !dd.classList.contains('open'); dd.classList.toggle('open', o); bt.setAttribute('aria-expanded', o); });
  dd.querySelectorAll('.ddmenu a').forEach(a => a.addEventListener('click', () => { dd.classList.remove('open'); dd.classList.add('nohover'); bt.setAttribute('aria-expanded', 'false'); }));
  dd.addEventListener('mouseleave', () => dd.classList.remove('nohover'));
  document.addEventListener('click', e => { if (!dd.contains(e.target)) { dd.classList.remove('open'); bt.setAttribute('aria-expanded', 'false'); } }); }
// 새 버전이 배포되면 열려 있는 화면을 자동으로 새로 고침 (글 쓰는 중에는 기다림)
setInterval(async () => { try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); const j = await r.json();
  if (window.SITE_V && j.v && j.v !== window.SITE_V && !mod.classList.contains('on') && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '') && !S.placing) location.reload(); } catch (_) {} }, 60000);
function voteState() { const c = S.cfg, now = Date.now(); if (!c.vote_visible) return 'hidden'; if (!c.vote_start || now < new Date(c.vote_start)) return 'soon'; if (!c.vote_end || now < new Date(c.vote_end)) return 'open'; return 'closed'; }
function fmtAt(x) { const k = KST(new Date(x)); return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 ${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`; }
function renderVoteBtn() {
  const b = $('#voteBtn'); if (!b) return; const st = voteState(), c = S.cfg; let on = false, t = '투표하러 가기', sub = '투표가 시작되면 알려드려요!!';
  const left = () => { let d = Math.max(0, new Date(c.vote_start) - Date.now()); const D = Math.floor(d / 864e5); d -= D * 864e5; return `${D ? D + '일 ' : ''}${pad(Math.floor(d / 36e5))}:${pad(Math.floor(d % 36e5 / 6e4))}:${pad(Math.floor(d % 6e4 / 1e3))}`; };
  if (st === 'soon') { on = true; sub = c.vote_start ? `⏰ 투표 시작까지 ${left()} · 미리 구경하기` : '곧 투표가 시작돼요! 미리 구경하기'; }
  else if (st === 'hidden' && S.admin && c.vote_start && new Date(c.vote_start) > Date.now()) sub = `⏰ 투표 시작까지 ${left()} · 아직 참가자에게 비공개`;
  else if (st === 'open') { on = true; sub = `${c.vote_end ? fmtAt(c.vote_end) + '까지 · ' : ''}마음에 드는 아이디어 2개에 투표해 주세요`; }
  else if (st === 'closed') { if (c.vote_results) { on = true; t = '시상 결과 보러 가기'; sub = '두근두근, 1·2·3등을 확인해 보세요!'; } else { t = '투표가 끝났어요'; sub = '결과 발표를 기다려 주세요!'; } }
  if (S.admin && !on) { on = true; sub += ' (운영진 미리보기)'; }
  b.classList.toggle('off', !on); b.setAttribute('aria-disabled', on ? 'false' : 'true'); $('#voteT').textContent = t; $('#voteS').textContent = sub;
}
$('#voteBtn').addEventListener('click', e => { if ($('#voteBtn').classList.contains('off')) { e.preventDefault(); toast('투표가 시작되면 알려드려요!!'); } });
function renderAll() { renderVoteBtn(); renderAcct(); renderTree(); renderMine(); renderMsgs(); renderGallery(); renderRefs(); renderQna(); renderAdmin(); renderDl(); }

/* ---------- boot ---------- */
renderAll();
if (!CFG.url || !CFG.anonKey || /YOUR_/.test(CFG.url + CFG.anonKey) || !window.supabase) { renderAcct(); return; }
S.sb = window.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
S.sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { S.user = null; renderAll(); } });
let rt = null; const soon = () => { clearTimeout(rt); rt = setTimeout(() => { if (!document.hidden) refresh(); }, 500); };
try { S.sb.channel('activity').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activity' }, soon).subscribe(); } catch (_) {}
document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); });
addEventListener('focus', soon);
(async () => { await loadMe(); renderAll(); await refresh(); setInterval(() => { if (!document.hidden) refresh(); }, 15000); setInterval(renderDl, 30000); })();
})();
