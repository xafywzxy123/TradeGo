const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = s => document.querySelector(s);

const PLATFORMS = ['MT5', '币安', '欧易', 'Gate', 'Bitget'];
const SYMBOLS = ['XAUUSD', 'BTCUSD', 'ETHUSD', 'BTCUSDT永续', 'ETHUSDT永续', 'BTC期权', 'ETH期权'];
const PERIODS = { day: '日', week: '周', month: '月', year: '年' };

const S = {
  user: null,
  trades: [],
  tab: 'stats',
  period: 'day',
  draft: null,
  files: {},
  slot: 'main',
  filter: 'all',
  stopHistory: []
};

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]));

const pad = n => String(n).padStart(2, '0');

const num = v => (
  v === '' || v == null || !Number.isFinite(Number(v))
    ? null
    : Number(v)
);

const fmt = (v, d = 2) => (
  v == null
    ? '-'
    : Number(v).toLocaleString('en-US', {
        maximumFractionDigits: d
      })
);

const ymd = d =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const toLocal = iso => {
  if (!iso) return '';

  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';

  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const fromLocal = v => {
  if (!v) return null;

  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
};

function localNow() {
  return toLocal(new Date().toISOString());
}

// ---------- 计算 ----------

function result(t) {
  if (t.pnl == null) return 'open';

  return t.pnl > 0
    ? 'win'
    : t.pnl < 0
      ? 'loss'
      : 'flat';
}

const RES_TXT = {
  win: '赢',
  loss: '输',
  flat: '平',
  open: '持仓'
};

// 只对已确认的 TMGM MT5 品种调用自动计算引擎
function calculateTrade(t) {
  if (!t || t.platform !== 'MT5' || t.broker !== 'TMGM') {
    return null;
  }

  if (!window.TradeGoBrokerAdapter) {
    return null;
  }

  try {
    return window.TradeGoBrokerAdapter.calculateTrade({
      symbol: t.symbol,
      direction: t.direction,
      entryPrice: t.entry_price,
      exitPrice: t.exit_price,
      lots: t.size,
      initialStopLoss: t.initial_stop_loss,
      manualNetPnl: t.pnl,
      quoteToAccountRate: 1
    }, 'TMGM');
  } catch (e) {
    console.error('交易计算失败：', e);
    return null;
  }
}

// R = 实际净盈亏 / 开仓初始风险金额
function actualR(t) {
  if (t.pnl == null) return null;

  const c = calculateTrade(t);

  if (!c || c.r == null || !Number.isFinite(c.r)) {
    return null;
  }

  return c.r;
}

// 预设盈亏比：使用初始止损，而不是移动后的止损
function plannedR(t) {
  if (t.take_profit == null) return null;

  const stop = t.initial_stop_loss;
  if (stop == null) return null;

  const risk = Math.abs(t.entry_price - stop);
  if (!risk) return null;

  return Math.abs(t.take_profit - t.entry_price) / risk;
}

function groupKey(t, p) {
  const d = new Date(t.exit_time || t.entry_time);

  if (p === 'day') return ymd(d);

  if (p === 'month') {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }

  if (p === 'year') return String(d.getFullYear());

  const x = new Date(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));

  return ymd(x);
}

function summarize(list) {
  // 统计仍以用户填写的最终净盈亏为准
  const closed = list.filter(t => t.pnl != null);

  const wins = closed.filter(t => t.pnl > 0);
  const losses = closed.filter(t => t.pnl < 0);

  const gw = wins.reduce((a, t) => a + t.pnl, 0);
  const gl = Math.abs(losses.reduce((a, t) => a + t.pnl, 0));

  const rs = list
    .map(actualR)
    .filter(v => v != null);

  return {
    n: list.length,
    wins: wins.length,
    losses: losses.length,

    pnl: closed.reduce((a, t) => a + t.pnl, 0),

    winRate: wins.length + losses.length
      ? wins.length / (wins.length + losses.length)
      : null,

    pf: gl
      ? gw / gl
      : gw
        ? Infinity
        : null,

    avgR: rs.length
      ? rs.reduce((a, b) => a + b, 0) / rs.length
      : null,

    avgWin: wins.length ? gw / wins.length : null,

    avgLoss: losses.length ? gl / losses.length : null
  };
}

// ---------- 数据 ----------

async function loadTrades() {
  const { data, error } = await sb
    .from('trades')
    .select('*')
    .order('entry_time', { ascending: false });

  if (error) {
    alert('加载失败：' + error.message);
    return;
  }

  S.trades = data || [];
}

async function loadStopHistory(tradeId) {
  S.stopHistory = [];

  if (!tradeId) return;

  const { data, error } = await sb
    .from('trade_stop_history')
    .select('*')
    .eq('trade_id', tradeId)
    .order('changed_at', { ascending: false });

  if (error) {
    console.error('止损历史加载失败：', error.message);
    return;
  }

  S.stopHistory = data || [];
}

async function signedUrl(path) {
  if (!path) return null;

  const { data } = await sb
    .storage
    .from('screenshots')
    .createSignedUrl(path, 3600);

  return data ? data.signedUrl : null;
}

function compress(file, maxW = 1600, q = 0.8) {
  return new Promise((res, rej) => {
    const img = new Image();

    img.onload = () => {
      const k = Math.min(1, maxW / img.width);

      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);

      c.getContext('2d').drawImage(
        img,
        0,
        0,
        c.width,
        c.height
      );

      c.toBlob(
        b => b ? res(b) : rej(new Error('压缩失败')),
        'image/jpeg',
        q
      );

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

  if (S.tab === 'stats') {
    body = statsHTML();
  } else if (S.tab === 'list') {
    body = listHTML();
  } else {
    body = formHTML();
  }

  app.innerHTML = body + `
    <div class="nav">
      <button class="${S.tab === 'stats' ? 'on' : ''}"
        onclick="go('stats')">统计</button>

      <button class="${S.tab === 'list' ? 'on' : ''}"
        onclick="go('list')">记录</button>

      <button class="add" onclick="newTrade()">＋ 新增</button>
    </div>
  `;

  if (S.tab === 'stats') drawChart();

  if (S.tab === 'form') {
    loadFormShots();

    if (S.draft && S.draft.id) {
      loadStopHistory(S.draft.id).then(() => {
        if (S.tab === 'form' && S.draft?.id) {
          const el = $('#stop_history');
          if (el) el.innerHTML = stopHistoryHTML();
        }
      });
    }
  }
}

function go(tab) {
  S.tab = tab;
  render();
  window.scrollTo(0, 0);
}

function renderLogin(app) {
  app.innerHTML = `
    <div class="card" style="margin-top:12vh">
      <h2>交易日志</h2>

      <label>邮箱</label>
      <input id="em" type="email" autocomplete="email">

      <label>密码（至少 6 位）</label>
      <input id="pw" type="password" autocomplete="current-password">

      <div class="row" style="margin-top:12px">
        <button onclick="auth('in')">登录</button>
        <button class="ghost" onclick="auth('up')">注册</button>
      </div>

      <div class="err" id="autherr"></div>
    </div>
  `;
}

async function auth(mode) {
  const email = $('#em').value.trim();
  const password = $('#pw').value;

  const fn = mode === 'in'
    ? sb.auth.signInWithPassword({ email, password })
    : sb.auth.signUp({ email, password });

  const { data, error } = await fn;

  if (error) {
    $('#autherr').textContent = error.message;
    return;
  }

  if (mode === 'up' && !data.session) {
    $('#autherr').textContent =
      '注册成功，请到邮箱点击确认链接后再登录。';
  }
}

async function logout() {
  await sb.auth.signOut();
}

function statsHTML() {
  const groups = {};

  S.trades.forEach(t => {
    const key = groupKey(t, S.period);
    (groups[key] ||= []).push(t);
  });

  const keys = Object.keys(groups).sort().reverse();
  const all = summarize(S.trades);

  const kpi = (l, v, c = '') => `
    <div class="kpi">
      <small>${l}</small>
      <b class="${c}">${v}</b>
    </div>
  `;

  const rows = keys.map(k => {
    const s = summarize(groups[k]);

    return `
      <tr>
        <td>${k}</td>
        <td>${s.n}</td>
        <td>${s.wins}/${s.losses}</td>
        <td>${s.winRate == null
          ? '-'
          : (s.winRate * 100).toFixed(0) + '%'}</td>
        <td class="${s.pnl >= 0 ? 'pos' : 'neg'}">${fmt(s.pnl)}</td>
        <td>${s.avgR == null ? '-' : s.avgR.toFixed(2) + 'R'}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="row" style="align-items:center">
      <h2 style="flex:1">统计</h2>
      <button class="ghost" style="flex:0 0 70px"
        onclick="logout()">退出</button>
    </div>

    <div class="seg">
      ${Object.entries(PERIODS).map(([k, v]) => `
        <button class="${S.period === k ? 'on' : ''}"
          onclick="S.period='${k}';render()">${v}</button>
      `).join('')}
    </div>

    <div class="grid">
      ${kpi('总订单', all.n)}
      ${kpi('总盈亏', fmt(all.pnl), all.pnl >= 0 ? 'pos' : 'neg')}
      ${kpi('胜率', all.winRate == null
        ? '-'
        : (all.winRate * 100).toFixed(1) + '%')}
      ${kpi('平均R', all.avgR == null
        ? '-'
        : all.avgR.toFixed(2) + 'R')}
      ${kpi('盈利因子', all.pf == null
        ? '-'
        : all.pf === Infinity
          ? '∞'
          : all.pf.toFixed(2))}
      ${kpi('均盈 / 均亏',
        `${fmt(all.avgWin, 1)} / ${fmt(all.avgLoss, 1)}`)}
    </div>

    <div class="card">
      <div id="chart"></div>
    </div>

    <div class="card tbox">
      <table>
        <tr>
          <th>${PERIODS[S.period]}${S.period === 'week' ? '（周一起）' : ''}</th>
          <th>单数</th>
          <th>赢/输</th>
          <th>胜率</th>
          <th>盈亏</th>
          <th>均R</th>
        </tr>

        ${rows || `
          <tr>
            <td colspan="6"
              style="text-align:center;color:var(--mute)">
              还没有记录
            </td>
          </tr>
        `}
      </table>
    </div>
  `;
}

let chart;

function drawChart() {
  const el = $('#chart');

  if (!el || !window.echarts) return;

  const groups = {};

  S.trades.forEach(t => {
    if (t.pnl == null) return;

    const key = groupKey(t, S.period);

    groups[key] = (groups[key] || 0) + t.pnl;
  });

  const keys = Object.keys(groups).sort().slice(-30);

  if (chart) chart.dispose();

  chart = echarts.init(el);

  chart.setOption({
    grid: {
      left: 44,
      right: 10,
      top: 14,
      bottom: 28
    },

    tooltip: {
      trigger: 'axis'
    },

    xAxis: {
      type: 'category',
      data: keys,
      axisLabel: {
        color: '#94a3b8'
      }
    },

    yAxis: {
      type: 'value',
      axisLabel: {
        color: '#94a3b8'
      },
      splitLine: {
        lineStyle: {
          color: '#334155'
        }
      }
    },

    series: [{
      type: 'bar',
      data: keys.map(k => ({
        value: +groups[k].toFixed(2),
        itemStyle: {
          color: groups[k] >= 0 ? '#22c55e' : '#ef4444'
        }
      }))
    }]
  });
}

window.addEventListener('resize', () => {
  if (chart) chart.resize();
});

function listHTML() {
  const list = S.trades.filter(t =>
    S.filter === 'all' || t.platform === S.filter
  );

  const items = list.map(t => {
    const r = result(t);
    const R = actualR(t);
    const c = calculateTrade(t);

    const grossText =
      t.pnl == null &&
      c &&
      c.grossPnl != null &&
      t.exit_price != null
        ? `毛盈亏估算 ${fmt(c.grossPnl)}`
        : '';

    return `
      <div class="card item" onclick="editTrade('${t.id}')">
        <div>
          <b>${esc(t.symbol)}</b>

          <span class="${t.direction === 'long' ? 'pos' : 'neg'}">
            ${t.direction === 'long' ? '多' : '空'}
          </span>

          <span class="tag">${esc(t.platform)}</span>

          ${t.broker
            ? `<span class="tag">${esc(t.broker)}</span>`
            : ''}

          <div style="color:var(--mute);font-size:12px">
            ${new Date(t.entry_time).toLocaleString('zh-CN', {
              hour12: false
            })}
          </div>

          <div style="font-size:12px;color:var(--mute)">
            入 ${fmt(t.entry_price, 4)}
            → 出 ${fmt(t.exit_price, 4)}
            · 初始损 ${fmt(t.initial_stop_loss, 4)}
            · 当前损 ${fmt(t.stop_loss, 4)}
          </div>

          ${grossText
            ? `<div style="font-size:12px;color:var(--mute)">${grossText}</div>`
            : ''}

          ${t.reason
            ? `<div style="font-size:13px;margin-top:2px">
                ${esc(t.reason.slice(0, 40))}
                ${t.reason.length > 40 ? '…' : ''}
              </div>`
            : ''}
        </div>

        <div style="text-align:right">
          <b class="${r}">
            ${t.pnl == null ? '-' : fmt(t.pnl)}
          </b>

          <div class="${r}" style="font-size:12px">
            ${RES_TXT[r]}${R == null ? '' : ' · ' + R.toFixed(2) + 'R'}
          </div>
        </div>
      </div>
    `;
  }).join('');

  return `
    <h2>记录（${list.length}）</h2>

    <select onchange="S.filter=this.value;render()"
      style="margin-bottom:10px">
      <option value="all">全部平台</option>
      ${PLATFORMS.map(p => `
        <option value="${p}" ${S.filter === p ? 'selected' : ''}>
          ${p}
        </option>
      `).join('')}
    </select>

    ${items || `
      <div class="card" style="color:var(--mute)">
        还没有记录，点右下“新增”。
      </div>
    `}
  `;
}

// ---------- 表单 ----------

function blank() {
  return {
    id: null,
    platform: 'MT5',
    broker: 'TMGM',
    symbol: 'XAUUSD',
    direction: 'long',
    entry_price: '',
    exit_price: '',
    initial_stop_loss: '',
    stop_loss: '',
    take_profit: '',
    size: '',
    pnl: '',
    entry_time: new Date().toISOString(),
    exit_time: null,
    reason: '',
    tags: '',
    shot_main: null,
    shot_sub: null
  };
}

function newTrade() {
  S.draft = blank();
  S.files = {};
  S.slot = 'main';
  S.stopHistory = [];
  S.tab = 'form';

  render();
  window.scrollTo(0, 0);
}

function editTrade(id) {
  const trade = S.trades.find(t => t.id === id);

  if (!trade) {
    alert('找不到这笔交易');
    return;
  }

  S.draft = { ...trade };
  S.files = {};
  S.slot = 'main';
  S.stopHistory = [];
  S.tab = 'form';

  render();
  window.scrollTo(0, 0);
}

function isOpenTrade(d) {
  return !!d && !d.exit_time && d.pnl == null;
}

function brokerOptions(d) {
  if (d.platform !== 'MT5') return '';

  return `
    <div>
      <label>经纪商</label>
      <select id="f_broker">
        <option value="">未指定</option>
        <option value="TMGM" ${d.broker === 'TMGM' ? 'selected' : ''}>
          TMGM
        </option>
      </select>
    </div>
  `;
}

function formHTML() {
  const d = S.draft;
  const v = x => d[x] ?? '';

  const editing = !!d.id;
  const open = isOpenTrade(d);

  const c = calculateTrade(d);

  const autoInfo = c && c.instrument
    ? `
      <div style="font-size:12px;color:var(--mute);margin-top:8px">
        自动计算规格：${esc(c.instrument.symbol)}
        · 合约大小 ${fmt(c.instrument.contractSize, 2)}
        · 最小手数 ${fmt(c.instrument.minLot, 2)}
        · 账户货币 USD
      </div>
    `
    : '';

  return `
    <h2>${editing ? '编辑交易' : '新增交易'}</h2>

    <div class="card">
      <div class="row">
        <div>
          <label>平台</label>
          <select id="f_platform">
            ${PLATFORMS.map(p => `
              <option value="${p}" ${d.platform === p ? 'selected' : ''}>
                ${p}
              </option>
            `).join('')}
          </select>
        </div>

        ${brokerOptions(d)}

        <div>
          <label>品种</label>
          <input id="f_symbol" list="syms"
            value="${esc(d.symbol)}">

          <datalist id="syms">
            ${SYMBOLS.map(s => `<option value="${s}">`).join('')}
          </datalist>
        </div>
      </div>

      <div class="row">
        <div>
          <label>方向</label>
          <select id="f_direction">
            <option value="long" ${d.direction === 'long' ? 'selected' : ''}>
              做多
            </option>
            <option value="short" ${d.direction === 'short' ? 'selected' : ''}>
              做空
            </option>
          </select>
        </div>

        <div>
          <label>${d.platform === 'MT5' && d.broker === 'TMGM'
            ? '交易手数（Lots）'
            : '仓位 / 数量'}</label>

          <input id="f_size" type="number" step="any"
            value="${esc(v('size'))}">
        </div>
      </div>

      <div class="row">
        <div>
          <label>进场点位</label>
          <input id="f_entry_price" type="number" step="any"
            value="${esc(v('entry_price'))}">
        </div>

        <div>
          <label>离场点位</label>
          <input id="f_exit_price" type="number" step="any"
            value="${esc(v('exit_price'))}">
        </div>
      </div>

      <div class="row">
        <div>
          <label>${editing ? '开仓初始止损（不可直接修改）' : '开仓初始止损'}</label>

          <input
            id="f_initial_stop_loss"
            type="number"
            step="any"
            value="${esc(v('initial_stop_loss'))}"
            ${editing ? 'readonly' : ''}
          >
        </div>

        <div>
          <label>${editing ? '当前 / 最终止损' : '当前止损'}</label>

          <input
            id="f_stop_loss_display"
            type="number"
            step="any"
            value="${esc(v('stop_loss'))}"
            ${editing ? 'readonly' : ''}
          >
        </div>
      </div>

      <div class="row">
        <div>
          <label>预设止盈（可选）</label>
          <input id="f_take_profit" type="number" step="any"
            value="${esc(v('take_profit'))}">
        </div>

        <div>
          <label>盈亏金额（含手续费，亏损填负数）</label>
          <input id="f_pnl" type="number" step="any"
            value="${esc(v('pnl'))}">
        </div>
      </div>

      ${autoInfo}

      <div class="row">
        <div>
          <label>入场时间</label>
          <input id="f_entry_time" type="datetime-local"
            value="${toLocal(d.entry_time)}">
        </div>

        <div>
          <label>离场时间</label>
          <input id="f_exit_time" type="datetime-local"
            value="${toLocal(d.exit_time)}">
        </div>
      </div>

      <label>入场理由</label>
      <textarea id="f_reason">${esc(d.reason)}</textarea>

      <label>标签（逗号分隔，如：突破,回调）</label>
      <input id="f_tags" value="${esc(d.tags)}">

      <label>截图（点选后可直接 Ctrl+V 粘贴）</label>

      <div class="shots">
        <div>
          <div class="slot ${S.slot === 'main' ? 'active' : ''}"
            id="slot_main" onclick="pick('main')">
            主周期<br>点击选择 / 粘贴
          </div>
        </div>

        <div>
          <div class="slot ${S.slot === 'sub' ? 'active' : ''}"
            id="slot_sub" onclick="pick('sub')">
            次周期<br>点击选择 / 粘贴
          </div>
        </div>
      </div>

      <input type="file" id="file_in" accept="image/*" hidden>

      <div class="row" style="margin-top:14px">
        <button class="ghost" onclick="go('list')">取消</button>
        <button onclick="saveTrade()">保存</button>
      </div>

      ${editing
        ? '<button class="danger" style="margin-top:10px" onclick="delTrade()">删除这笔交易</button>'
        : ''}

      <div class="err" id="formerr"></div>
    </div>

    ${editing ? stopMoveHTML(d, open) : ''}
  `;
}

// ---------- 移动止损 ----------

function stopMoveHTML(d, open) {
  return `
    <div class="card">
      <h3>止损移动记录</h3>

      <div style="font-size:13px;color:var(--mute)">
        初始止损：${fmt(d.initial_stop_loss, 4)}
        <br>
        当前止损：${fmt(d.stop_loss, 4)}
      </div>

      ${open ? `
        <div class="divider"></div>

        <label>新的止损价格</label>
        <input id="f_new_stop" type="number" step="any">

        <label>移动时间（默认当前时间，可修改）</label>
        <input id="f_stop_time" type="datetime-local"
          value="${localNow()}">

        <label>移动原因（可选）</label>
        <input id="f_stop_reason"
          placeholder="例如：移动到保本位、保护利润">

        <button style="margin-top:12px"
          onclick="moveStopLoss()">保存止损移动</button>
      ` : `
        <div style="font-size:13px;color:var(--mute);margin-top:10px">
          这笔交易已经平仓，不能继续追加止损移动。
        </div>
      `}

      <div id="stop_history" style="margin-top:14px">
        ${stopHistoryHTML()}
      </div>
    </div>
  `;
}

function stopHistoryHTML() {
  if (!S.stopHistory.length) {
    return `
      <div style="font-size:13px;color:var(--mute)">
        暂无止损移动记录。
      </div>
    `;
  }

  return `
    <h4>历史变化</h4>

    ${S.stopHistory.map(h => `
      <div style="border-top:1px solid var(--border);padding:10px 0">
        <div>
          ${fmt(h.old_stop_loss, 4)}
          → <b>${fmt(h.new_stop_loss, 4)}</b>
        </div>

        <div style="font-size:12px;color:var(--mute)">
          ${new Date(h.changed_at).toLocaleString('zh-CN', {
            hour12: false
          })}
        </div>

        ${h.reason
          ? `<div style="font-size:13px">${esc(h.reason)}</div>`
          : ''}
      </div>
    `).join('')}
  `;
}

async function moveStopLoss() {
  const err = $('#formerr');

  const d = S.draft;

  if (!d || !d.id) return;

  if (!isOpenTrade(d)) {
    err.textContent = '只有持仓中的交易才能移动止损';
    return;
  }

  const newStop = num($('#f_new_stop').value);
  const changedAt = fromLocal($('#f_stop_time').value);
  const reason = $('#f_stop_reason').value.trim();

  if (newStop == null) {
    err.textContent = '请输入有效的新止损价格';
    return;
  }

  if (!changedAt) {
    err.textContent = '请输入有效的止损移动时间';
    return;
  }

  if (newStop === num(d.stop_loss)) {
    err.textContent = '新止损与当前止损相同，无需重复记录';
    return;
  }

  const { error } = await sb.rpc('record_trade_stop_change', {
    p_trade_id: d.id,
    p_new_stop_loss: newStop,
    p_changed_at: changedAt,
    p_reason: reason || null
  });

  if (error) {
    err.textContent = '止损记录失败：' + error.message;
    return;
  }

  await loadTrades();

  S.draft = {
    ...S.trades.find(t => t.id === d.id)
  };

  await loadStopHistory(d.id);

  render();
}

// ---------- 截图 ----------

function pick(slot) {
  S.slot = slot;

  document.querySelectorAll('.slot').forEach(e => {
    e.classList.remove('active');
  });

  $('#slot_' + slot).classList.add('active');

  const inp = $('#file_in');

  inp.onchange = () => {
    if (inp.files[0]) setShot(slot, inp.files[0]);
    inp.value = '';
  };

  inp.click();
}

async function setShot(slot, file) {
  if (!file) return;

  try {
    S.files[slot] = await compress(file);
  } catch (e) {
    const err = $('#formerr');
    if (err) err.textContent = e.message;
    return;
  }

  showShot(slot, URL.createObjectURL(S.files[slot]));
}

function showShot(slot, url) {
  const el = $('#slot_' + slot);
  if (!el) return;

  el.innerHTML = `
    <img src="${url}"
      onclick="event.stopPropagation();zoom('${url}')">
  `;
}

function zoom(url) {
  const viewer = $('#viewer');
  const img = $('#viewerImg');

  if (!viewer || !img) return;

  img.src = url;
  viewer.style.display = 'flex';
}

async function loadFormShots() {
  for (const slot of ['main', 'sub']) {
    const url = await signedUrl(S.draft['shot_' + slot]);

    if (url && !S.files[slot]) {
      showShot(slot, url);
    }
  }
}

document.addEventListener('paste', e => {
  if (S.tab !== 'form') return;

  const item = [...(e.clipboardData?.items || [])]
    .find(i => i.type.startsWith('image/'));

  if (item) {
    e.preventDefault();
    setShot(S.slot, item.getAsFile());
  }
});

// ---------- 保存交易 ----------

async function saveTrade() {
  const err = $('#formerr');
  err.textContent = '';

  const g = id => {
    const el = $('#f_' + id);
    return el ? el.value : '';
  };

  const d = S.draft;

  const platform = g('platform');
  const broker = platform === 'MT5' ? g('broker') : '';

  const initialStop = num(g('initial_stop_loss'));

  const rec = {
    platform,
    broker: broker || null,

    symbol: g('symbol').trim(),
    direction: g('direction'),

    entry_price: num(g('entry_price')),
    exit_price: num(g('exit_price')),

    take_profit: num(g('take_profit')),

    size: num(g('size')),
    pnl: num(g('pnl')),

    entry_time: fromLocal(g('entry_time')) || new Date().toISOString(),
    exit_time: fromLocal(g('exit_time')),

    reason: g('reason').trim(),
    tags: g('tags').trim()
  };

  if (!rec.symbol || rec.entry_price == null) {
    err.textContent = '品种和进场点位必填';
    return;
  }

  if (!['long', 'short'].includes(rec.direction)) {
    err.textContent = '交易方向无效';
    return;
  }

  // TMGM 支持的 MT5 品种必须通过手数验证
  if (
    rec.platform === 'MT5' &&
    rec.broker === 'TMGM' &&
    ['XAUUSD', 'BTCUSD', 'ETHUSD'].includes(rec.symbol)
  ) {
    if (!window.TradeGoBrokerAdapter) {
      err.textContent = '计算模块尚未加载，请刷新网页后重试';
      return;
    }

    const check = window.TradeGoBrokerAdapter.validateLots(
      'TMGM',
      rec.symbol,
      rec.size
    );

    if (!check.valid) {
      err.textContent = check.error;
      return;
    }
  }

  // 新交易：初始止损和当前止损相同
  // 编辑旧交易：绝不自动覆盖初始止损和当前止损
  if (!d.id) {
    rec.initial_stop_loss = initialStop;
    rec.stop_loss = initialStop;
  }

  const id = d.id || crypto.randomUUID();

  try {
    for (const slot of ['main', 'sub']) {
      if (!S.files[slot]) {
        rec['shot_' + slot] = d['shot_' + slot];
        continue;
      }

      const path =
        `${S.user.id}/${id}_${slot}_${Date.now()}.jpg`;

      const up = await sb.storage
        .from('screenshots')
        .upload(path, S.files[slot], {
          contentType: 'image/jpeg'
        });

      if (up.error) throw up.error;

      if (d['shot_' + slot]) {
        await sb.storage
          .from('screenshots')
          .remove([d['shot_' + slot]]);
      }

      rec['shot_' + slot] = path;
    }

    const q = d.id
      ? sb.from('trades').update(rec).eq('id', id)
      : sb.from('trades').insert({
          ...rec,
          id
        });

    const { error } = await q;

    if (error) throw error;

    await loadTrades();

    go('list');

  } catch (e) {
    err.textContent = '保存失败：' + (e.message || e);
  }
}

// ---------- 删除交易 ----------

async function delTrade() {
  if (!confirm('确定删除这笔交易？')) return;

  const d = S.draft;

  const paths = [
    d.shot_main,
    d.shot_sub
  ].filter(Boolean);

  if (paths.length) {
    await sb.storage
      .from('screenshots')
      .remove(paths);
  }

  const { error } = await sb
    .from('trades')
    .delete()
    .eq('id', d.id);

  if (error) {
    $('#formerr').textContent = error.message;
    return;
  }

  await loadTrades();

  go('list');
}

// ---------- 启动 ----------

sb.auth.onAuthStateChange(async (_e, session) => {
  S.user = session ? session.user : null;

  if (S.user) {
    await loadTrades();
  } else {
    S.trades = [];
    S.stopHistory = [];
  }

  render();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('sw.js')
    .catch(() => {});
}
