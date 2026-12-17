/* ==================== 키워드 계획 (keyword_plans) ====================
 * 병원·주기별 키워드 계획서를 medigo.cloud에 보관한다.
 *  - 엑셀 계획서(근거 시트 포함)를 가져와 원본 시트를 모두 저장
 *  - 계획표 시트의 확정 키워드를 트래커 작업으로 넣는다
 *    (같은 키워드가 이미 있으면 건너뛰고, 같은 마감일의 빈 칸이 있으면 그 칸을 채운다)
 * app.js 의 전역(db, state, supabaseClient, render, openModal …)을 호출 시점에 사용한다.
 * 테이블: supabase_keyword_plans.sql
 */

const KP_XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
const KP_MAX_ROWS_PER_SHEET = 3000;
const KP_MAX_SHOWN_ROWS = 400;
const kp = { plans: [], loaded: false, loading: false, missingTable: false, open: {}, tab: {}, draft: null };

/* ---------- 불러오기 ---------- */
async function kpLoad() {
  if (typeof supabaseClient === 'undefined' || !supabaseClient || kp.loading) return;
  kp.loading = true;
  try {
    const { data, error } = await supabaseClient.from('keyword_plans').select('*').order('created_at', { ascending: true });
    if (error) {
      kp.missingTable = true;
      console.warn('키워드 계획 불러오기 실패 (supabase_keyword_plans.sql 실행 필요할 수 있음):', error);
    } else {
      kp.plans = data || [];
      kp.missingTable = false;
    }
  } catch (e) {
    console.error('키워드 계획 불러오기 오류:', e);
  }
  kp.loaded = true;
  kp.loading = false;
  render();
}

/* ---------- 공통 도우미 ---------- */
function kpNorm(s) { return String(s ?? '').replace(/\s+/g, '').toLowerCase(); }

function kpNum(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function kpFmtNum(v) {
  const n = kpNum(v);
  if (n === null) return '-';
  return Number.isInteger(n) ? n.toLocaleString() : String(Math.round(n * 100) / 100);
}

function kpYmd(d) {
  // 엑셀 날짜는 시간대에 따라 자정 근처로 들어오므로 12시간 더해 날짜를 고정한다
  const x = new Date(d.getTime() + 12 * 3600 * 1000);
  return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`;
}

function kpCell(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return isNaN(v) ? '' : kpYmd(v);
  if (typeof v === 'number') return Number.isInteger(v) ? v : Math.round(v * 1000) / 1000;
  if (typeof v === 'boolean') return v ? 'O' : '';
  return String(v).slice(0, 2000);
}

function kpSheetRows(ws) {
  const raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  const rows = [];
  for (const r of raw) {
    const row = r.map(kpCell);
    while (row.length && row[row.length - 1] === '') row.pop();
    if (row.length) rows.push(row);
    if (rows.length >= KP_MAX_ROWS_PER_SHEET) break;
  }
  return rows;
}

function kpFindHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 8); i++) {
    const cells = rows[i].filter((c) => c !== '');
    if (cells.length >= 3 && rows[i].some((c) => /키워드|항목|글감|후보/.test(String(c)))) return i;
  }
  return 0;
}

// 계획표 열 이름 → 항목. 병원마다 열 이름이 조금씩 달라서 여러 표현을 받는다.
const KP_FIELDS = {
  deadline: [(h) => h.startsWith('마감'), (h) => h === '날짜' || h.startsWith('날짜')],
  keyword: [(h) => h.includes('메인 키워드') || h.includes('메인키워드')],
  type: [(h) => h === '유형'],
  account: [(h) => h.startsWith('계정'), (h) => h === '블로그'],
  category: [(h) => h === '분류'],
  volume: [
    (h) => h.includes('월 검색량') && !h.includes('서브') && !h.startsWith('지역'),
    (h) => h.includes('검색량') && !h.includes('서브') && !h.startsWith('지역') && !h.startsWith('핵심 키워드'),
  ],
  docs: [(h) => h.includes('문서수') && !h.includes('비율')],
  ratio: [(h) => h.includes('비율')],
  sub: [(h) => h.startsWith('서브 키워드') || h.startsWith('서브키워드')],
  title: [(h) => h.startsWith('제목')],
  topic: [(h) => h.startsWith('글 구성'), (h) => h.startsWith('글 각도'), (h) => h.startsWith('후기 주제')],
  charTarget: [(h) => h.startsWith('목표 글자수')],
  photos: [(h) => h.startsWith('목표 사진')],
  reason: [(h) => h.startsWith('선정 근거')],
  overlap: [(h) => h.includes('기존 글') || h.includes('겹침') || h.includes('중복')],
  status: [(h) => h === '상태', (h) => h.startsWith('발행 여부')],
  url: [(h) => h.startsWith('발행 URL')],
  region: [(h) => h === '지역' || h.startsWith('지역 키워드')],
  core: [(h) => h.startsWith('핵심 키워드')],
};

function kpColumnMap(header) {
  const names = header.map((h) => String(h ?? '').trim());
  const map = {};
  for (const [field, tests] of Object.entries(KP_FIELDS)) {
    for (const test of tests) {
      const idx = names.findIndex((h) => h && test(h));
      if (idx >= 0) { map[field] = idx; break; }
    }
  }
  return map;
}

function kpIsPlanSheet(map) { return map.keyword !== undefined && map.deadline !== undefined; }

function kpParseDeadline(v, anchorYear, anchorMonth) {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})[-.](\d{1,2})[-.](\d{1,2})/);
  if (m) return `${m[1]}-${pad2(+m[2])}-${pad2(+m[3])}`;
  m = s.match(/^(\d{1,2})\s*[/.월]\s*(\d{1,2})/);
  if (!m) return '';
  const month = +m[1];
  const day = +m[2];
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  const anchor = new Date(anchorYear, anchorMonth - 1, 15).getTime();
  let best = null;
  for (const y of [anchorYear - 1, anchorYear, anchorYear + 1]) {
    const t = new Date(y, month - 1, day).getTime();
    if (best === null || Math.abs(t - anchor) < Math.abs(best.t - anchor)) best = { y, t };
  }
  return `${best.y}-${pad2(month)}-${pad2(day)}`;
}

function kpIsPublished(item) {
  return !!item.url || /발행\s*완료|^발행$/.test(String(item.status || '').trim());
}

/* ---------- 엑셀 → 계획 ---------- */
// 계정은 로그인 아이디(naverId)로 저장하지만 계획표에는 블로그 주소의 아이디가 적힌다.
// (예: 지축 로그인 jcem365cafe = 블로그 em365_jc) → 두 이름 모두로 찾는다.
function kpAccounts(hospital) {
  return getHospitalBlogAccounts(hospital).map((a) => {
    const m = String(a.naverBlogUrl || '').match(/blog\.naver\.com\/([A-Za-z0-9_-]+)/);
    return { naverId: a.naverId, names: [a.naverId, m ? m[1] : ''].filter(Boolean).map((x) => x.toLowerCase()) };
  }).filter((a) => a.names.length);
}

function kpFindAccount(accounts, text) {
  const t = String(text || '').toLowerCase();
  if (!t) return null;
  return accounts.find((a) => a.names.some((n) => new RegExp(`(^|[^a-z0-9_])${n.replace(/[^a-z0-9_-]/g, '')}([^a-z0-9_]|$)`).test(t))) || null;
}

function kpParseWorkbook(wb, hospital, anchorYear, anchorMonth) {
  const accounts = kpAccounts(hospital);
  const sheets = [];
  const planSheets = [];
  wb.SheetNames.forEach((name) => {
    const rows = kpSheetRows(wb.Sheets[name]);
    const headerRow = kpFindHeader(rows);
    sheets.push({ name, header: headerRow, rows });
    const map = kpColumnMap(rows[headerRow] || []);
    if (!kpIsPlanSheet(map)) return;
    const items = [];
    rows.slice(headerRow + 1).forEach((r) => {
      const get = (f) => (map[f] === undefined ? '' : r[map[f]] ?? '');
      const keyword = String(get('keyword')).trim();
      if (!keyword) return;
      const typeText = String(get('type'));
      const accountText = String(get('account'));
      const found = kpFindAccount(accounts, accountText) || kpFindAccount(accounts, name);
      // 계정이 하나뿐인 병원은 계정 칸을 쓰지 않는다
      const account = found && accounts.length > 1 ? found.naverId : '';
      items.push({
        sheet: name,
        deadline: kpParseDeadline(get('deadline'), anchorYear, anchorMonth),
        deadlineText: String(get('deadline')),
        keyword,
        type: name.includes('기자단') || typeText.includes('기자단') ? 'press' : 'brandBlog',
        account,
        accountText,
        category: String(get('category')),
        region: String(get('region')),
        core: String(get('core')),
        volume: kpNum(get('volume')),
        docs: kpNum(get('docs')),
        ratio: kpNum(get('ratio')),
        sub: String(get('sub')),
        title: String(get('title')),
        topic: String(get('topic')),
        charTarget: String(get('charTarget')),
        photos: String(get('photos')),
        reason: String(get('reason')),
        overlap: String(get('overlap')),
        status: String(get('status')),
        url: String(get('url')),
      });
    });
    // 예전 계획·통합 일정처럼 다른 시트와 겹치는 표, medigo에 없는 블로그 계정의 표는 기본으로 빼 둔다
    const idLike = (name.match(/[A-Za-z][A-Za-z0-9_]{3,}/g) || []).filter((tok) => !/^(AI|PC|URL)$/i.test(tok));
    const unknown = idLike.find((tok) => !kpFindAccount(accounts, tok));
    const note = /이전/.test(name) ? '예전 계획' : /통합/.test(name) ? '다른 시트와 겹침' : unknown ? `${unknown}: medigo에 없는 계정` : '';
    planSheets.push({ name, items, selected: items.length > 0 && !note, note });
  });
  return { sheets, planSheets };
}

// 각 계획 행을 트래커와 대조해 처리 방법을 정한다.
function kpMatch(hospital, items) {
  const used = new Set();
  const seen = new Set();
  return items.map((item) => {
    const key = kpNorm(item.keyword);
    if (seen.has(key)) return { item, action: 'dup' };
    seen.add(key);
    const existing = db.tasks.find((t) => t.hospitalId === hospital.id && t.keyword && kpNorm(t.keyword) === key);
    if (existing) return { item, action: 'exists', task: existing };
    if (!item.deadline) return { item, action: 'nodate' };
    const slot = db.tasks.find((t) => t.hospitalId === hospital.id && t.type === item.type && !kpNorm(t.keyword)
      && t.deadline === item.deadline && !used.has(t.id));
    if (slot) { used.add(slot.id); return { item, action: 'fill', task: slot }; }
    return { item, action: 'new' };
  });
}

const KP_ACTION_LABEL = {
  new: '새로 추가',
  fill: '빈 칸 채움',
  exists: '이미 있음',
  dup: '중복 행',
  nodate: '마감일 없음',
};

function kpTopicText(item) {
  const lines = [];
  if (item.topic) lines.push(item.topic);
  if (item.title && !item.topic.includes('제목안')) lines.push(`제목안: ${item.title}`);
  if (item.photos) lines.push(`사진·구성: ${item.photos}`);
  return lines.join('\n');
}

/* ---------- 화면: 병원 상세의 키워드 계획 칸 ---------- */
function renderKeywordPlanSection(hospital) {
  if (typeof supabaseClient !== 'undefined' && supabaseClient && !kp.loaded && !kp.loading) setTimeout(kpLoad, 0);
  const key = monthKey(state.year, state.month);
  const openKey = `${hospital.id}::${key}`;
  const plans = kp.plans.filter((p) => p.hospital_id === hospital.id && p.cycle_key === key);
  const count = plans.reduce((n, p) => n + (p.items || []).length, 0);
  const isOpen = !!kp.open[openKey];
  const word = periodWord(hospital, state.year, state.month);
  return `
  <div class="kp-section">
    <div class="kp-head">
      <div>
        <div class="section-title">${esc(word)} 키워드 계획</div>
        <div class="kp-sub">${kp.missingTable
          ? 'Supabase에 keyword_plans 테이블이 아직 없습니다. supabase_keyword_plans.sql을 SQL Editor에서 실행해 주세요.'
          : plans.length ? `계획서 ${plans.length}개 · 키워드 ${count}건` : !kp.loaded ? '불러오는 중…' : '아직 등록된 계획이 없습니다. 키워드 계획 엑셀을 가져오세요.'}</div>
      </div>
      <div class="kp-head-actions">
        ${plans.length ? `<button class="ghost-btn" data-action="kp-toggle" data-key="${esc(openKey)}">${isOpen ? '접기' : '펼치기'}</button>` : ''}
        <button class="primary-btn" data-action="kp-import">📥 엑셀에서 가져오기</button>
      </div>
    </div>
    ${isOpen ? plans.map((p) => kpRenderPlan(hospital, p)).join('') : ''}
  </div>`;
}

function kpRenderPlan(hospital, plan) {
  const active = kp.tab[plan.id] ?? -1;
  const sheets = plan.sheets || [];
  const tabs = [`<button class="kp-tab ${active === -1 ? 'is-active' : ''}" data-action="kp-tab" data-id="${esc(plan.id)}" data-idx="-1">확정 키워드 ${(plan.items || []).length}</button>`]
    .concat(sheets.map((s, i) => `<button class="kp-tab ${active === i ? 'is-active' : ''}" data-action="kp-tab" data-id="${esc(plan.id)}" data-idx="${i}">${esc(s.name)}</button>`));
  const created = plan.created_at ? new Date(plan.created_at) : null;
  return `
  <div class="kp-plan">
    <div class="kp-plan-head">
      <div class="kp-plan-name">${esc(plan.source_name || '키워드 계획')}</div>
      <div class="kp-plan-meta">${created ? `${created.getFullYear()}.${created.getMonth() + 1}.${created.getDate()} 등록` : ''}
        <button class="kp-link-danger" data-action="kp-delete" data-id="${esc(plan.id)}">삭제</button></div>
    </div>
    <div class="kp-tabs">${tabs.join('')}</div>
    <div class="kp-table-wrap">${active === -1 ? kpItemsTable(hospital, plan.items || []) : kpSheetTable(sheets[active])}</div>
  </div>`;
}

function kpItemsTable(hospital, items) {
  if (!items.length) return '<div class="kp-empty">계획표 행이 없습니다.</div>';
  const sorted = items.slice().sort((a, b) => (a.deadline || '9').localeCompare(b.deadline || '9'));
  const rows = sorted.map((it) => {
    const task = db.tasks.find((t) => t.hospitalId === hospital.id && t.keyword && kpNorm(t.keyword) === kpNorm(it.keyword));
    const meta = TYPE_META[it.type] || TYPE_META.brandBlog;
    return `<tr>
      <td class="kp-nowrap">${esc(it.deadline || it.deadlineText || '-')}</td>
      <td class="kp-nowrap"><span style="color:${meta.color}">${esc(meta.short)}</span>${it.account ? ` · ${esc(it.account)}` : ''}</td>
      <td class="kp-nowrap">${esc(it.category)}</td>
      <td class="kp-kw">${esc(it.keyword)}</td>
      <td class="kp-num">${kpFmtNum(it.volume)}</td>
      <td class="kp-num">${kpFmtNum(it.docs)}</td>
      <td class="kp-num">${kpFmtNum(it.ratio)}</td>
      <td class="kp-text" title="${esc(it.reason)}"><div class="kp-clamp">${esc(it.reason)}</div></td>
      <td class="kp-nowrap">${task ? esc(task.status) : '<span class="kp-muted">트래커에 없음</span>'}</td>
    </tr>`;
  }).join('');
  return `<table class="kp-table"><thead><tr><th>마감</th><th>종류</th><th>분류</th><th>메인 키워드</th><th>검색량</th><th>문서수</th><th>비율</th><th>선정 근거</th><th>트래커</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function kpSheetTable(sheet) {
  if (!sheet || !sheet.rows || !sheet.rows.length) return '<div class="kp-empty">빈 시트입니다.</div>';
  const h = sheet.header || 0;
  const width = Math.max(...sheet.rows.map((r) => r.length));
  const cell = (c, tag) => `<${tag} title="${esc(c)}">${esc(c)}</${tag}>`;
  const fill = (r) => Array.from({ length: width }, (_, i) => r[i] ?? '');
  const pre = sheet.rows.slice(0, h).map((r) => `<div class="kp-note">${esc(r.filter((c) => c !== '').join('  ·  '))}</div>`).join('');
  const head = sheet.rows[h] ? `<thead><tr>${fill(sheet.rows[h]).map((c) => cell(c, 'th')).join('')}</tr></thead>` : '';
  const body = sheet.rows.slice(h + 1, h + 1 + KP_MAX_SHOWN_ROWS).map((r) => `<tr>${fill(r).map((c) => cell(c, 'td')).join('')}</tr>`).join('');
  const more = sheet.rows.length - h - 1 > KP_MAX_SHOWN_ROWS ? `<div class="kp-muted kp-more">앞의 ${KP_MAX_SHOWN_ROWS}행만 표시합니다 (전체 ${sheet.rows.length - h - 1}행 보관).</div>` : '';
  return `${pre}<table class="kp-table kp-raw">${head}<tbody>${body}</tbody></table>${more}`;
}

/* ---------- 가져오기 ---------- */
function kpEnsureXlsx() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = KP_XLSX_URL;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('엑셀 읽기 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'));
    document.head.appendChild(s);
  });
}

function kpOpenImport() {
  const hospital = getHospital(state.hospitalId);
  if (!hospital) return;
  openModal(`
    <h3>키워드 계획 가져오기</h3>
    <p class="kp-hint">${esc(hospital.name)}의 키워드 계획 엑셀(.xlsx)을 고르세요. 모든 시트를 근거 자료로 보관하고, 계획표 시트의 키워드는 트래커에 넣습니다. 저장 전에 미리보기로 확인할 수 있어요.</p>
    <label class="kp-file">엑셀 파일<input type="file" id="kpFile" accept=".xlsx,.xls,.xlsm"></label>
    <div id="kpStatus" class="kp-hint" role="status"></div>
    <div class="modal-actions"><span></span><div class="modal-actions-right"><button type="button" class="ghost-btn" data-action="close-modal">닫기</button></div></div>`);
  document.getElementById('kpFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const status = document.getElementById('kpStatus');
    status.textContent = '엑셀을 읽는 중…';
    try {
      await kpEnsureXlsx();
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const parsed = kpParseWorkbook(wb, hospital, state.year, state.month);
      if (!parsed.planSheets.length) {
        status.textContent = '"메인 키워드"와 "마감일(또는 날짜)" 열이 있는 계획표 시트를 찾지 못했습니다. 시트는 근거 자료로만 보관할 수 있어요.';
      }
      kp.draft = { hospitalId: hospital.id, fileName: file.name, ...parsed, cycleKey: monthKey(state.year, state.month) };
      kpShowPreview();
    } catch (err) {
      console.error(err);
      status.textContent = `읽지 못했습니다: ${err.message}`;
    }
  });
}

function kpDraftMatches() {
  const d = kp.draft;
  const hospital = getHospital(d.hospitalId);
  const items = d.planSheets.filter((s) => s.selected).flatMap((s) => s.items);
  const matches = kpMatch(hospital, items);
  matches.forEach((m, i) => {
    const prev = d.checked && d.checked[kpNorm(m.item.keyword)];
    m.idx = i;
    m.checked = (m.action === 'new' || m.action === 'fill') && (prev !== undefined ? prev : !kpIsPublished(m.item));
  });
  return matches;
}

function kpCycleOptions(hospital) {
  const opts = [];
  for (let off = -2; off <= 2; off++) {
    const dt = new Date(state.year, state.month - 1 + off, 1);
    const y = dt.getFullYear();
    const m = dt.getMonth() + 1;
    opts.push({ key: monthKey(y, m), label: cycleLabel(hospital, y, m) });
  }
  return opts;
}

function kpShowPreview() {
  const d = kp.draft;
  const hospital = getHospital(d.hospitalId);
  const matches = kpDraftMatches();
  d.matches = matches;
  const counts = {};
  matches.forEach((m) => { counts[m.action] = (counts[m.action] || 0) + 1; });
  const willWrite = matches.filter((m) => m.checked).length;
  const summary = Object.entries(counts).map(([a, n]) => `${KP_ACTION_LABEL[a]} ${n}`).join(' · ');
  const rows = matches.map((m) => {
    const it = m.item;
    const meta = TYPE_META[it.type] || TYPE_META.brandBlog;
    const can = m.action === 'new' || m.action === 'fill';
    const note = m.action === 'exists' ? ` (${esc(m.task.deadline || '')} ${esc(m.task.status || '')})` : kpIsPublished(it) && can ? ' · 계획표에 발행됨' : '';
    return `<tr class="${can ? '' : 'kp-dim'}">
      <td><input type="checkbox" data-kp-row="${m.idx}" ${m.checked ? 'checked' : ''} ${can ? '' : 'disabled'} aria-label="${esc(it.keyword)} 넣기"></td>
      <td class="kp-nowrap">${esc(it.deadline || it.deadlineText || '-')}</td>
      <td class="kp-nowrap"><span style="color:${meta.color}">${esc(meta.short)}</span>${it.account ? ` · ${esc(it.account)}` : ''}</td>
      <td class="kp-kw">${esc(it.keyword)}</td>
      <td class="kp-num">${kpFmtNum(it.volume)}</td>
      <td class="kp-nowrap kp-act-${m.action}">${KP_ACTION_LABEL[m.action]}${note}</td>
    </tr>`;
  }).join('');
  const sheetBoxes = d.planSheets.map((s, i) => `<label class="kp-check"><input type="checkbox" data-kp-sheet="${i}" ${s.selected ? 'checked' : ''}> ${esc(s.name)} <span class="kp-muted">${s.items.length}건${s.note ? ` · ${esc(s.note)}` : ''}</span></label>`).join('');
  openModal(`
    <h3>키워드 계획 미리보기</h3>
    <div class="kp-hint">${esc(hospital.name)} · ${esc(d.fileName)} · 시트 ${d.sheets.length}개 보관</div>
    <label class="kp-inline">보관할 주기
      <select id="kpCycle">${kpCycleOptions(hospital).map((o) => `<option value="${o.key}" ${o.key === d.cycleKey ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
    </label>
    ${d.planSheets.length ? `<div class="kp-sheets"><div class="kp-label">트래커에 넣을 계획표 시트</div>${sheetBoxes}</div>` : ''}
    <div class="kp-hint">${summary || '넣을 키워드가 없습니다.'}<br>이미 트래커에 있는 키워드는 바꾸지 않습니다. 계획표에 발행 완료로 표시된 행은 기본으로 체크하지 않았어요.</div>
    ${matches.length ? `<div class="kp-table-wrap kp-preview"><table class="kp-table"><thead><tr><th></th><th>마감</th><th>종류</th><th>메인 키워드</th><th>검색량</th><th>처리</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
    <div class="modal-actions">
      <span></span>
      <div class="modal-actions-right">
        <button type="button" class="ghost-btn" data-action="close-modal">취소</button>
        <button type="button" class="primary-btn" id="kpSave">계획 저장${willWrite ? ` + 트래커 ${willWrite}건` : ''}</button>
      </div>
    </div>`);
  document.querySelector('#modalRoot .modal-card').classList.add('kp-wide');
  const root = document.getElementById('modalRoot');
  root.querySelectorAll('[data-kp-sheet]').forEach((box) => box.addEventListener('change', () => {
    d.planSheets[+box.dataset.kpSheet].selected = box.checked;
    kpShowPreview();
  }));
  root.querySelectorAll('[data-kp-row]').forEach((box) => box.addEventListener('change', () => {
    d.checked = d.checked || {};
    d.checked[kpNorm(d.matches[+box.dataset.kpRow].item.keyword)] = box.checked;
    kpShowPreview();
  }));
  document.getElementById('kpCycle').addEventListener('change', (e) => { d.cycleKey = e.target.value; });
  document.getElementById('kpSave').addEventListener('click', kpSaveDraft);
}

async function kpSaveDraft() {
  const d = kp.draft;
  const btn = document.getElementById('kpSave');
  if (typeof supabaseClient === 'undefined' || !supabaseClient) { alert('로그인한 상태에서만 저장할 수 있습니다.'); return; }
  btn.disabled = true;
  btn.textContent = '저장 중…';
  const items = d.planSheets.filter((s) => s.selected).flatMap((s) => s.items);
  const plan = {
    id: uuid(),
    hospital_id: d.hospitalId,
    cycle_key: d.cycleKey,
    source_name: d.fileName,
    items,
    sheets: d.sheets,
    memo: '',
  };
  const { error } = await supabaseClient.from('keyword_plans').insert(plan);
  if (error) {
    console.error('키워드 계획 저장 실패:', error);
    alert(`계획을 저장하지 못했습니다.\n${error.message}\n\nSupabase에서 supabase_keyword_plans.sql을 먼저 실행했는지 확인해 주세요. 트래커는 바꾸지 않았습니다.`);
    btn.disabled = false;
    btn.textContent = '다시 저장';
    return;
  }
  plan.created_at = new Date().toISOString();
  kp.plans.push(plan);
  kp.missingTable = false;

  const changed = [];
  d.matches.filter((m) => m.checked).forEach((m) => {
    const it = m.item;
    const topic = kpTopicText(it);
    if (m.action === 'fill') {
      const t = m.task;
      t.keyword = it.keyword;
      if (!t.subKeywords) t.subKeywords = it.sub;
      if (!t.topicText) t.topicText = topic;
      if (!t.charTarget) t.charTarget = it.charTarget;
      if (t.keywordVolume === null || t.keywordVolume === undefined) t.keywordVolume = it.volume;
      if (t.keywordDocs === null || t.keywordDocs === undefined) t.keywordDocs = it.docs;
      if (!t.blogAccount && it.account) t.blogAccount = it.account;
      changed.push(t);
    } else if (m.action === 'new') {
      const t = {
        id: uuid(),
        hospitalId: d.hospitalId,
        type: it.type,
        keyword: it.keyword,
        keywordVolume: it.volume,
        keywordDocs: it.docs,
        keywordGap: null,
        deadline: it.deadline,
        status: '작성 전',
        publishedDate: null,
        publishedUrl: '',
        performance: '',
        subKeywords: it.sub,
        topicText: topic,
        charTarget: it.charTarget,
        blogAccount: it.account,
        createdAt: Date.now(),
      };
      db.tasks.push(t);
      changed.push(t);
    }
  });
  if (changed.length) {
    saveData();
    await syncSupabaseTasksBatch(changed);
  }
  const hospital = getHospital(d.hospitalId);
  kp.open[`${d.hospitalId}::${d.cycleKey}`] = true;
  kp.draft = null;
  closeModal();
  render();
  alert(`${hospital ? hospital.name : ''} 키워드 계획을 저장했습니다.${changed.length ? `\n트래커에 ${changed.length}건을 넣었습니다.` : ''}`);
}

async function kpDelete(id) {
  const plan = kp.plans.find((p) => p.id === id);
  if (!plan) return;
  if (!confirm(`"${plan.source_name || '키워드 계획'}" 계획서를 삭제할까요?\n트래커에 넣은 작업은 그대로 둡니다.`)) return;
  const { error } = await supabaseClient.from('keyword_plans').delete().eq('id', id);
  if (error) { alert(`삭제하지 못했습니다: ${error.message}`); return; }
  kp.plans = kp.plans.filter((p) => p.id !== id);
  render();
}

/* ---------- 클릭 연결 (app.js onAppClick 에서 호출) ---------- */
function kpHandleAction(action, el) {
  switch (action) {
    case 'kp-import': kpOpenImport(); return true;
    case 'kp-toggle': kp.open[el.dataset.key] = !kp.open[el.dataset.key]; render(); return true;
    case 'kp-tab': kp.tab[el.dataset.id] = Number(el.dataset.idx); render(); return true;
    case 'kp-delete': kpDelete(el.dataset.id); return true;
    default: return false;
  }
}
