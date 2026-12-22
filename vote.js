/* 라플 아이디어 트리 · 투표 / 시상 페이지 */
(() => {
const CFG = window.IDEA_TREE_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KST = d => new Date(d.getTime() + 9 * 3600e3);
const pad = n => String(n).padStart(2, '0');
const fmtAt = x => { const k = KST(new Date(x)); return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 ${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`; };
const toLocal = x => { if (!x) return ''; const k = KST(new Date(x)); return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}T${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`; };
const av = (n, size) => { n = +n; return n >= 1 && n <= 20 ? `<img class="av" src="chars/c${n}.webp?v=2" alt="" style="width:${size}px;height:${size}px">` : ''; };
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', 2600); }

const S = { sb: null, user: null, me: null, admin: false, cfg: {}, ideas: [], mine: new Set(), results: [], turn: null, view: null, open: {} };

function state() { const c = S.cfg, now = Date.now(); if (!c.vote_visible) return 'hidden'; if (!c.vote_start || now < new Date(c.vote_start)) return 'soon'; if (!c.vote_end || now < new Date(c.vote_end)) return 'open'; return 'closed'; }
function errText(e) { const m = (e && e.message) || ''; if (/no_votes_left/.test(m)) return '표를 모두 썼어요. 다른 아이디어를 고르려면 먼저 하나를 취소해 주세요'; if (/own_idea/.test(m)) return '내 아이디어에는 투표할 수 없어요'; if (/vote_closed/.test(m)) return '지금은 투표 시간이 아니에요'; if (/not_logged_in/.test(m)) return '로그인이 필요해요'; if (/function|schema cache/i.test(m)) return '사이트 설정 업데이트(schema.sql 다시 실행)가 필요해요'; return '처리하지 못했어요. 잠시 뒤 다시 해 주세요'; }

/* ---------- files ---------- */
const okPath = p => /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,140}$/.test(p || '');
const safeUrl = u => { u = String(u || '').trim(); return /^https:\/\/[^\s]+$/i.test(u) ? u : ''; };
function ficon(name) { const e = ((name || '').split('.').pop() || '').toLowerCase();
  return e === 'pdf' ? ['pdf', 'PDF'] : /^(ppt|pptx|key)$/.test(e) ? ['ppt', 'PPT'] : /^(doc|docx|hwp|txt)$/.test(e) ? ['doc', 'DOC'] : /^(xls|xlsx|csv)$/.test(e) ? ['xls', 'XLS'] : /^(png|jpe?g|gif|webp)$/.test(e) ? ['img', 'IMG'] : /^(mp4|webm|mov)$/.test(e) ? ['vid', 'VIDEO'] : ['etc', 'FILE']; }
function attach(files, links) {
  const F = (files || []).filter(f => okPath(f.path)), L = (links || []).map(l => safeUrl(l.url)).filter(Boolean); if (!F.length && !L.length) return '';
  return '<div class="tiles">' + F.map(f => { const [c, t] = ficon(f.name); return `<a class="tile" href="#" data-fp="${esc(f.path)}"><span class="fi ${c}">${t}</span><b>${esc(f.name || '첨부 파일')}</b></a>`; }).join('')
    + L.map(u => `<a class="tile" href="${esc(u)}" target="_blank" rel="noopener"><span class="fi lnk">LINK</span><b>${esc(u.replace(/^https:\/\/(www\.)?/, '').slice(0, 30))}</b></a>`).join('') + '</div>';
}
document.addEventListener('click', async e => { const a = e.target.closest('[data-fp]'); if (!a) return; e.preventDefault(); const w = window.open('', '_blank');
  try { const { data } = await S.sb.storage.from('attachments').createSignedUrl(a.dataset.fp, 3600); if (w) w.location = data.signedUrl; else location.href = data.signedUrl; } catch (_) { w && w.close(); toast('파일을 열지 못했어요'); } });

/* ---------- data ---------- */
async function load() {
  const c = await S.sb.from('config').select('*').eq('id', 1).maybeSingle(); if (c.data) S.cfg = c.data;
  if (!S.user) return;
  const st = state();
  if (st === 'soon' || S.admin) { const c2 = await S.sb.rpc('vote_cast'); S.cast = (c2.data || []).map(x => typeof x === 'number' ? x : +Object.values(x)[0]).filter(n => n >= 1 && n <= 20); }
  if (S.admin || st === 'open' || st === 'closed') { const i = await S.sb.rpc('vote_ideas'); S.ideas = i.data || []; if (i.error) S.err = i.error; }
  const m = await S.sb.rpc('my_votes'); S.mine = new Set((m.data || []).map(x => typeof x === 'string' ? x : x.my_votes || Object.values(x)[0]));
  if (S.admin || (st === 'closed' && S.cfg.vote_results)) { const r = await S.sb.rpc('vote_results'); S.results = r.data || []; }
  if (S.admin) { const t = await S.sb.rpc('vote_turnout'); S.turn = (t.data && t.data[0]) || null; const w = await S.sb.rpc('admin_voters'); S.voters = w.error ? null : (w.data || []); }
}

/* ---------- render ---------- */
function render() {
  const st = state(), M = $('#vMain'); $('#vCd').innerHTML = '';
  $('#acct').innerHTML = S.user ? `<span class="who">${av(S.me?.avatar, 30)}${esc(S.me?.nick || '')}</span>` : '<a class="sm" href="./">로그인하러 가기</a>';
  const stText = { hidden: '아직 공개 전이에요', soon: S.cfg.vote_start ? `<b>${fmtAt(S.cfg.vote_start)}</b>에 투표가 시작돼요` : '투표가 곧 시작돼요', open: `투표 중 · <b>${S.cfg.vote_end ? fmtAt(S.cfg.vote_end) + '</b>까지' : '</b>'}`, closed: '투표가 끝났어요' }[st];
  $('#vState').innerHTML = stText;
  renderAdmin();
  let view = S.view || (st === 'closed' ? 'pod' : st === 'open' ? 'vote' : 'wait');
  if (!S.user) { M.innerHTML = `<div class="empty"><h2>로그인이 필요해요</h2><p>아이디어 트리에서 실명과 비밀번호로 로그인한 뒤 다시 와 주세요.</p><a class="btn b-gold" href="./">아이디어 트리로 가기</a></div>`; return; }
  if (!S.admin && st === 'hidden') { $('#vTitle').textContent = '아이디어 투표'; M.innerHTML = `<div class="empty"><h2>투표 준비 중이에요</h2><p>투표가 시작되면 알려드려요!!</p><a class="btn b-gold" href="./">아이디어 트리로 가기</a></div>`; return; }
  if (!S.admin && st === 'soon') view = 'wait';
  if (!S.admin && st === 'closed' && !S.cfg.vote_results) view = 'waitres';
  if (view === 'pod') { $('#vTitle').textContent = '시상식'; $('#vLead').textContent = '여러분의 별을 가장 많이 받은 아이디어예요. 모두 수고하셨어요!'; M.innerHTML = podium(); return; }
  $('#vTitle').textContent = '아이디어 투표'; $('#vLead').textContent = '마음에 드는 아이디어 2개에 별을 달아 주세요. 투표는 익명이에요.';
  if (view === 'wait') { $('#vTitle').textContent = '두근두근 아이디어 투표'; $('#vLead').textContent = '누가 시상대의 주인공이 될까요? 투표가 열리면 마음에 드는 아이디어 2개에 별을 달아 주세요.'; M.innerHTML = teaser(); tick(); return; }
  if (view === 'waitres') { M.innerHTML = `<div class="empty"><h2>투표가 끝났어요</h2><p>두근두근, 결과 발표를 기다려 주세요!</p></div>`; return; }
  M.innerHTML = ballot(st);
}
// 사람마다 다른 무작위 순서. 한 브라우저 안에서는 새로고침해도 순서가 유지된다.
const SEED = (() => { let v; try { v = localStorage.getItem('voteSeed'); if (!v) { v = Math.random().toString(36).slice(2); localStorage.setItem('voteSeed', v); } } catch (e) { v = Math.random().toString(36).slice(2); } return v; })();
function rkey(id) { let h = 2166136261; const t = SEED + ':' + id; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; }
function shuffled(list) { return [...list].sort((x, y) => rkey(x.id) - rkey(y.id)); }
function ballot(st) {
  if (S.err) return `<div class="empty"><h2>불러오지 못했어요</h2><p>${esc(errText(S.err))}</p></div>`;
  if (!S.ideas.length) return '<div class="empty"><h2>아직 아이디어가 없어요</h2></div>';
  const used = S.mine.size, left = Math.max(0, 2 - used), canVote = st === 'open';
  const head = `<div class="ballot"><div class="stars">남은 별 <i class="${left >= 1 ? 'on' : ''}">★</i><i class="${left >= 2 ? 'on' : ''}">★</i> <span>${left}/2</span></div><small>${canVote ? '다시 누르면 취소돼요 · 마감 전까지 바꿀 수 있어요' : S.admin ? '운영진 미리보기 · 지금은 투표 시간이 아니에요' : ''}</small></div>`;
  const cards = shuffled(S.ideas).map(it => { const on = S.mine.has(it.id), long = (it.body || '').length > 140;
    const btn = it.mine ? '<button class="vb" type="button" disabled>내 아이디어예요</button>'
      : `<button class="vb${on ? ' on' : ''}" type="button" data-v="${esc(it.id)}" ${!canVote || (!on && left === 0) ? 'disabled' : ''}>${on ? '★ 별을 달았어요' : '☆ 이 아이디어에 별 달기'}</button>`;
    return `<article class="card${on ? ' voted' : ''}"><div class="by">${av(it.avatar, 34)}<b>${esc(it.nick)}</b>${it.mine ? '<span class="mine">내 아이디어</span>' : ''}</div><h3>${esc(it.title)}</h3><div class="body${S.open[it.id] ? ' open' : ''}">${esc(it.body)}</div>${long ? `<button class="more" type="button" data-more="${esc(it.id)}">${S.open[it.id] ? '접기' : '더 보기'}</button>` : ''}${attach(it.files, it.links)}${btn}</article>`; }).join('');
  return head + `<div class="grid">${cards}</div>`;
}
function teaser() {
  const cast = S.cast || [], st = S.cfg.vote_start;
  const z = st ? '00' : '--';
  const cd = `<div class="cd" id="cd"><div><b id="cdD">${z}</b><span>일</span></div><div><b id="cdH">${z}</b><span>시간</span></div><div><b id="cdM">${z}</b><span>분</span></div><div><b id="cdS">${z}</b><span>초</span></div></div>` + (!st ? `<p class="cdw">${S.admin ? '운영진 안내: 위 관리 화면에서 <b>투표 시작</b> 시각을 넣고 저장하면 카운트다운이 시작돼요' : '투표 시작 시각을 곧 알려드려요!!'}</p>` : '');
  const when = st ? `<p class="cdw">투표 시작 <b>${fmtAt(st)}</b>${S.cfg.vote_end ? ` · 마감 <b>${fmtAt(S.cfg.vote_end)}</b>` : ''} · 1인 2표 · 익명</p>` : '';
  // 말하는 캐릭터 3명은 아래쪽 줄에 두고, 그 위(말풍선 자리)는 비워 둔다
  const talkSpots = [[12, 70], [50, 72], [88, 70]];
  // 나머지 캐릭터는 위쪽 줄에 인원수에 맞춰 고르게 펼친다 (많으면 두 줄)
  const nO = Math.max(0, Math.min(cast.length, 20) - Math.min(3, cast.length));
  const perRow = nO > 9 ? Math.ceil(nO / 2) : nO;
  const otherSpots = Array.from({ length: nO }, (_, k) => { const row = k < perRow ? 0 : 1, idx = row ? k - perRow : k, cnt = row ? nO - perRow : perRow;
    const x = row ? 8 + (84 * (idx + 0.5)) / cnt : cnt === 1 ? 50 : 8 + (84 * idx) / (cnt - 1); return [Math.round(x * 10) / 10, row ? 30 : (idx % 2) * (nO > 9 ? 4 : 10)]; });
  const lines = ['스탠바이미... 난가?', '갖고 싶다 스탠바이미', '실장님 격려는 좀 ㅠㅠ<br>3등은 안 해야지'];
  const nT = Math.min(3, cast.length);
  const floaters = cast.slice(0, 20).map((c, i) => { const talk = i < nT; const [x, y] = talk ? talkSpots[i] : otherSpots[i - nT];
    const bub = talk ? `<em class="sb${x > 70 ? ' r' : x < 30 ? ' l' : ''}">${lines[i]}</em>` : '';
    return `<span class="fl${talk ? ' talk' : ''}" style="left:${x}%;top:${y}%;animation-duration:${3.4 + (i % 5) * 0.5}s;animation-delay:${-(i * 0.6)}s"><img src="chars/c${+c}.webp?v=2" alt="">${bub}</span>`; }).join('');
  const lights = Array.from({ length: 18 }, (_, i) => `<i style="left:${3 + i * 5.5}%;color:${['#F6CF63', '#E5484D', '#5FD38D', '#6EC1FF'][i % 4]};background:currentColor;animation-delay:${(i % 5) * .3}s"></i>`).join('');
  const snow = Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-duration:${6 + (i % 5)}s;animation-delay:${-(i * 0.7)}s;opacity:${.4 + (i % 3) * .2}"></i>`).join('');
  const block = (cls, n) => `<div class="pl ${cls}"><div class="who2"><span class="qm">?</span></div><div class="block"><span class="rk">${n}</span><span class="vc">★ ?표</span></div></div>`;
  $('#vCd').innerHTML = cd + when;
  return `<div class="stage teaser"><div class="snow">${snow}</div><div class="lights">${lights}</div><div class="cloud">${floaters}</div><p class="tq">과연 스탠바이미의 주인공은 누구...?</p><div class="pod">${block('p2', 2)}${block('p1', 1)}${block('p3', 3)}</div><div class="floor"></div></div>`;
}
function tick() {
  const st = S.cfg.vote_start; if (!st || !$('#cdD')) return;
  let d = Math.max(0, new Date(st) - Date.now()); const D = Math.floor(d / 864e5); d -= D * 864e5; const H = Math.floor(d / 36e5); d -= H * 36e5; const Mi = Math.floor(d / 6e4); d -= Mi * 6e4; const Se = Math.floor(d / 1e3);
  $('#cdD').textContent = pad(D); $('#cdH').textContent = pad(H); $('#cdM').textContent = pad(Mi); $('#cdS').textContent = pad(Se);
}
setInterval(tick, 1000);
function podium() {
  const R = S.results || [];
  if (!R.length) return '<div class="empty"><h2>아직 결과가 없어요</h2></div>';
  const anyVotes = R.some(r => r.votes > 0);
  let groups;
  if (!anyVotes) groups = R.slice(0, 3).map(r => [r]);
  else { const counts = [...new Set(R.filter(r => r.votes > 0).map(r => r.votes))].sort((a, b) => b - a).slice(0, 3); groups = counts.map(c => R.filter(r => r.votes === c)); }
  const used = new Set(groups.flat().map(r => r.id)), rest = R.filter(r => !used.has(r.id) && r.votes > 0);
  const label = { p1: 1, p2: 2, p3: 3 };
  const slot = (g, cls) => { if (!g || !g.length) return `<div class="pl ${cls}"></div>`; const n = g.length;
    const people = g.map(r => `<div class="who2">${(+r.avatar >= 1 && +r.avatar <= 20) ? `<img class="ch" src="chars/c${+r.avatar}.webp?v=2" alt="">` : ''}<span class="nm">${esc(r.nick)}</span><span class="tt">${esc(r.title)}</span></div>`).join('');
    return `<div class="pl ${cls}${n > 1 ? ' multi n' + Math.min(n, 3) : ''}">${cls === 'p1' ? '<span class="crown">👑</span>' : ''}<div class="ppl">${people}</div><div class="block"><span class="rk">${label[cls]}</span><span class="vc">★ ${g[0].votes}표${n > 1 ? ` · 공동 ${label[cls]}위 ${n}명` : ''}</span></div></div>`; };
  const lights = Array.from({ length: 18 }, (_, i) => `<i style="left:${3 + i * 5.5}%;color:${['#F6CF63', '#E5484D', '#5FD38D', '#6EC1FF'][i % 4]};background:currentColor;animation-delay:${(i % 5) * .3}s"></i>`).join('');
  const snow = Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-duration:${6 + (i % 5)}s;animation-delay:${-(i * 0.7)}s;opacity:${.4 + (i % 3) * .2}"></i>`).join('');
  const note = R.every(r => !r.votes) ? '<p class="pnote">아직 표가 없어서 제출 순서대로 보여 주는 미리보기예요</p>' : '';
  return note + `<div class="stage"><div class="snow">${snow}</div><div class="lights">${lights}</div><div class="pod">${slot(groups[1], 'p2')}${slot(groups[0], 'p1')}${slot(groups[2], 'p3')}</div><div class="floor"></div></div>`
    + (rest.length ? `<div class="others">${rest.map(r => `<span>${av(r.avatar, 24)}${esc(r.nick)} · ★${r.votes}</span>`).join('')}</div>` : '');
}
function renderAdmin() {
  const A = $('#vAdmin'); A.hidden = !S.admin; if (!S.admin) return;
  if (document.activeElement?.id !== 'aStart') $('#aStart').value = toLocal(S.cfg.vote_start);
  if (document.activeElement?.id !== 'aEnd') $('#aEnd').value = toLocal(S.cfg.vote_end);
  if (!A.dataset.dirty) { $('#aVis').checked = !!S.cfg.vote_visible; $('#aRes').checked = !!S.cfg.vote_results; }
  const t = S.turn; $('#aTurn').textContent = t ? `참여: ${t.voters}명 / 가입 ${t.members}명 · 사용된 별 ${t.ballots}개 (누가 누구에게 투표했는지는 보이지 않아요)` : '';
  const V = S.voters, chip = r => `<span class="vchip">${av(r.avatar, 22)}${esc(r.real_name)} <i>${esc(r.nick)}</i></span>`;
  const grp = (label, list) => `<div class="vgrp"><b>${label} · ${list.length}명</b><div>${list.length ? list.map(chip).join('') : '<span class="vnone">없음</span>'}</div></div>`;
  $('#aVoters').innerHTML = V === null ? '<p class="note">투표자 목록을 보려면 schema.sql을 다시 실행해 주세요</p>' : V ? grp('★★ 투표 완료', V.filter(r => r.used >= 2)) + grp('★ 1개만 사용', V.filter(r => r.used === 1)) + grp('아직 안 함', V.filter(r => r.used === 0)) : '';
  const R = S.results || [], max = Math.max(1, ...R.map(r => r.votes));
  $('#aTab').innerHTML = R.length ? '<tr><th>순위</th><th>아이디어</th><th>닉네임</th><th>득표</th><th style="width:30%"></th></tr>' + R.map(r => `<tr><td>${r.rnk}</td><td>${esc(r.title)}</td><td>${av(r.avatar, 26)}${esc(r.nick)}</td><td><b>${r.votes}</b></td><td><div class="bar" style="width:${(r.votes / max) * 100}%"></div></td></tr>`).join('') : '';
}

/* ---------- actions ---------- */
$('#vMain').addEventListener('click', async e => {
  const m = e.target.closest('[data-more]'); if (m) { S.open[m.dataset.more] = !S.open[m.dataset.more]; render(); return; }
  const b = e.target.closest('[data-v]'); if (!b || b.disabled) return;
  const id = b.dataset.v, on = S.mine.has(id); b.disabled = true;
  const { error } = await S.sb.rpc(on ? 'cancel_vote' : 'cast_vote', { p_idea: id });
  if (error) { toast(errText(error)); b.disabled = false; return; }
  on ? S.mine.delete(id) : S.mine.add(id); toast(on ? '별을 거뒀어요' : '별을 달았어요 ★'); render();
  if (S.admin) { await load(); render(); }
});
['aVis', 'aRes'].forEach(id => $('#' + id).addEventListener('change', () => { $('#vAdmin').dataset.dirty = '1'; }));
$('#aSave').addEventListener('click', async () => {
  const sv = $('#aStart').value, ev = $('#aEnd').value;
  const start = sv ? new Date(sv + ':00+09:00').toISOString() : null, end = ev ? new Date(ev + ':00+09:00').toISOString() : null;
  if (start && end && new Date(end) <= new Date(start)) { toast('마감은 시작보다 뒤여야 해요'); return; }
  const { error } = await S.sb.from('config').update({ vote_start: start, vote_end: end, vote_visible: $('#aVis').checked, vote_results: $('#aRes').checked }).eq('id', 1);
  if (error) { toast(errText(error)); return; }
  delete $('#vAdmin').dataset.dirty; toast('저장했어요'); await load(); render();
});
$('#aShowPod').addEventListener('click', () => { S.view = S.view === 'pod' ? null : 'pod'; render(); });
$('#aShowVote').addEventListener('click', () => { S.view = S.view === 'vote' ? null : 'vote'; render(); });
$('#aShowTeaser').addEventListener('click', () => { S.view = S.view === 'wait' ? null : 'wait'; render(); });

setInterval(async () => { try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); const j = await r.json();
  if (window.SITE_V && j.v && j.v !== window.SITE_V && !/INPUT/.test(document.activeElement?.tagName || '')) location.reload(); } catch (_) {} }, 60000);
/* ---------- boot ---------- */
(async () => {
  if (!CFG.url || !window.supabase) { $('#vMain').innerHTML = '<div class="empty"><h2>사이트 설정을 불러오지 못했어요</h2></div>'; return; }
  S.sb = window.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data: { session } } = await S.sb.auth.getSession(); S.user = session?.user || null;
  if (S.user) { const p = await S.sb.from('profiles').select('nick,avatar').eq('id', S.user.id).maybeSingle(); S.me = p.data; const a = await S.sb.rpc('is_admin'); S.admin = !!a.data; }
  await load(); render();
  let rt = null; const soon = () => { clearTimeout(rt); rt = setTimeout(async () => { await load(); render(); }, 500); };
  try { S.sb.channel('vote-activity').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activity' }, soon).subscribe(); } catch (_) {}
  let last = state();
  setInterval(async () => { if (document.hidden) return; await load(); const now = state(); render(); last = now; }, S.admin ? 10000 : 20000);
  setInterval(() => { if (state() !== last) { last = state(); soon(); } }, 5000);
})();
})();
