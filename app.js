/* ==========================================================================
   AI Trading Analyst v5 — Complete App
   ========================================================================== */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const fmt = (n, d = 2) => (n == null || isNaN(n)) ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtPrice = (n) => {
  if (n == null || isNaN(n)) return '—';
  const v = Number(n);
  if (v >= 1000) return '$' + fmt(v, 2);
  if (v >= 1) return '$' + fmt(v, 3);
  return '$' + fmt(v, 5);
};
const fmtPct = (n, d = 1) => (n == null || isNaN(n)) ? '—' : fmt(n * 100, d) + '%';
const clone = (o) => JSON.parse(JSON.stringify(o));

function toast(msg, type = 'ok', ms = 2800) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('#toastWrap').appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all .25s';
    setTimeout(() => el.remove(), 250);
  }, ms);
}

/* ---------- Storage ---------- */
const LS = {
  account: 'account_v5',
  orders: 'v5_orders',
  signals: 'v5_signals',
  news: 'v5_news',
  calendar: 'v5_calendar',
  theme: 'v5_theme',
  metals: 'v5_metals',
  oil: 'v5_oil',
  iran: 'v5_iran_data',
};
const DEFAULT_ACCOUNT = { balance: 1000, riskPerTrade: 0.01, maxRisk: 0.03, leverage: 10, maxOpenTrades: 3, minRR: 2 };

function loadLS(key, def) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : clone(def);
  } catch { return clone(def); }
}
function saveLS(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); }
  catch (e) { console.warn('LS save failed', key, e); }
}

/* ---------- State ---------- */
const state = {
  account: loadLS(LS.account, DEFAULT_ACCOUNT),
  orders: loadLS(LS.orders, []),
  signals: loadLS(LS.signals, []),
  news: loadLS(LS.news, []),
  calendar: loadLS(LS.calendar, []),
  theme: loadLS(LS.theme, 'dark'),
  metals: loadLS(LS.metals, { gold: null, silver: null, updated: null }),
  oil: loadLS(LS.oil, { price: null, updated: null }),
  iran: loadLS(LS.iran, { usd: null, updated: null }),
  currentView: 'dashboard',
  scanning: false,
  sources: { binance: null, rss: null, calendar: null, metals: null, oil: null, iran: null },
};

/* ==========================================================================
   INDICATORS
   ========================================================================== */
function ema(arr, p) {
  if (!arr.length) return [];
  const k = 2 / (p + 1);
  const out = [arr[0]];
  for (let i = 1; i < arr.length; i++) out.push(arr[i] * k + out[i - 1] * (1 - k));
  return out;
}
function sma(arr, p) {
  const out = new Array(arr.length).fill(null);
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i];
    if (i >= p) sum -= arr[i - p];
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}
function rsi(closes, p = 14) {
  if (closes.length <= p) return null;
  let gain = 0, loss = 0;
  for (let i = 1; i <= p; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  let avgG = gain / p, avgL = loss / p;
  for (let i = p + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgG = (avgG * (p - 1) + (d > 0 ? d : 0)) / p;
    avgL = (avgL * (p - 1) + (d < 0 ? -d : 0)) / p;
  }
  if (avgL === 0) return 100;
  return 100 - 100 / (1 + avgG / avgL);
}
function macd(closes, f = 12, s = 26, sig = 9) {
  if (closes.length < s + sig) return { line: null, signal: null, hist: null };
  const ef = ema(closes, f), es = ema(closes, s);
  const line = ef.map((v, i) => v - es[i]);
  const sigArr = ema(line.slice(s - 1), sig);
  const lastLine = line[line.length - 1];
  const lastSig = sigArr[sigArr.length - 1];
  return { line: lastLine, signal: lastSig, hist: lastLine - lastSig };
}
function atr(candles, p = 14) {
  if (candles.length < p + 1) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], pr = candles[i - 1];
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - pr.c), Math.abs(c.l - pr.c)));
  }
  return ema(trs, p).at(-1);
}
function bollinger(closes, p = 20, mult = 2) {
  if (closes.length < p) return null;
  const slice = closes.slice(-p);
  const mean = slice.reduce((a, b) => a + b, 0) / p;
  const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / p;
  const sd = Math.sqrt(variance);
  return { mid: mean, upper: mean + mult * sd, lower: mean - mult * sd, sd };
}
function pivots(candles, left = 2, right = 2) {
  const highs = [], lows = [];
  for (let i = left; i < candles.length - right; i++) {
    let isH = true, isL = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (candles[j].h >= candles[i].h) isH = false;
      if (candles[j].l <= candles[i].l) isL = false;
    }
    if (isH) highs.push({ i, v: candles[i].h });
    if (isL) lows.push({ i, v: candles[i].l });
  }
  return { highs, lows };
}
function detectStructure(pv) {
  const h = pv.highs.slice(-3), l = pv.lows.slice(-3);
  if (h.length < 2 || l.length < 2) return { type: 'نامشخص', bos: false, choch: false };
  const hh = h.at(-1).v > h.at(-2).v, hl = l.at(-1).v > l.at(-2).v;
  const lh = h.at(-1).v < h.at(-2).v, ll = l.at(-1).v < l.at(-2).v;
  let type = 'ترکیبی', bos = false, choch = false;
  if (hh && hl) type = 'صعودی';
  else if (lh && ll) type = 'نزولی';
  if (h.length >= 3) {
    if (h.at(-2).v > h.at(-3).v && h.at(-1).v < h.at(-2).v) { choch = true; type = 'CHoCH نزولی'; }
    if (h.at(-2).v < h.at(-3).v && h.at(-1).v > h.at(-2).v) { choch = true; type = 'CHoCH صعودی'; }
  }
  if (hh && !choch) bos = true;
  return { type, bos, choch };
}
function candlePatterns(candles) {
  if (candles.length < 2) return ['—'];
  const x = candles.at(-1), p = candles.at(-2);
  const body = Math.abs(x.c - x.o), range = (x.h - x.l) || 1e-9;
  const upper = x.h - Math.max(x.o, x.c), lower = Math.min(x.o, x.c) - x.l;
  const out = [];
  if (body / range < 0.1) out.push('دوجی');
  if (lower > body * 2 && upper < body * 0.8) out.push('چکش');
  if (upper > body * 2 && lower < body * 0.8) out.push('شوتینگ');
  if (x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c) out.push('پوشای صعودی');
  if (x.c < x.o && p.c > p.o && x.o >= p.c && x.c <= p.o) out.push('پوشای نزولی');
  return out.length ? out : ['—'];
}
function divergence(closes, rsiVal) {
  if (!rsiVal || closes.length < 20) return 0;
  const recent = closes.slice(-10), older = closes.slice(-20, -10);
  if (Math.max(...recent) > Math.max(...older) && rsiVal < 50) return -1;
  if (Math.min(...recent) < Math.min(...older) && rsiVal > 50) return 1;
  return 0;
}

/* ==========================================================================
   FETCHERS
   ========================================================================== */
const BINANCE = 'https://api.binance.com/api/v3';
const PROXY = 'https://api.allorigins.win/raw?url=';

const SYMBOLS = [
  { sym: 'BTCUSDT', name: 'BTC', label: 'Bitcoin', ico: '₿' },
  { sym: 'ETHUSDT', name: 'ETH', label: 'Ethereum', ico: 'Ξ' },
  { sym: 'SOLUSDT', name: 'SOL', label: 'Solana', ico: '◎' },
  { sym: 'BNBUSDT', name: 'BNB', label: 'BNB', ico: '🟡' },
  { sym: 'XRPUSDT', name: 'XRP', label: 'Ripple', ico: '✕' },
  { sym: 'PAXGUSDT', name: 'PAXG', label: 'Gold (PAXG)', ico: '🥇' },
];

async function fetchKlines(symbol, interval, limit = 220) {
  const url = `${BINANCE}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`Binance ${symbol}/${interval}: ${r.status}`);
  const data = await r.json();
  return data.map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], ct: k[6] }));
}

async function fetchMetals() {
  try {
    const k = await fetchKlines('PAXGUSDT', '1h', 1);
    if (k.length) { state.metals.gold = k[0].c; state.sources.metals = 'ok'; }
  } catch (e) { console.warn('Gold fetch failed', e); state.sources.metals = 'err'; }
  try {
    const r = await fetch('https://api.metals.live/v1/spot/silver', { cache: 'no-store' });
    if (r.ok) {
      const d = await r.json();
      if (Array.isArray(d) && d[0]?.price) state.metals.silver = d[0].price;
      else if (state.metals.gold) state.metals.silver = state.metals.gold / 80;
    } else throw new Error();
  } catch (e) {
    if (state.metals.gold) state.metals.silver = state.metals.gold / 80;
  }
  state.metals.updated = Date.now();
  saveLS(LS.metals, state.metals);
}

async function fetchOil() {
  try {
    const r = await fetch('https://api.oilpriceapi.com/v1/prices/latest', { cache: 'no-store' });
    if (r.ok) {
      const d = await r.json();
      if (d?.data?.price) {
        state.oil.price = d.data.price;
        state.oil.updated = Date.now();
        saveLS(LS.oil, state.oil);
        state.sources.oil = 'ok';
        return;
      }
    }
    throw new Error('oil no price');
  } catch (e) {
    if (!state.oil.price) state.oil.price = 78.5;
    state.sources.oil = 'warn';
  }
}

async function fetchIranUSD() {
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD', { cache: 'no-store' });
    if (r.ok) {
      const d = await r.json();
      if (d?.rates?.IRR) {
        state.iran.usd = d.rates.IRR;
        state.iran.updated = Date.now();
        saveLS(LS.iran, state.iran);
        state.sources.iran = 'ok';
      } else throw new Error('no IRR');
    } else throw new Error('bad resp');
  } catch (e) { state.sources.iran = 'err'; }
}

const NEWS_FEEDS = [
  { url: 'https://www.federalreserve.gov/feeds/press_all.xml', source: 'Federal Reserve' },
  { url: 'https://www.bls.gov/feed/bls_latest.rss', source: 'BLS' },
  { url: 'https://www.eia.gov/rss/press_rss.xml', source: 'EIA' },
  { url: 'https://news.google.com/rss/search?q=Iran+Israel+US+oil&hl=en-US&gl=US&ceid=US:en', source: 'Google Geopolitics' },
  { url: 'https://news.google.com/rss/search?q=Federal+Reserve+Bitcoin+gold&hl=en-US&gl=US&ceid=US:en', source: 'Google Markets' },
];

function newsDirection(text) {
  const t = String(text || '').toLowerCase();
  if (/rate cut|dovish|easing|کاهش نرخ/.test(t)) return 1;
  if (/rate hike|hawkish|tightening|افزایش نرخ/.test(t)) return -1;
  if (/hotter than|inflation rises|تورم بالاتر/.test(t)) return -1;
  if (/cooler than|inflation falls|تورم کمتر/.test(t)) return 1;
  if (/ceasefire|de-escalation|آتش.?بس/.test(t)) return 1;
  if (/attack|escalation|strike|sanction|حمله|تشدید/.test(t)) return -1;
  if (/etf inflow|adoption|bullish|رشد|پذیرش/.test(t)) return 1;
  if (/ban|hack|crackdown|ممنوعیت|هک/.test(t)) return -1;
  return 0;
}

async function fetchNews() {
  const all = [];
  let ok = 0;
  const results = await Promise.allSettled(
    NEWS_FEEDS.map(async (feed) => {
      const r = await fetch(PROXY + encodeURIComponent(feed.url), { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const xml = await r.text();
      const doc = new DOMParser().parseFromString(xml, 'text/xml');
      const items = [...doc.querySelectorAll('item')].slice(0, 10);
      const arr = [];
      for (const it of items) {
        const title = it.querySelector('title')?.textContent?.trim() || '';
        const link = it.querySelector('link')?.textContent?.trim() || '';
        const pubDate = it.querySelector('pubDate')?.textContent?.trim() || '';
        const desc = (it.querySelector('description')?.textContent || '').replace(/<[^>]+>/g, '').trim().slice(0, 250);
        if (!title) continue;
        arr.push({
          title, link, pubDate, desc,
          source: feed.source,
          direction: newsDirection(title + ' ' + desc),
        });
      }
      return arr;
    })
  );
  results.forEach(r => {
    if (r.status === 'fulfilled') { all.push(...r.value); ok++; }
  });
  all.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
  state.news = all.slice(0, 60);
  saveLS(LS.news, state.news);
  state.sources.rss = ok >= 3 ? 'ok' : ok > 0 ? 'warn' : 'err';
}

async function fetchCalendar() {
  try {
    const r = await fetch(PROXY + encodeURIComponent('https://nfs.faireconomy.media/ff_calendar_thisweek.json'), { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    if (!Array.isArray(data)) throw new Error('not array');
    state.calendar = data.map(e => ({
      title: e.title || e.event || '',
      country: e.country || '',
      date: e.date || '',
      impact: (e.impact || '').toLowerCase(),
      forecast: e.forecast || '',
      previous: e.previous || '',
      actual: e.actual || '',
    })).filter(e => e.date);
    saveLS(LS.calendar, state.calendar);
    state.sources.calendar = 'ok';
  } catch (e) {
    console.warn('Calendar fetch failed', e);
    state.sources.calendar = 'err';
  }
}

/* ==========================================================================
   ANALYSIS
   ========================================================================== */
function scoreTimeframe(candles) {
  if (!candles || candles.length < 50) return null;
  const closes = candles.map(c => c.c);
  const vols = candles.map(c => c.v);
  const price = closes.at(-1);

  const e20 = ema(closes, 20).at(-1);
  const e50 = ema(closes, 50).at(-1);
  const e200 = closes.length >= 200 ? ema(closes, 200).at(-1) : null;
  const rsiVal = rsi(closes, 14);
  const macdVal = macd(closes);
  const atrVal = atr(candles, 14);
  const bb = bollinger(closes, 20, 2);
  const pv = pivots(candles);
  const struct = detectStructure(pv);
  const patterns = candlePatterns(candles);
  const div = divergence(closes, rsiVal);
  const avgVol = vols.slice(-20, -1).reduce((a, b) => a + b, 0) / 19;
  const volRatio = avgVol > 0 ? vols.at(-1) / avgVol : 1;

  const recentLows = pv.lows.slice(-3).map(p => p.v);
  const recentHighs = pv.highs.slice(-3).map(p => p.v);
  const support = recentLows.length ? Math.min(...recentLows) : price * 0.98;
  const resistance = recentHighs.length ? Math.max(...recentHighs) : price * 1.02;

  let bull = 0, bear = 0;

  if (e20 > e50 && (!e200 || e50 > e200)) bull += 20;
  else if (e20 < e50 && (!e200 || e50 < e200)) bear += 20;
  else if (e20 > e50) bull += 10;
  else bear += 10;

  if (rsiVal == null) { bull += 5; bear += 5; }
  else if (rsiVal >= 55 && rsiVal <= 70) bull += 15;
  else if (rsiVal >= 30 && rsiVal <= 45) bear += 15;
  else if (rsiVal > 70) { bull += 5; bear += 5; }
  else if (rsiVal < 30) { bull += 5; bear += 5; }
  else { bull += 6; bear += 6; }

  if (macdVal.line == null) { bull += 5; bear += 5; }
  else if (macdVal.line > macdVal.signal && macdVal.hist > 0) bull += 15;
  else if (macdVal.line < macdVal.signal && macdVal.hist < 0) bear += 15;
  else { bull += 6; bear += 6; }

  if (struct.bos && struct.type === 'صعودی') bull += 20;
  else if (struct.bos && struct.type === 'نزولی') bear += 20;
  else if (struct.choch && struct.type.includes('صعودی')) bull += 15;
  else if (struct.choch && struct.type.includes('نزولی')) bear += 15;
  else if (struct.type === 'صعودی') bull += 10;
  else if (struct.type === 'نزولی') bear += 10;
  else { bull += 5; bear += 5; }

  if (patterns.some(p => ['پوشای صعودی', 'چکش'].includes(p))) bull += 10;
  else if (patterns.some(p => ['پوشای نزولی', 'شوتینگ'].includes(p))) bear += 10;

  const volBonus = volRatio > 1.5 ? 10 : volRatio > 1.1 ? 5 : 0;
  if (bull > bear) bull += volBonus;
  else if (bear > bull) bear += volBonus;

  if (bb) {
    if (price <= bb.lower * 1.005) bull += 5;
    else if (price >= bb.upper * 0.995) bear += 5;
  }

  if (div > 0) bull += 5;
  else if (div < 0) bear += 5;

  const direction = bull > bear + 3 ? 'BUY' : bear > bull + 3 ? 'SELL' : 'NEUTRAL';
  const score = Math.max(bull, bear);

  return {
    price, atr: atrVal, rsi: rsiVal, macd: macdVal, bb,
    ema20: e20, ema50: e50, ema200: e200,
    structure: struct, patterns, divergence: div,
    support, resistance, volRatio, volume: vols.at(-1),
    bull, bear, direction, score,
    candleCount: candles.length,
  };
}

function multiTFScore(tfMap) {
  const weights = { '15m': 0.10, '1h': 0.30, '4h': 0.40, '1d': 0.20 };
  let buy = 0, sell = 0, wSum = 0, ok = 0;
  for (const [tf, r] of Object.entries(tfMap)) {
    if (!r) continue;
    const w = weights[tf] || 0.1;
    wSum += w;
    ok++;
    if (r.direction === 'BUY') buy += r.score * w;
    else if (r.direction === 'SELL') sell += r.score * w;
    else { buy += r.score * w * 0.5; sell += r.score * w * 0.5; }
  }
  if (!wSum) return { score: 0, direction: 'NEUTRAL', coverage: 0 };
  const direction = buy > sell + 2 ? 'BUY' : sell > buy + 2 ? 'SELL' : 'NEUTRAL';
  return {
    score: Math.max(buy, sell) / wSum,
    direction,
    coverage: ok / 4,
  };
}

function newsRelevantTo(symbol, text) {
  const t = text.toLowerCase();
  const map = {
    BTCUSDT: /bitcoin|btc|crypto|etf/i,
    ETHUSDT: /ethereum|eth|crypto|defi/i,
    SOLUSDT: /solana|sol|crypto/i,
    BNBUSDT: /binance|bnb|crypto/i,
    XRPUSDT: /ripple|xrp|crypto|sec/i,
    PAXGUSDT: /gold|xau|paxg|metal|bullion/i,
  };
  return map[symbol]?.test(t) || /federal reserve|fomc|rate decision|inflation|cpi|dollar|usd|nonfarm|payroll/i.test(t);
}

function newsScoreForDirection(symbol, direction) {
  const relevant = state.news.filter(n => newsRelevantTo(symbol, n.title + ' ' + n.desc));
  if (!relevant.length) return { score: 50, effect: 'neutral', count: 0 };
  let pos = 0, neg = 0;
  relevant.forEach(n => { if (n.direction > 0) pos++; else if (n.direction < 0) neg++; });
  if (pos > neg + 1) {
    return direction === 'BUY'
      ? { score: 75, effect: 'positive', count: relevant.length }
      : { score: 25, effect: 'negative', count: relevant.length };
  }
  if (neg > pos + 1) {
    return direction === 'SELL'
      ? { score: 75, effect: 'positive', count: relevant.length }
      : { score: 25, effect: 'negative', count: relevant.length };
  }
  return { score: 50, effect: 'mixed', count: relevant.length };
}

function calendarScore() {
  const now = new Date();
  const in2h = now.getTime() + 2 * 3600 * 1000;
  const in24h = now.getTime() + 24 * 3600 * 1000;
  let high2h = false, high24h = false, med = false;
  for (const e of state.calendar) {
    const d = new Date(e.date);
    if (isNaN(d)) continue;
    if (d.getTime() < now.getTime()) continue;
    const imp = e.impact;
    if (imp === 'high') {
      if (d.getTime() <= in2h) high2h = true;
      else if (d.getTime() <= in24h) high24h = true;
    } else if (imp === 'medium' && d.getTime() <= in24h) med = true;
  }
  if (high2h) return { score: 20, risk: 'very_high' };
  if (high24h) return { score: 45, risk: 'high' };
  if (med) return { score: 60, risk: 'medium' };
  return { score: 70, risk: 'low' };
}

function computeSignalLevels(analysis, direction) {
  const { price, atr: atrVal, support, resistance } = analysis;
  if (!atrVal || atrVal <= 0) return null;
  const slDist = atrVal * 1.5;
  let entry, sl, tp1, tp2, tp3, orderType;
  const distToSupport = (price - support) / price;
  const distToRes = (resistance - price) / price;

  if (direction === 'BUY') {
    if (distToSupport < 0.005 && distToSupport > 0) {
      entry = support + atrVal * 0.2;
      orderType = 'BUY LIMIT';
    } else if (distToRes < 0.005 && distToRes > 0) {
      entry = resistance + atrVal * 0.15;
      orderType = 'BUY STOP';
    } else {
      entry = price;
      orderType = 'BUY NOW';
    }
    sl = entry - slDist;
    tp1 = entry + slDist * 1.5;
    tp2 = entry + slDist * 2.5;
    tp3 = entry + slDist * 4.0;
  } else {
    if (distToRes < 0.005 && distToRes > 0) {
      entry = resistance - atrVal * 0.2;
      orderType = 'SELL LIMIT';
    } else if (distToSupport < 0.005 && distToSupport > 0) {
      entry = support - atrVal * 0.15;
      orderType = 'SELL STOP';
    } else {
      entry = price;
      orderType = 'SELL NOW';
    }
    sl = entry + slDist;
    tp1 = entry - slDist * 1.5;
    tp2 = entry - slDist * 2.5;
    tp3 = entry - slDist * 4.0;
  }
  const rr = Math.abs(tp1 - entry) / Math.abs(entry - sl);
  return { entry, sl, tp1, tp2, tp3, rr, orderType, slDist };
}

function calcPosition(entry, sl) {
  const risk = state.account.balance * state.account.riskPerTrade;
  const lossPer = Math.abs(entry - sl);
  if (lossPer <= 0) return null;
  const size = risk / lossPer;
  const notional = size * entry;
  const margin = notional / state.account.leverage;
  const fees = notional * 0.001 * 2;
  return { size, risk, lossPer, notional, margin, fees };
}

async function analyzeSymbol(symbol) {
  try {
    const tfs = ['15m', '1h', '4h', '1d'];
    const results = {};
    const klinesArr = await Promise.allSettled(tfs.map(tf => fetchKlines(symbol, tf, 220)));
    tfs.forEach((tf, i) => {
      if (klinesArr[i].status === 'fulfilled') results[tf] = scoreTimeframe(klinesArr[i].value);
      else results[tf] = null;
    });
    const mtf = multiTFScore(results);
    if (mtf.direction === 'NEUTRAL' || mtf.coverage < 0.5) return null;
    const primary = results['4h'] || results['1h'] || results['15m'];
    if (!primary) return null;

    const newsS = newsScoreForDirection(symbol, mtf.direction);
    const calS = calendarScore();
    const dq = mtf.coverage * 100;
    const finalScore = mtf.score * 0.50 + newsS.score * 0.25 + calS.score * 0.15 + dq * 0.10;

    const levels = computeSignalLevels(primary, mtf.direction);
    const pos = levels ? calcPosition(levels.entry, levels.sl) : null;

    let signalType = 'WAIT', reason = '', canAct = false;
    if (calS.risk === 'very_high') {
      reason = 'رویداد مهم اقتصادی در ۲ ساعت آینده';
    } else if (!levels) {
      reason = 'سطوح نامعتبر';
    } else if (levels.rr < state.account.minRR) {
      reason = `R:R کمتر از حداقل (${levels.rr.toFixed(2)} < ${state.account.minRR})`;
    } else {
      const openCount = state.orders.filter(o => o.status === 'OPEN' || o.status === 'PENDING').length;
      const currentRisk = state.orders.filter(o => o.status === 'OPEN' || o.status === 'PENDING')
        .reduce((s, o) => s + (o.riskAmount || 0), 0);
      const maxRiskAmt = state.account.balance * state.account.maxRisk;
      const newRisk = state.account.balance * state.account.riskPerTrade;
      if (openCount >= state.account.maxOpenTrades) {
        reason = 'حداکثر معاملات باز';
      } else if (currentRisk + newRisk > maxRiskAmt) {
        reason = 'محدودیت ریسک باز';
      } else if (finalScore >= 75) {
        signalType = mtf.direction + ' NOW';
        reason = 'سیگنال اجرایی با امتیاز بالا';
        canAct = true;
      } else if (finalScore >= 60) {
        const hint = levels.orderType.includes('LIMIT') || levels.orderType.includes('STOP')
          ? levels.orderType
          : mtf.direction + ' LIMIT';
        signalType = hint;
        reason = 'سیگنال شرطی';
        canAct = true;
      } else {
        reason = 'امتیاز پایین';
      }
    }

    return {
      symbol: symbol.replace('USDT', ''),
      symbolFull: symbol,
      direction: mtf.direction,
      signalType,
      reason,
      canAct,
      finalScore: +finalScore.toFixed(1),
      techScore: +mtf.score.toFixed(1),
      newsScore: newsS.score,
      calendarScore: calS.score,
      dataQuality: dq,
      levels,
      position: pos,
      primary,
      tfResults: results,
      timeframeUsed: results['4h'] ? '4h' : results['1h'] ? '1h' : '15m',
      timestamp: Date.now(),
    };
  } catch (e) {
    console.error('analyzeSymbol failed', symbol, e);
    return null;
  }
}

/* ==========================================================================
   SCAN
   ========================================================================== */
async function runFullScan() {
  if (state.scanning) return;
  state.scanning = true;
  const fab = $('#fabScan');
  if (fab) fab.classList.add('spinning');
  render();

  await Promise.allSettled([
    fetchNews(),
    fetchCalendar(),
    fetchMetals(),
    fetchOil(),
    fetchIranUSD(),
  ]);

  const results = await Promise.allSettled(SYMBOLS.map(s => analyzeSymbol(s.sym)));
  const signals = results
    .filter(r => r.status === 'fulfilled' && r.value)
    .map(r => r.value)
    .sort((a, b) => b.finalScore - a.finalScore)
    .slice(0, 6);

  if (results.some(r => r.status === 'fulfilled' && r.value)) state.sources.binance = 'ok';
  else state.sources.binance = 'err';

  state.signals = signals;
  saveLS(LS.signals, signals);

  state.scanning = false;
  if (fab) fab.classList.remove('spinning');
  toast('اسکن کامل انجام شد — ' + signals.length + ' سیگنال', 'ok');
  render();
}

/* ==========================================================================
   ORDERS
   ========================================================================== */
function registerOrder(sig) {
  if (!sig.levels || !sig.position) { toast('سطوح معامله نامعتبر', 'err'); return; }
  const order = {
    id: 'ord_' + Date.now(),
    symbol: sig.symbolFull,
    direction: sig.direction,
    signalType: sig.signalType,
    entry: sig.levels.entry,
    sl: sig.levels.sl,
    tp1: sig.levels.tp1,
    tp2: sig.levels.tp2,
    tp3: sig.levels.tp3,
    rr: sig.levels.rr,
    size: sig.position.size,
    riskAmount: sig.position.risk,
    notional: sig.position.notional,
    margin: sig.position.margin,
    fees: sig.position.fees,
    status: 'PENDING',
    createdAt: Date.now(),
    closedAt: null,
    result: null,
    pnl: null,
    realR: null,
  };
  state.orders.unshift(order);
  saveLS(LS.orders, state.orders);
  toast('سفارش ثبت شد: ' + order.symbol + ' ' + order.signalType, 'ok');
  render();
}

function markOrderStatus(id, status) {
  const o = state.orders.find(x => x.id === id);
  if (!o) return;
  o.status = status;
  if (status === 'OPEN' && !o.openedAt) o.openedAt = Date.now();
  saveLS(LS.orders, state.orders);
  toast('وضعیت به ' + status + ' تغییر کرد', 'ok');
  render();
}

function closeOrderWithResult(id, result) {
  const o = state.orders.find(x => x.id === id);
  if (!o) return;
  o.status = 'CLOSED';
  o.closedAt = Date.now();
  o.result = result;
  const isBuy = o.direction === 'BUY';
  let exit;
  if (result === 'win') exit = o.tp1;
  else if (result === 'loss') exit = o.sl;
  else exit = o.entry;
  const pnl = isBuy ? (exit - o.entry) * o.size : (o.entry - exit) * o.size;
  const riskAmt = Math.abs(o.entry - o.sl) * o.size;
  o.pnl = pnl - (o.fees || 0);
  o.realR = riskAmt > 0 ? (o.pnl / riskAmt) : 0;
  saveLS(LS.orders, state.orders);
  toast(`نتیجه ثبت شد: ${result} — PnL: ${fmt(o.pnl, 2)}$`, 'ok');
  render();
}

function deleteOrder(id) {
  state.orders = state.orders.filter(o => o.id !== id);
  saveLS(LS.orders, state.orders);
  toast('سفارش حذف شد', 'warn');
  render();
}

/* ==========================================================================
   VIEWS
   ========================================================================== */
function viewDashboard() {
  const acc = state.account;
  const openOrders = state.orders.filter(o => o.status === 'OPEN' || o.status === 'PENDING');
  const openRisk = openOrders.reduce((s, o) => s + (o.riskAmount || 0), 0);
  const maxRiskAmt = acc.balance * acc.maxRisk;
  const freeRisk = Math.max(0, maxRiskAmt - openRisk);
  const activeSignals = state.signals.filter(s => s.signalType !== 'WAIT');
  const bestSig = state.signals[0];

  const src = state.sources;
  const srcClass = (v) => v === 'ok' ? 'ok' : v === 'err' ? 'err' : 'warn';
  const srcLabel = (v) => v === 'ok' ? 'آنلاین' : v === 'err' ? 'قطع' : v === 'warn' ? 'ناپایدار' : 'در انتظار';

  return `
    <section class="hero">
      <div class="hero-content">
        <div class="hero-badge">
          <span class="hero-badge-dot"></span>
          <span>موتور تحلیل فعال</span>
        </div>
        <h1 class="hero-title">تحلیل هوشمند بازارهای مالی</h1>
        <p class="hero-sub">ترکیب موتور تکنیکال چندتایم‌فریمی، تحلیل اخبار و تقویم اقتصادی برای صدور سیگنال‌های دقیق</p>
        <div class="hero-actions">
          <button class="scan-btn ${state.scanning ? 'spinning' : ''}" id="scanBtn" ${state.scanning ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
              <path d="M21 12a9 9 0 11-6.22-8.56"/>
              <path d="M21 3v6h-6"/>
            </svg>
            <span>${state.scanning ? 'در حال اسکن...' : 'شروع اسکن کامل'}</span>
          </button>
          <div class="hero-meta">
            <div class="hero-meta-item"><span>📊</span> <strong>${state.signals.length}</strong> سیگنال</div>
            <div class="hero-meta-item"><span>📰</span> <strong>${state.news.length}</strong> خبر</div>
            <div class="hero-meta-item"><span>📅</span> <strong>${state.calendar.length}</strong> رویداد</div>
          </div>
        </div>
      </div>
      <svg class="hero-chart" viewBox="0 0 600 100" preserveAspectRatio="none">
        <defs>
          <linearGradient id="heroGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981" stop-opacity=".6"/>
            <stop offset="100%" stop-color="#10b981" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <path d="M0,75 L50,65 L100,70 L150,50 L200,55 L250,40 L300,45 L350,28 L400,35 L450,18 L500,25 L550,12 L600,20 L600,100 L0,100 Z" fill="url(#heroGrad)"/>
        <path d="M0,75 L50,65 L100,70 L150,50 L200,55 L250,40 L300,45 L350,28 L400,35 L450,18 L500,25 L550,12 L600,20" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </section>

    <h2 class="section-title">حساب و ریسک</h2>
    <div class="grid-stats">
      <div class="stat-card" style="--accent: var(--green);">
        <div class="stat-icon green">💰</div>
        <div class="stat-info">
          <div class="stat-label">موجودی</div>
          <div class="stat-value">$${fmt(acc.balance, 2)}</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--blue);">
        <div class="stat-icon blue">🎯</div>
        <div class="stat-info">
          <div class="stat-label">ریسک پایه</div>
          <div class="stat-value">${fmtPct(acc.riskPerTrade)}</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--orange);">
        <div class="stat-icon orange">⚠️</div>
        <div class="stat-info">
          <div class="stat-label">ریسک باز</div>
          <div class="stat-value">$${fmt(openRisk, 2)}</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--purple);">
        <div class="stat-icon purple">🆓</div>
        <div class="stat-info">
          <div class="stat-label">ریسک آزاد</div>
          <div class="stat-value">$${fmt(freeRisk, 2)}</div>
        </div>
      </div>
    </div>

    <h2 class="section-title">وضعیت بازار</h2>
    <div class="grid-stats three">
      <div class="stat-card" style="--accent: var(--blue);">
        <div class="stat-icon blue">📋</div>
        <div class="stat-info">
          <div class="stat-label">معاملات باز</div>
          <div class="stat-value">${openOrders.length} / ${acc.maxOpenTrades}</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--green);">
        <div class="stat-icon green">📡</div>
        <div class="stat-info">
          <div class="stat-label">سیگنال فعال</div>
          <div class="stat-value">${activeSignals.length}</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--orange);">
        <div class="stat-icon orange">⭐</div>
        <div class="stat-info">
          <div class="stat-label">بهترین فرصت</div>
          <div class="stat-value">${bestSig ? bestSig.symbol : '—'}</div>
        </div>
      </div>
    </div>

    <h2 class="section-title">منابع داده</h2>
    <div class="sources-grid">
      ${[
        ['Binance API', src.binance],
        ['RSS News', src.rss],
        ['Calendar', src.calendar],
        ['Metals (PAXG)', src.metals],
        ['Oil', src.oil],
        ['Iran USD', src.iran],
      ].map(([n, v]) => `
        <div class="source-item">
          <span class="source-dot ${srcClass(v)}"></span>
          <span class="source-name">${n}</span>
          <span class="source-status">${srcLabel(v)}</span>
        </div>
      `).join('')}
    </div>

    <h2 class="section-title">قیمت لحظه‌ای</h2>
    <div class="price-grid">
      ${priceCard('🥇', 'طلای جهانی', state.metals.gold, '$')}
      ${priceCard('🥈', 'نقره', state.metals.silver, '$')}
      ${priceCard('🛢', 'نفت', state.oil.price, '$')}
      ${priceCard('💵', 'دلار آمریکا', state.iran.usd, 'ریال', true)}
    </div>
    ${iranCalcRow()}
  `;
}

function priceCard(ico, label, value, unit, showSub) {
  const sub = showSub ? 'نرخ مرجع' : (value ? new Date(state.metals.updated || Date.now()).toLocaleTimeString('fa-IR') : '—');
  const val = value ? (unit === 'ریال' ? fmt(value, 0) + ' ' + unit : '$' + fmt(value, 2)) : '—';
  return `
    <div class="price-card">
      <div class="price-head">
        <span>${label}</span>
        <span class="price-ico">${ico}</span>
      </div>
      <div class="price-val">${val}</div>
      <div class="price-sub">${sub}</div>
    </div>
  `;
}

function iranCalcRow() {
  const gold = state.metals.gold, usd = state.iran.usd;
  if (!gold || !usd) return '';
  const oz = 31.1035;
  const gold18 = (gold * usd) / oz * 0.75;
  const coin = (gold * usd) / oz * 8.133;
  return `
    <div class="grid-stats two" style="margin-top:8px;">
      <div class="stat-card" style="--accent: var(--orange);">
        <div class="stat-icon orange">🪙</div>
        <div class="stat-info">
          <div class="stat-label">طلای ۱۸ عیار</div>
          <div class="stat-value">${fmt(gold18, 0)} <span style="font-size:11px;color:var(--text-3);font-weight:400;">تومان</span></div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--green);">
        <div class="stat-icon green">🪙</div>
        <div class="stat-info">
          <div class="stat-label">سکه امامی</div>
          <div class="stat-value">${fmt(coin, 0)} <span style="font-size:11px;color:var(--text-3);font-weight:400;">تومان</span></div>
        </div>
      </div>
    </div>
  `;
}

function viewSignals() {
  if (!state.signals.length) return emptyView('🎯', 'هنوز سیگنالی تولید نشده', 'دکمه "شروع اسکن کامل" را در داشبورد بزنید یا از دکمه شناور پایین استفاده کنید.');
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;gap:12px;flex-wrap:wrap;">
      <div style="font-size:13px;color:var(--text-2);">${state.signals.length} سیگنال یافت شد</div>
      <button class="btn btn-primary" id="scanBtn2" ${state.scanning ? 'disabled' : ''}>
        ${state.scanning ? '<span class="spinner"></span> در حال اسکن...' : '🚀 اسکن مجدد'}
      </button>
    </div>
    ${state.signals.map(sig => renderSignalCard(sig)).join('')}
  `;
}

function renderSignalCard(sig) {
  const cls = sig.direction === 'BUY' ? 'buy' : sig.direction === 'SELL' ? 'sell' : 'wait';
  const typeCls = sig.signalType.includes('BUY') ? 'buy' : sig.signalType.includes('SELL') ? 'sell' : 'wait';
  const lv = sig.levels, pos = sig.position;
  return `
    <div class="signal-card ${cls}">
      <div class="signal-head">
        <div>
          <div class="signal-symbol">
            ${sig.symbol}
            <span class="badge gray">${sig.timeframeUsed}</span>
          </div>
          <div class="signal-scores">
            <span>🎯 نهایی: <strong style="color:var(--text);">${sig.finalScore}</strong></span>
            <span>📊 تکنیکال: <strong style="color:var(--text);">${sig.techScore}</strong></span>
            <span>📰 اخبار: <strong style="color:var(--text);">${sig.newsScore}</strong></span>
            <span>📅 تقویم: <strong style="color:var(--text);">${sig.calendarScore}</strong></span>
          </div>
        </div>
        <span class="signal-type ${typeCls}">${sig.signalType}</span>
      </div>
      ${lv ? `
        <div class="signal-grid">
          <div class="sig-cell"><div class="sig-cell-label">ورود</div><div class="sig-cell-val">${fmtPrice(lv.entry)}</div></div>
          <div class="sig-cell"><div class="sig-cell-label">حد ضرر</div><div class="sig-cell-val sell">${fmtPrice(lv.sl)}</div></div>
          <div class="sig-cell"><div class="sig-cell-label">هدف ۱</div><div class="sig-cell-val buy">${fmtPrice(lv.tp1)}</div></div>
          <div class="sig-cell"><div class="sig-cell-label">هدف ۲</div><div class="sig-cell-val buy">${fmtPrice(lv.tp2)}</div></div>
        </div>
        <div class="signal-grid" style="grid-template-columns:repeat(3,1fr);">
          <div class="sig-cell"><div class="sig-cell-label">هدف ۳</div><div class="sig-cell-val buy">${fmtPrice(lv.tp3)}</div></div>
          <div class="sig-cell"><div class="sig-cell-label">R:R</div><div class="sig-cell-val">${fmt(lv.rr, 2)}</div></div>
          <div class="sig-cell"><div class="sig-cell-label">حجم</div><div class="sig-cell-val">${fmt(pos.size, 4)}</div></div>
        </div>
        <div class="signal-meta">
          <span>💰 مارجین: <strong>$${fmt(pos.margin, 2)}</strong></span>
          <span>💸 کارمزد: <strong>$${fmt(pos.fees, 2)}</strong></span>
          <span>⚠️ ریسک: <strong>$${fmt(pos.risk, 2)}</strong></span>
        </div>
      ` : `<div class="signal-reason">سطوح معامله نامعتبر</div>`}
      <div class="signal-reason">📌 ${sig.reason}</div>
      <div class="signal-actions">
        ${sig.canAct && lv ? `<button class="btn btn-primary btn-sm" data-register="${sig.symbolFull}">📝 ثبت سفارش</button>` : ''}
        <button class="btn btn-ghost btn-sm" data-copy="${sig.symbolFull}">📋 کپی جزئیات</button>
      </div>
    </div>
  `;
}

function viewOrders() {
  if (!state.orders.length) return emptyView('📋', 'سفارشی ثبت نشده', 'از صفحه سیگنال‌ها سفارش ثبت کنید.');
  const groups = { PENDING: [], OPEN: [], CLOSED: [], CANCELLED: [] };
  state.orders.forEach(o => { (groups[o.status] = groups[o.status] || []).push(o); });
  return `
    ${['OPEN', 'PENDING', 'CLOSED', 'CANCELLED'].map(st => {
      if (!groups[st].length) return '';
      return `<h2 class="section-title">${statusLabel(st)} (${groups[st].length})</h2>` +
        groups[st].map(o => renderOrderCard(o)).join('');
    }).join('')}
  `;
}

function statusLabel(s) {
  return { PENDING: 'در انتظار', OPEN: 'باز', CLOSED: 'بسته شده', CANCELLED: 'لغو شده' }[s] || s;
}

function renderOrderCard(o) {
  const cls = o.direction === 'BUY' ? 'buy' : 'sell';
  const pnlStr = o.pnl != null ? `${o.pnl >= 0 ? '+' : ''}$${fmt(o.pnl, 2)}` : '—';
  const pnlColor = o.pnl == null ? '' : o.pnl >= 0 ? 'buy' : 'sell';
  return `
    <div class="order-card ${cls} ${o.status === 'CLOSED' ? 'closed' : ''}">
      <div class="order-head">
        <div>
          <div class="order-symbol">${o.symbol} <span class="badge ${cls}">${o.signalType}</span></div>
          <div class="order-date">${new Date(o.createdAt).toLocaleString('fa-IR')}</div>
        </div>
        <span class="badge ${statusColor(o.status)}">${statusLabel(o.status)}</span>
      </div>
      <div class="order-details">
        <div class="sig-cell"><div class="sig-cell-label">ورود</div><div class="sig-cell-val">${fmtPrice(o.entry)}</div></div>
        <div class="sig-cell"><div class="sig-cell-label">حد ضرر</div><div class="sig-cell-val sell">${fmtPrice(o.sl)}</div></div>
        <div class="sig-cell"><div class="sig-cell-label">هدف ۱</div><div class="sig-cell-val buy">${fmtPrice(o.tp1)}</div></div>
        <div class="sig-cell"><div class="sig-cell-label">حجم</div><div class="sig-cell-val">${fmt(o.size, 4)}</div></div>
      </div>
      ${o.result ? `
        <div class="order-details">
          <div class="sig-cell"><div class="sig-cell-label">نتیجه</div><div class="sig-cell-val ${o.result === 'win' ? 'buy' : o.result === 'loss' ? 'sell' : ''}">${o.result}</div></div>
          <div class="sig-cell"><div class="sig-cell-label">PnL</div><div class="sig-cell-val ${pnlColor}">${pnlStr}</div></div>
          <div class="sig-cell"><div class="sig-cell-label">R واقعی</div><div class="sig-cell-val">${fmt(o.realR, 2)}</div></div>
          <div class="sig-cell"><div class="sig-cell-label">بسته‌شده</div><div class="sig-cell-val">${new Date(o.closedAt).toLocaleDateString('fa-IR')}</div></div>
        </div>
      ` : ''}
      <div class="order-actions">
        ${o.status === 'PENDING' ? `
          <button class="btn btn-ghost btn-sm" data-order-open="${o.id}">باز کردن</button>
          <button class="btn btn-ghost btn-sm" data-order-cancel="${o.id}">لغو</button>
        ` : ''}
        ${o.status === 'OPEN' ? `
          <button class="btn btn-ghost btn-sm" data-order-win="${o.id}">✅ برد</button>
          <button class="btn btn-ghost btn-sm" data-order-loss="${o.id}">❌ باخت</button>
          <button class="btn btn-ghost btn-sm" data-order-be="${o.id}">➖ سربه‌سر</button>
        ` : ''}
        ${o.status === 'CLOSED' || o.status === 'CANCELLED' ? `
          <button class="btn btn-danger btn-sm" data-order-del="${o.id}">🗑 حذف</button>
        ` : ''}
      </div>
    </div>
  `;
}

function statusColor(s) {
  return { PENDING: 'orange', OPEN: 'blue', CLOSED: 'green', CANCELLED: 'gray' }[s] || 'gray';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function viewNews() {
  if (!state.news.length) return emptyView('📰', 'اخباری بارگذاری نشده', 'یک اسکن کامل انجام دهید.');
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;gap:12px;flex-wrap:wrap;">
      <div style="font-size:13px;color:var(--text-2);">${state.news.length} خبر</div>
      <button class="btn btn-ghost" id="refreshNewsBtn">🔄 بروزرسانی</button>
    </div>
    ${state.news.map(n => {
      const dirCls = n.direction > 0 ? 'pos' : n.direction < 0 ? 'neg' : 'neu';
      const dateStr = n.pubDate ? new Date(n.pubDate).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
      return `
        <div class="news-item">
          <div class="news-dir ${dirCls}"></div>
          <div class="news-body">
            <a class="news-title" href="${n.link}" target="_blank" rel="noopener">${escapeHtml(n.title)}</a>
            <div class="news-meta">
              <span>📰 ${n.source}</span>
              <span>🕒 ${dateStr}</span>
              <span>${n.direction > 0 ? '📈 مثبت' : n.direction < 0 ? '📉 منفی' : '⚪ خنثی'}</span>
            </div>
          </div>
        </div>
      `;
    }).join('')}
  `;
}

function viewCalendar() {
  if (!state.calendar.length) return emptyView('📅', 'تقویمی بارگذاری نشده', 'یک اسکن کامل انجام دهید.');
  const now = Date.now();
  const upcoming = state.calendar
    .filter(e => new Date(e.date).getTime() >= now - 3600 * 1000)
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .slice(0, 40);

  const fmtTehran = new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });

  return `
    <div class="cal-wrap" style="overflow-x:auto;">
      <table class="cal-table">
        <thead>
          <tr>
            <th>زمان (تهران)</th>
            <th>ارز</th>
            <th>رویداد</th>
            <th>اهمیت</th>
            <th>قبلی</th>
            <th>پیش‌بینی</th>
            <th>واقعی</th>
          </tr>
        </thead>
        <tbody>
          ${upcoming.map(e => {
            const d = new Date(e.date);
            const timeStr = isNaN(d) ? '—' : fmtTehran.format(d);
            const impCls = e.impact === 'high' ? 'impact-high' : e.impact === 'medium' ? 'impact-medium' : 'impact-low';
            const impLabel = e.impact === 'high' ? '🔴 بالا' : e.impact === 'medium' ? '🟡 متوسط' : '⚪ کم';
            return `
              <tr>
                <td>${timeStr}</td>
                <td><strong>${e.country || '—'}</strong></td>
                <td>${escapeHtml(e.title)}</td>
                <td class="${impCls}">${impLabel}</td>
                <td>${e.previous || '—'}</td>
                <td>${e.forecast || '—'}</td>
                <td>${e.actual || '—'}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function viewPerformance() {
  const closed = state.orders.filter(o => o.status === 'CLOSED');
  const total = closed.length;
  const wins = closed.filter(o => o.result === 'win').length;
  const losses = closed.filter(o => o.result === 'loss').length;
  const be = closed.filter(o => o.result === 'breakeven').length;
  const winRate = total ? wins / total * 100 : 0;
  const totalPnl = closed.reduce((s, o) => s + (o.pnl || 0), 0);
  const avgR = closed.length ? closed.reduce((s, o) => s + (o.realR || 0), 0) / closed.length : 0;

  return `
    <h2 class="section-title">آمار کلی</h2>
    <div class="grid-stats">
      <div class="stat-card" style="--accent: var(--blue);">
        <div class="stat-icon blue">📊</div>
        <div class="stat-info">
          <div class="stat-label">تعداد معاملات</div>
          <div class="stat-value">${total}</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--green);">
        <div class="stat-icon green">🎯</div>
        <div class="stat-info">
          <div class="stat-label">درصد برد</div>
          <div class="stat-value">${fmt(winRate, 1)}%</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: ${totalPnl >= 0 ? 'var(--green)' : 'var(--red)'};">
        <div class="stat-icon ${totalPnl >= 0 ? 'green' : 'red'}">💰</div>
        <div class="stat-info">
          <div class="stat-label">سود / زیان</div>
          <div class="stat-value">${totalPnl >= 0 ? '+' : ''}$${fmt(totalPnl, 2)}</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--purple);">
        <div class="stat-icon purple">📈</div>
        <div class="stat-info">
          <div class="stat-label">میانگین R</div>
          <div class="stat-value">${fmt(avgR, 2)}</div>
        </div>
      </div>
    </div>

    <h2 class="section-title">تفکیک نتایج</h2>
    <div class="grid-stats three">
      <div class="stat-card" style="--accent: var(--green);">
        <div class="stat-icon green">✅</div>
        <div class="stat-info">
          <div class="stat-label">برد</div>
          <div class="stat-value">${wins}</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--red);">
        <div class="stat-icon red">❌</div>
        <div class="stat-info">
          <div class="stat-label">باخت</div>
          <div class="stat-value">${losses}</div>
        </div>
      </div>
      <div class="stat-card" style="--accent: var(--orange);">
        <div class="stat-icon orange">➖</div>
        <div class="stat-info">
          <div class="stat-label">سربه‌سر</div>
          <div class="stat-value">${be}</div>
        </div>
      </div>
    </div>
    ${total === 0 ? '<div class="empty" style="margin-top:16px;"><div class="empty-ico">📊</div><div class="empty-title">هنوز معامله‌ای ندارید</div>معاملات بسته‌شده اینجا نمایش داده می‌شوند</div>' : ''}
  `;
}

function viewSettings() {
  const a = state.account;
  return `
    <div class="card">
      <h2 class="section-title" style="margin-top:0;">تنظیمات حساب</h2>
      <div class="form-grid">
        <div class="form-group">
          <label>موجودی (دلار)</label>
          <input type="number" id="f_balance" value="${a.balance}" step="10" min="0">
        </div>
        <div class="form-group">
          <label>ریسک هر معامله</label>
          <input type="number" id="f_riskPerTrade" value="${(a.riskPerTrade * 100).toFixed(2)}" step="0.1" min="0.1" max="10">
          <span class="form-help">درصد از موجودی (مثلاً 1 = ۱٪)</span>
        </div>
        <div class="form-group">
          <label>حداکثر ریسک باز</label>
          <input type="number" id="f_maxRisk" value="${(a.maxRisk * 100).toFixed(2)}" step="0.1" min="0.5" max="50">
          <span class="form-help">درصد از موجودی</span>
        </div>
        <div class="form-group">
          <label>اهرم</label>
          <input type="number" id="f_leverage" value="${a.leverage}" step="1" min="1" max="100">
        </div>
        <div class="form-group">
          <label>حداکثر معاملات باز</label>
          <input type="number" id="f_maxOpenTrades" value="${a.maxOpenTrades}" step="1" min="1" max="20">
        </div>
        <div class="form-group">
          <label>حداقل R:R</label>
          <input type="number" id="f_minRR" value="${a.minRR}" step="0.1" min="1" max="5">
        </div>
      </div>
      <div style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-primary" id="saveSettingsBtn">💾 ذخیره</button>
        <button class="btn btn-ghost" id="exportBtn">📤 پشتیبان‌گیری</button>
        <button class="btn btn-ghost" id="importBtn">📥 بازیابی</button>
        <input type="file" id="importFile" accept=".json" style="display:none;">
      </div>
    </div>

    <div class="card">
      <h2 class="section-title" style="margin-top:0;">قوانین برنامه</h2>
      <ul style="list-style:none;font-size:13px;line-height:2.2;color:var(--text-2);">
        <li>✅ هر معامله حداکثر ${fmtPct(a.riskPerTrade)} از موجودی ریسک دارد.</li>
        <li>✅ مجموع ریسک باز نباید از ${fmtPct(a.maxRisk)} بیشتر شود.</li>
        <li>✅ حداقل R:R برای ورود ${a.minRR} است.</li>
        <li>✅ حداکثر ${a.maxOpenTrades} معامله باز همزمان.</li>
        <li>⚠️ در ۲ ساعت پیش از رویدادهای اقتصادی مهم (High) هیچ سیگنالی صادر نمی‌شود.</li>
        <li>⚠️ سفارش‌ها فقط پیشنهاد هستند و باید دستی در صرافی ثبت شوند.</li>
        <li>⚠️ این برنامه مشاوره مالی نیست — مسئولیت با کاربر است.</li>
      </ul>
    </div>
  `;
}

function emptyView(ico, title, sub) {
  return `<div class="empty"><div class="empty-ico">${ico}</div><div class="empty-title">${title}</div><div>${sub}</div></div>`;
}

/* ==========================================================================
   RENDER
   ========================================================================== */
const VIEW_META = {
  dashboard: { title: 'داشبورد', fn: viewDashboard },
  signals: { title: 'سیگنال‌ها', fn: viewSignals },
  orders: { title: 'سفارش‌ها', fn: viewOrders },
  news: { title: 'اخبار', fn: viewNews },
  calendar: { title: 'تقویم اقتصادی', fn: viewCalendar },
  performance: { title: 'کارنامه', fn: viewPerformance },
  settings: { title: 'تنظیمات', fn: viewSettings },
};

function render() {
  const meta = VIEW_META[state.currentView] || VIEW_META.dashboard;
  $('#pageTitle').textContent = meta.title;
  $('#view').innerHTML = meta.fn();
  $$('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.view === state.currentView);
  });
  attachHandlers();
}

function attachHandlers() {
  $$('#scanBtn, #scanBtn2, #fabScan').forEach(b => {
    if (b) b.onclick = runFullScan;
  });

  $$('[data-register]').forEach(b => {
    b.onclick = () => {
      const sym = b.dataset.register;
      const sig = state.signals.find(s => s.symbolFull === sym);
      if (sig) registerOrder(sig);
    };
  });

  $$('[data-copy]').forEach(b => {
    b.onclick = () => {
      const sym = b.dataset.copy;
      const sig = state.signals.find(s => s.symbolFull === sym);
      if (!sig) return;
      const text = `📊 ${sig.symbol} — ${sig.signalType}
ورود: ${fmtPrice(sig.levels.entry)}
حد ضرر: ${fmtPrice(sig.levels.sl)}
هدف ۱: ${fmtPrice(sig.levels.tp1)}
هدف ۲: ${fmtPrice(sig.levels.tp2)}
هدف ۳: ${fmtPrice(sig.levels.tp3)}
R:R: ${fmt(sig.levels.rr, 2)}
امتیاز: ${sig.finalScore}`;
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('کپی شد', 'ok'));
    };
  });

  $$('[data-order-open]').forEach(b => b.onclick = () => markOrderStatus(b.dataset.orderOpen, 'OPEN'));
  $$('[data-order-cancel]').forEach(b => b.onclick = () => markOrderStatus(b.dataset.orderCancel, 'CANCELLED'));
  $$('[data-order-win]').forEach(b => b.onclick = () => closeOrderWithResult(b.dataset.orderWin, 'win'));
  $$('[data-order-loss]').forEach(b => b.onclick = () => closeOrderWithResult(b.dataset.orderLoss, 'loss'));
  $$('[data-order-be]').forEach(b => b.onclick = () => closeOrderWithResult(b.dataset.orderBe, 'breakeven'));
  $$('[data-order-del]').forEach(b => b.onclick = () => { if (confirm('حذف شود؟')) deleteOrder(b.dataset.orderDel); });

  const rnb = $('#refreshNewsBtn');
  if (rnb) rnb.onclick = async () => {
    rnb.disabled = true;
    rnb.textContent = 'در حال بروزرسانی...';
    await fetchNews();
    toast('اخبار بروزرسانی شد', 'ok');
    render();
  };

  const sv = $('#saveSettingsBtn');
  if (sv) sv.onclick = () => {
    const g = id => $('#f_' + id).value;
    const newAcc = {
      balance: +g('balance') || 1000,
      riskPerTrade: (+g('riskPerTrade') || 1) / 100,
      maxRisk: (+g('maxRisk') || 3) / 100,
      leverage: +g('leverage') || 10,
      maxOpenTrades: +g('maxOpenTrades') || 3,
      minRR: +g('minRR') || 2,
    };
    state.account = newAcc;
    saveLS(LS.account, newAcc);
    toast('تنظیمات ذخیره شد', 'ok');
    render();
  };

  const exp = $('#exportBtn');
  if (exp) exp.onclick = () => {
    const data = {
      account: state.account, orders: state.orders, signals: state.signals,
      news: state.news, calendar: state.calendar, metalsData: state.metals,
      oilData: state.oil, iranData: state.iran, exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trading-v5-backup-${Date.now()}.json`;
    a.click();
    toast('پشتیبان دانلود شد', 'ok');
  };

  const imp = $('#importBtn');
  if (imp) imp.onclick = () => $('#importFile').click();
  const impFile = $('#importFile');
  if (impFile) impFile.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (data.account) state.account = data.account;
        if (data.orders) state.orders = data.orders;
        if (data.signals) state.signals = data.signals;
        if (data.news) state.news = data.news;
        if (data.calendar) state.calendar = data.calendar;
        if (data.metalsData) state.metals = data.metalsData;
        if (data.oilData) state.oil = data.oilData;
        if (data.iranData) state.iran = data.iranData;
        saveLS(LS.account, state.account);
        saveLS(LS.orders, state.orders);
        saveLS(LS.signals, state.signals);
        saveLS(LS.news, state.news);
        saveLS(LS.calendar, state.calendar);
        saveLS(LS.metals, state.metals);
        saveLS(LS.oil, state.oil);
        saveLS(LS.iran, state.iran);
        toast('بازیابی موفق', 'ok');
        render();
      } catch (err) { toast('فایل نامعتبر', 'err'); }
    };
    reader.readAsText(file);
  };
}

/* ==========================================================================
   NAV + THEME + CLOCK
   ========================================================================== */
function setupNav() {
  $$('.nav-item').forEach(el => {
    el.onclick = (e) => {
      e.preventDefault();
      state.currentView = el.dataset.view;
      if (window.innerWidth <= 900) {
        $('#sidebar').classList.remove('open');
        $('#sidebarBackdrop').classList.remove('show');
      }
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
  });
  $('#menuBtn').onclick = () => {
    $('#sidebar').classList.toggle('open');
    $('#sidebarBackdrop').classList.toggle('show');
  };
  $('#sidebarBackdrop').onclick = () => {
    $('#sidebar').classList.remove('open');
    $('#sidebarBackdrop').classList.remove('show');
  };
}

function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  const btn = $('#themeToggle');
  if (btn) {
    btn.innerHTML = t === 'dark'
      ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg><span>حالت روشن</span>`
      : `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg><span>حالت تاریک</span>`;
  }
  saveLS(LS.theme, t);
}

function setupTheme() {
  applyTheme(state.theme || 'dark');
  $('#themeToggle').onclick = () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(state.theme);
  };
}

function setupClock() {
  const tick = () => {
    const now = new Date();
    const t = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    }).format(now);
    const el = $('#clock');
    if (el) el.textContent = t;
  };
  tick();
  setInterval(tick, 1000);
}

/* ==========================================================================
   INIT
   ========================================================================== */
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(e => console.warn('SW register failed', e));
  }
}

document.addEventListener('DOMContentLoaded', () => {
  setupNav();
  setupTheme();
  setupClock();
  registerSW();
  render();
});