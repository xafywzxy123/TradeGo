const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = s => document.querySelector(s);
const PLATFORMS = ['MT5', '币安', '欧易', 'Gate', 'Bitget'];
const SYMBOLS = ['XAUUSD', 'BTCUSD', 'ETHUSD', 'BTCUSDT永续', 'ETHUSDT永续', 'BTC期权', 'ETH期权'];
const PERIODS = { day: '日', week: '周', month: '月', year: '年' };

const S = { user: null, trades: [], tab: 'stats', period: 'day', draft: null, files: {}, slot: 'main', filter: 'all' };

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const num = v => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
const fmt = (v, d = 2) => (v == null ? '-' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }));
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toLocal = iso => { if (!iso) return ''; const d = new Date(iso); return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocal = v => (v ? new Date(v).toISOString() : null);

// ---------- 计算 ----------
function result(t) {
  if (t.pnl == null) return 'open';
  return t.pnl > 0 ? 'win' : t.pnl < 0 ? 'loss' : 'flat';
}
const RES_TXT = { win: '赢', loss: '输', flat: '平', open: '持仓' };
// 实际盈亏比（R）：(出场-入场)*方向 / |入场-止损|
function actualR(t) {
  if (t.exit_price == null || t.stop_loss == null) return null;
  const risk = Math.abs(t.entry_price - t.stop_loss);
  if (!risk) return null;
  const dir = t.direction === 'long' ? 1 : -1;
  return ((t.exit_price - t.entry_price) * dir) / risk;
}
// 预设盈亏比：|止盈-入场| / |入场-止损|
function plannedR(t) {
  if (t.take_profit == null || t.stop_loss == null) return null;
  const risk = Math.abs(t.entry_price - t.stop_loss);
  return risk ? Math.abs(t.take_profit - t.entry_price) / risk : null;
}
function groupKey(t, p) {
  const d = new Date(t.exit_time || t.entry_time);
  if (p === 'day') return ymd(d);
  if (p === 'month') return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  if (p === 'year') return String(d.getFullYear());
  const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // 周一开始
  return ymd(x);
}
function summarize(list) {
  const closed = list.filter(t => t.pnl != null);
  const wins = closed.filter(t => t.pnl > 0), losses = closed.filter(t => t.pnl < 0);
  const gw = wins.reduce((a, t) => a + t.pnl, 0), gl = Math.abs(losses.reduce((a, t) => a + t.pnl, 0));
  const rs = list.map(actualR).filter(v => v != null);
  return {
    n: list.length,
    wins: wins.length, losses: losses.length,
    pnl: closed.reduce((a, t) => a + t.pnl, 0),
    winRate: wins.length + losses.length ? wins.length / (wins.length + losses.length) : null,
    pf: gl ? gw / gl : gw ? Infinity : null,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    avgWin: wins.length ? gw / wins.length : null,
    avgLoss: losses.length ? gl / losses.length : null,
  };
}

// ---------- 数据 ----------
async function loadTrades() {
  const { data, error } = await sb.from('trades').select('*').order('entry_time', { ascending: false });
  if (error) { alert('加载失败：' + error.message); return; }
  S.trades = data || [];
}
async function signedUrl(path) {
  if (!path) return null;
  const { data } = await sb.storage.from('screenshots').createSignedUrl(path, 3600);
  return data ? data.signedUrl : null;
}
function compress(file, maxW = 1600, q = 0.8) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxW / img.width);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => (b ? res(b) : rej(new Error('压缩失败'))), 'image/jpeg', q);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => rej(new Error('图片读取失败'));
    img.src = URL.createObjectURL(file);
  });
}

// ---------- 视图 ----------
function render() {
  const app = $('#app');
  if (!S.user) return renderLogin(app);
  let body = '';
  if (S.tab === 'stats') body = statsHTML();
  else if (S.tab === 'list') body = listHTML();
  else body = formHTML();
  app.innerHTML = body + `
    <div class="nav">
      <button class="${S.tab === 'stats' ? 'on' : ''}" onclick="go('stats')">统计</button>
      <button class="${S.tab === 'list' ? 'on' : ''}" onclick="go('list')">记录</button>
      <button class="add" onclick="newTrade()">＋ 新增</button>
    </div>`;
  if (S.tab === 'stats') drawChart();
  if (S.tab === 'form') loadFormShots();
}
function go(tab) { S.tab = tab; render(); window.scrollTo(0, 0); }

function renderLogin(app) {
  app.innerHTML = `
    <div class="card" style="margin-top:12vh">
      <h2>交易日志</h2>
      <label>邮箱</label><input id="em" type="email" autocomplete="email">
      <label>密码（至少 6 位）</label><input id="pw" type="password" autocomplete="current-password">
      <div class="row" style="margin-top:12px">
        <button onclick="auth('in')">登录</button>
        <button class="ghost" onclick="auth('up')">注册</button>
      </div>
      <div class="err" id="autherr"></div>
    </div>`;
}
async function auth(mode) {
  const email = $('#em').value.trim(), password = $('#pw').value;
  const fn = mode === 'in' ? sb.auth.signInWithPassword({ email, password }) : sb.auth.signUp({ email, password });
  const { data, error } = await fn;
  if (error) { $('#autherr').textContent = error.message; return; }
  if (mode === 'up' && !data.session) $('#autherr').textContent = '注册成功，请到邮箱点击确认链接后再登录。';
}
async function logout() { await sb.auth.signOut(); }

function statsHTML() {
  const groups = {};
  S.trades.forEach(t => (groups[groupKey(t, S.period)] ||= []).push(t));
  const keys = Object.keys(groups).sort().reverse();
  const all = summarize(S.trades);
  const kpi = (l, v, c = '') => `<div class="kpi"><small>${l}</small><b class="${c}">${v}</b></div>`;
  const rows = keys.map(k => {
    const s = summarize(groups[k]);
    return `<tr><td>${k}</td><td>${s.n}</td><td>${s.wins}/${s.losses}</td>
      <td>${s.winRate == null ? '-' : (s.winRate * 100).toFixed(0) + '%'}</td>
      <td class="${s.pnl >= 0 ? 'pos' : 'neg'}">${fmt(s.pnl)}</td>
      <td>${s.avgR == null ? '-' : s.avgR.toFixed(2) + 'R'}</td></tr>`;
  }).join('');
  return `
    <div class="row" style="align-items:center"><h2 style="flex:1">统计</h2>
      <button class="ghost" style="flex:0 0 70px" onclick="logout()">退出</button></div>
    <div class="seg">${Object.entries(PERIODS).map(([k, v]) =>
      `<button class="${S.period === k ? 'on' : ''}" onclick="S.period='${k}';render()">${v}</button>`).join('')}</div>
    <div class="grid">
      ${kpi('总订单', all.n)}
      ${kpi('总盈亏', fmt(all.pnl), all.pnl >= 0 ? 'pos' : 'neg')}
      ${kpi('胜率', all.winRate == null ? '-' : (all.winRate * 100).toFixed(1) + '%')}
      ${kpi('平均盈亏比', all.avgR == null ? '-' : all.avgR.toFixed(2) + 'R')}
      ${kpi('盈利因子', all.pf == null ? '-' : all.pf === Infinity ? '∞' : all.pf.toFixed(2))}
      ${kpi('均盈 / 均亏', `${fmt(all.avgWin, 1)} / ${fmt(all.avgLoss, 1)}`)}
    </div>
    <div class="card"><div id="chart"></div></div>
    <div class="card tbox"><table>
      <tr><th>${PERIODS[S.period]}${S.period === 'week' ? '（周一起）' : ''}</th><th>单数</th><th>赢/输</th><th>胜率</th><th>盈亏</th><th>均R</th></tr>
      ${rows || '<tr><td colspan="6" style="text-align:center;color:var(--mute)">还没有记录</td></tr>'}
    </table></div>`;
}
let chart;
function drawChart() {
  const el = $('#chart'); if (!el || !window.echarts) return;
  const groups = {};
  S.trades.forEach(t => { if (t.pnl != null) groups[groupKey(t, S.period)] = (groups[groupKey(t, S.period)] || 0) + t.pnl; });
  const keys = Object.keys(groups).sort().slice(-30);
  chart && chart.dispose();
  chart = echarts.init(el);
  chart.setOption({
    grid: { left: 44, right: 10, top: 14, bottom: 28 },
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: keys, axisLabel: { color: '#94a3b8' } },
    yAxis: { type: 'value', axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: '#334155' } } },
    series: [{ type: 'bar', data: keys.map(k => ({ value: +groups[k].toFixed(2), itemStyle: { color: groups[k] >= 0 ? '#22c55e' : '#ef4444' } })) }],
  });
}
window.addEventListener('resize', () => chart && chart.resize());

function listHTML() {
  const list = S.trades.filter(t => S.filter === 'all' || t.platform === S.filter);
  const items = list.map(t => {
    const r = result(t), R = actualR(t);
    return `<div class="card item" onclick="editTrade('${t.id}')">
      <div><b>${esc(t.symbol)}</b> <span class="${t.direction === 'long' ? 'pos' : 'neg'}">${t.direction === 'long' ? '多' : '空'}</span>
        <span class="tag">${esc(t.platform)}</span>
        <div style="color:var(--mute);font-size:12px">${new Date(t.entry_time).toLocaleString('zh-CN', { hour12: false })}</div>
        <div style="font-size:12px;color:var(--mute)">入 ${fmt(t.entry_price, 4)} → 出 ${fmt(t.exit_price, 4)} · 损 ${fmt(t.stop_loss, 4)}</div>
        ${t.reason ? `<div style="font-size:13px;margin-top:2px">${esc(t.reason.slice(0, 40))}${t.reason.length > 40 ? '…' : ''}</div>` : ''}
      </div>
      <div style="text-align:right"><b class="${r}">${t.pnl == null ? '-' : fmt(t.pnl)}</b>
        <div class="${r}" style="font-size:12px">${RES_TXT[r]}${R == null ? '' : ' · ' + R.toFixed(2) + 'R'}</div></div>
    </div>`;
  }).join('');
  return `<h2>记录（${list.length}）</h2>
    <select onchange="S.filter=this.value;render()" style="margin-bottom:10px">
      <option value="all">全部平台</option>${PLATFORMS.map(p => `<option ${S.filter === p ? 'selected' : ''}>${p}</option>`).join('')}
    </select>${items || '<div class="card" style="color:var(--mute)">还没有记录，点右下“新增”。</div>'}`;
}

// ---------- 表单 ----------
function blank() {
  return { id: null, platform: 'MT5', symbol: 'XAUUSD', direction: 'long', entry_price: '', exit_price: '', stop_loss: '', take_profit: '',
    size: '', pnl: '', entry_time: new Date().toISOString(), exit_time: null, reason: '', tags: '', shot_main: null, shot_sub: null };
}
function newTrade() { S.draft = blank(); S.files = {}; S.slot = 'main'; S.tab = 'form'; render(); window.scrollTo(0, 0); }
function editTrade(id) { S.draft = { ...S.trades.find(t => t.id === id) }; S.files = {}; S.slot = 'main'; S.tab = 'form'; render(); window.scrollTo(0, 0); }

function formHTML() {
  const d = S.draft, v = x => (d[x] ?? '');
  return `<h2>${d.id ? '编辑交易' : '新增交易'}</h2>
  <div class="card">
    <div class="row">
      <div><label>平台</label><select id="f_platform">${PLATFORMS.map(p => `<option ${d.platform === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
      <div><label>品种</label><input id="f_symbol" list="syms" value="${esc(d.symbol)}"><datalist id="syms">${SYMBOLS.map(s => `<option value="${s}">`).join('')}</datalist></div>
    </div>
    <div class="row">
      <div><label>方向</label><select id="f_direction"><option value="long" ${d.direction === 'long' ? 'selected' : ''}>做多</option><option value="short" ${d.direction === 'short' ? 'selected' : ''}>做空</option></select></div>
      <div><label>仓位 / 手数</label><input id="f_size" type="number" step="any" value="${esc(v('size'))}"></div>
    </div>
    <div class="row">
      <div><label>进场点位</label><input id="f_entry_price" type="number" step="any" value="${esc(v('entry_price'))}"></div>
      <div><label>离场点位</label><input id="f_exit_price" type="number" step="any" value="${esc(v('exit_price'))}"></div>
    </div>
    <div class="row">
      <div><label>预设止损</label><input id="f_stop_loss" type="number" step="any" value="${esc(v('stop_loss'))}"></div>
      <div><label>预设止盈（可选）</label><input id="f_take_profit" type="number" step="any" value="${esc(v('take_profit'))}"></div>
    </div>
    <label>盈亏金额（含手续费，平仓后填；亏损填负数）</label><input id="f_pnl" type="number" step="any" value="${esc(v('pnl'))}">
    <div class="row">
      <div><label>入场时间</label><input id="f_entry_time" type="datetime-local" value="${toLocal(d.entry_time)}"></div>
      <div><label>离场时间</label><input id="f_exit_time" type="datetime-local" value="${toLocal(d.exit_time)}"></div>
    </div>
    <label>入场理由</label><textarea id="f_reason">${esc(d.reason)}</textarea>
    <label>标签（逗号分隔，如：突破,回调）</label><input id="f_tags" value="${esc(d.tags)}">
    <label>截图（点选后可直接 Ctrl+V 粘贴）</label>
    <div class="shots">
      <div><div class="slot ${S.slot === 'main' ? 'active' : ''}" id="slot_main" onclick="pick('main')">主周期<br>点击选择 / 粘贴</div></div>
      <div><div class="slot ${S.slot === 'sub' ? 'active' : ''}" id="slot_sub" onclick="pick('sub')">次周期<br>点击选择 / 粘贴</div></div>
    </div>
    <input type="file" id="file_in" accept="image/*" hidden>
    <div class="row" style="margin-top:14px">
      <button class="ghost" onclick="go('list')">取消</button>
      <button onclick="saveTrade()">保存</button>
    </div>
    ${d.id ? '<button class="danger" style="margin-top:10px" onclick="delTrade()">删除这笔交易</button>' : ''}
    <div class="err" id="formerr"></div>
  </div>`;
}
function pick(slot) {
  S.slot = slot;
  document.querySelectorAll('.slot').forEach(e => e.classList.remove('active'));
  $('#slot_' + slot).classList.add('active');
  const inp = $('#file_in');
  inp.onchange = () => { if (inp.files[0]) setShot(slot, inp.files[0]); inp.value = ''; };
  inp.click();
}
async function setShot(slot, file) {
  try { S.files[slot] = await compress(file); } catch (e) { $('#formerr').textContent = e.message; return; }
  showShot(slot, URL.createObjectURL(S.files[slot]));
}
function showShot(slot, url) {
  const el = $('#slot_' + slot); if (!el) return;
  el.innerHTML = `<img src="${url}" onclick="event.stopPropagation();zoom('${url}')">`;
}
function zoom(url) { $('#viewerImg').src = url; $('#viewer').style.display = 'flex'; }
async function loadFormShots() {
  for (const slot of ['main', 'sub']) {
    const url = await signedUrl(S.draft['shot_' + slot]);
    if (url && !S.files[slot]) showShot(slot, url);
  }
}
document.addEventListener('paste', e => {
  if (S.tab !== 'form') return;
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  if (item) { e.preventDefault(); setShot(S.slot, item.getAsFile()); }
});

async function saveTrade() {
  const err = $('#formerr'); err.textContent = '';
  const g = id => $('#f_' + id).value;
  const d = S.draft;
  const rec = {
    platform: g('platform'), symbol: g('symbol').trim(), direction: g('direction'),
    entry_price: num(g('entry_price')), exit_price: num(g('exit_price')),
    stop_loss: num(g('stop_loss')), take_profit: num(g('take_profit')),
    size: num(g('size')), pnl: num(g('pnl')),
    entry_time: fromLocal(g('entry_time')) || new Date().toISOString(), exit_time: fromLocal(g('exit_time')),
    reason: g('reason').trim(), tags: g('tags').trim(),
  };
  if (!rec.symbol || rec.entry_price == null) { err.textContent = '品种和进场点位必填'; return; }
  const id = d.id || crypto.randomUUID();
  try {
    for (const slot of ['main', 'sub']) {
      if (!S.files[slot]) { rec['shot_' + slot] = d['shot_' + slot]; continue; }
      const path = `${S.user.id}/${id}_${slot}_${Date.now()}.jpg`;
      const up = await sb.storage.from('screenshots').upload(path, S.files[slot], { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      if (d['shot_' + slot]) sb.storage.from('screenshots').remove([d['shot_' + slot]]);
      rec['shot_' + slot] = path;
    }
    const q = d.id ? sb.from('trades').update(rec).eq('id', id) : sb.from('trades').insert({ ...rec, id });
    const { error } = await q;
    if (error) throw error;
    await loadTrades(); go('list');
  } catch (e) { err.textContent = '保存失败：' + (e.message || e); }
}
async function delTrade() {
  if (!confirm('确定删除这笔交易？')) return;
  const d = S.draft;
  const paths = [d.shot_main, d.shot_sub].filter(Boolean);
  if (paths.length) await sb.storage.from('screenshots').remove(paths);
  const { error } = await sb.from('trades').delete().eq('id', d.id);
  if (error) { $('#formerr').textContent = error.message; return; }
  await loadTrades(); go('list');
}

// ---------- 启动 ----------
sb.auth.onAuthStateChange(async (_e, session) => {
  S.user = session ? session.user : null;
  if (S.user) await loadTrades(); else S.trades = [];
  render();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
