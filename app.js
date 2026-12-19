/* =========================================================
   AI Trading Analyst — v5.1 (with Iran, Silver, Oil data)
   ========================================================= */

// ---------- 1. ACCOUNT SETTINGS ----------
const DEFAULT_ACCOUNT = {
  exchange: 'LBank', balance: 145, currency: 'USDT', leverage: 1,
  riskPerTrade: 0.005, maxRiskPerTrade: 0.01, maxTotalOpenRisk: 0.02,
  maxOpenTrades: 1,
  weights: { tech: 0.50, news: 0.25, cal: 0.15, data: 0.10 },
  minScoreForExecution: 75, minScoreForConditional: 60, minRR: 2.0
};
let account = { ...DEFAULT_ACCOUNT, ...JSON.parse(localStorage.getItem('account_v5') || '{}') };
function saveAccount() { localStorage.setItem('account_v5', JSON.stringify(account)); }

// ---------- 2. ASSETS REGISTRY (with Iran, Silver, Oil) ----------
const ASSETS = [
  // Crypto
  { id: 'BTC',  symbol: 'BTCUSDT',  name: 'BTC',   market: 'crypto',    data: true,  source: 'Binance', note: '' },
  { id: 'ETH',  symbol: 'ETHUSDT',  name: 'ETH',   market: 'crypto',    data: true,  source: 'Binance', note: '' },
  { id: 'SOL',  symbol: 'SOLUSDT',  name: 'SOL',   market: 'crypto',    data: true,  source: 'Binance', note: '' },
  { id: 'BNB',  symbol: 'BNBUSDT',  name: 'BNB',   market: 'crypto',    data: true,  source: 'Binance', note: '' },
  { id: 'XRP',  symbol: 'XRPUSDT',  name: 'XRP',   market: 'crypto',    data: true,  source: 'Binance', note: '' },
  // Commodities
  { id: 'XAU',  symbol: 'PAXGUSDT', name: 'XAU (طلا جهانی)', market: 'commodity', data: true, source: 'Binance (PAXG)', note: 'پروکسی توکن طلا' },
  { id: 'XAG',  symbol: 'XAG_PROXY',name: 'XAG (نقره)', market: 'commodity', data: true, source: 'metals.live', note: 'API عمومی نقره' },
  { id: 'WTI',  symbol: 'WTI_PROXY',name: 'WTI (نفت)', market: 'commodity', data: true, source: 'Yahoo Finance', note: 'نفت خام آمریکا' },
  // Iran Market
  { id: 'IRR_USD', symbol: 'IRR_USD_PROXY', name: 'دلار آزاد', market: 'iran', data: true, source: 'tgju.org', note: 'بازار آزاد ایران' },
  { id: 'G18',  symbol: 'G18_PROXY', name: 'طلای ۱۸ عیار', market: 'iran', data: true, source: 'tgju.org', note: 'هر گرم طلای ۱۸' },
  { id: 'COIN', symbol: 'COIN_PROXY', name: 'سکه امامی', market: 'iran', data: true, source: 'tgju.org', note: 'سکه تمام' }
];

// ---------- 3. STORAGE ----------
const STORAGE = {
  ORDERS: 'v5_orders', SIGNALS: 'v5_signals',
  NEWS: 'v5_news', CAL: 'v5_calendar', SCAN: 'v5_last_scan',
  THEME: 'v5_theme', IRAN_DATA: 'v5_iran_data'
};
const load = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const loadObj = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };

// ---------- 4. THEME ----------
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem(STORAGE.THEME, t);
}
applyTheme(localStorage.getItem(STORAGE.THEME) || 'dark');

// ---------- 5. UTILS ----------
const $ = id => document.getElementById(id);
const fmt = (n, d = 5) => {
  if (!Number.isFinite(n)) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d > 0 ? 2 : 0 });
};
function escapeHTML(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ---------- 6. INDICATORS ----------
function ema(arr, p) {
  const k = 2 / (p + 1); let out = [];
  arr.forEach((v, i) => out.push(i ? v * k + out[i - 1] * (1 - k) : v));
  return out;
}
function sma(arr, p) {
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    if (i < p - 1) { out.push(null); continue; }
    let s = 0; for (let j = i - p + 1; j <= i; j++) s += arr[j];
    out.push(s / p);
  }
  return out;
}
function rsi(closes, p = 14) {
  if (closes.length <= p) return null;
  let g = 0, l = 0;
  for (let i = closes.length - p; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) g += d; else l -= d;
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
function macd(closes, f = 12, s = 26, sig = 9) {
  const ef = ema(closes, f), es = ema(closes, s);
  const line = ef.map((v, i) => v - es[i]);
  const signal = ema(line.slice(s - 1), sig);
  const hist = line[line.length - 1] - signal[signal.length - 1];
  return { line: line[line.length - 1], signal: signal[signal.length - 1], hist };
}
function atr(candles, p = 14) {
  if (candles.length < p + 1) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], p1 = candles[i - 1];
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - p1.c), Math.abs(c.l - p1.c)));
  }
  return ema(trs, p).at(-1);
}
function bollinger(closes, p = 20, mult = 2) {
  const mid = sma(closes, p).at(-1);
  if (mid === null) return null;
  const slice = closes.slice(-p);
  const mean = slice.reduce((a, b) => a + b, 0) / p;
  const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / p;
  const sd = Math.sqrt(variance);
  return { mid, upper: mid + mult * sd, lower: mid - mult * sd };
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
  if (hh && hl) type = 'صعودی (HH/HL)';
  else if (lh && ll) type = 'نزولی (LH/LL)';
  if (h.length >= 3) {
    const prevUp = h.at(-2).v > h.at(-3).v, nowDown = h.at(-1).v < h.at(-2).v;
    if (prevUp && nowDown) { choch = true; type = 'CHoCH نزولی'; }
    const prevDown = h.at(-2).v < h.at(-3).v, nowUp = h.at(-1).v > h.at(-2).v;
    if (prevDown && nowUp) { choch = true; type = 'CHoCH صعودی'; }
  }
  if (hh && !choch) bos = true;
  return { type, bos, choch };
}
function candlePatterns(candles) {
  const x = candles.at(-1), p = candles.at(-2);
  const body = Math.abs(x.c - x.o), range = (x.h - x.l) || 1e-9;
  const upper = x.h - Math.max(x.o, x.c), lower = Math.min(x.o, x.c) - x.l;
  const out = [];
  if (body / range < 0.1) out.push('دوجی');
  if (lower > body * 2 && upper < body * 0.8) out.push('چکش/پین‌بار صعودی');
  if (upper > body * 2 && lower < body * 0.8) out.push('شوتینگ‌استار/پین‌بار نزولی');
  if (x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c) out.push('پوشای صعودی');
  if (x.c < x.o && p.c > p.o && x.o >= p.c && x.c <= p.o) out.push('پوشای نزولی');
  if (x.c > x.o && body / range > 0.6) out.push('کندل صعودی قوی');
  if (x.c < x.o && body / range > 0.6) out.push('کندل نزولی قوی');
  return out.length ? out : ['الگوی کلاسیک قوی شناسایی نشد'];
}
function detectDivergence(closes) {
  if (closes.length < 30) return null;
  const lastC = closes.at(-1), prevLowC = Math.min(...closes.slice(-30, -10));
  const lastR = rsi(closes), prevLowR = rsi(closes.slice(-30, -10));
  if (lastR !== null && prevLowR !== null && lastC < prevLowC && lastR > prevLowR + 3) return 'واگرایی مثبت (bullish)';
  const prevHighC = Math.max(...closes.slice(-30, -10));
  const prevHighR = rsi(closes.slice(-30, -10));
  if (lastR !== null && prevHighR !== null && lastC > prevHighC && lastR < prevHighR - 3) return 'واگرایی منفی (bearish)';
  return null;
}

// ---------- 7. TECHNICAL SCORING ----------
function analyzeTF(candles, tf) {
  if (!candles || candles.length < 60) return null;
  const closes = candles.map(x => x.c);
  const last = candles.at(-1);
  const e20 = ema(closes, 20).at(-1);
  const e50 = ema(closes, 50).at(-1);
  const e200 = closes.length >= 200 ? ema(closes, 200).at(-1) : null;
  const r = rsi(closes);
  const m = macd(closes);
  const a = atr(candles);
  const bb = bollinger(closes);
  const pv = pivots(candles);
  const structure = detectStructure(pv);
  const patterns = candlePatterns(candles);
  const div = detectDivergence(closes);
  const volAvg = candles.slice(-21, -1).reduce((s, x) => s + x.v, 0) / 20;
  const volRatio = volAvg ? last.v / volAvg : 1;
  const support = pv.lows.length ? Math.min(...pv.lows.slice(-3).map(x => x.v)) : Math.min(...closes.slice(-20).map(x => x.l));
  const resistance = pv.highs.length ? Math.max(...pv.highs.slice(-3).map(x => x.v)) : Math.max(...closes.slice(-20).map(x => x.h));

  let score = 0, dir = 0, reasons = [];

  if (e200) {
    if (last.c > e20 && e20 > e50 && e50 > e200) { score += 15; dir += 1; reasons.push('EMA صعودی کامل'); }
    else if (last.c < e20 && e20 < e50 && e50 < e200) { score += 15; dir -= 1; reasons.push('EMA نزولی کامل'); }
    else if (last.c > e20 && e20 > e50) { score += 8; dir += 0.5; reasons.push('EMA کوتاه‌مدت صعودی'); }
    else if (last.c < e20 && e20 < e50) { score += 8; dir -= 0.5; reasons.push('EMA کوتاه‌مدت نزولی'); }
  } else {
    if (last.c > e20 && e20 > e50) { score += 12; dir += 1; reasons.push('EMA صعودی'); }
    else if (last.c < e20 && e20 < e50) { score += 12; dir -= 1; reasons.push('EMA نزولی'); }
  }

  if (r !== null) {
    if (r > 55 && r < 70) { score += 10; dir += 0.5; reasons.push(`RSI=${r.toFixed(1)} صعودی`); }
    else if (r < 45 && r > 30) { score += 10; dir -= 0.5; reasons.push(`RSI=${r.toFixed(1)} نزولی`); }
    else if (r >= 70) { score += 4; reasons.push(`RSI=${r.toFixed(1)} اشباع خرید`); }
    else if (r <= 30) { score += 4; reasons.push(`RSI=${r.toFixed(1)} اشباع فروش`); }
  }

  if (m.hist > 0 && m.line > m.signal) { score += 10; dir += 0.5; reasons.push('MACD صعودی'); }
  else if (m.hist < 0 && m.line < m.signal) { score += 10; dir -= 0.5; reasons.push('MACD نزولی'); }

  if (structure.bos && structure.type.includes('صعودی')) { score += 15; dir += 1; reasons.push('BOS صعودی'); }
  else if (structure.bos && structure.type.includes('نزولی')) { score += 15; dir -= 1; reasons.push('BOS نزولی'); }
  else if (structure.choch) { score += 12; reasons.push('CHoCH: ' + structure.type); dir += structure.type.includes('صعودی') ? 0.8 : -0.8; }
  else if (structure.type.includes('صعودی')) { score += 8; dir += 0.5; }
  else if (structure.type.includes('نزولی')) { score += 8; dir -= 0.5; }

  const bullishP = patterns.some(p => p.includes('پوشای صعودی') || p.includes('چکش') || p.includes('صعودی قوی'));
  const bearishP = patterns.some(p => p.includes('پوشای نزولی') || p.includes('شوتینگ') || p.includes('نزولی قوی'));
  if (bullishP && !bearishP) { score += 10; dir += 0.5; reasons.push('الگوی کندلی: ' + patterns[0]); }
  else if (bearishP && !bullishP) { score += 10; dir -= 0.5; reasons.push('الگوی کندلی: ' + patterns[0]); }

  if (volRatio > 1.5) { score += 10; reasons.push(`حجم ${volRatio.toFixed(1)}x`); }
  else if (volRatio > 1.1) { score += 5; reasons.push(`حجم ${volRatio.toFixed(1)}x`); }

  if (bb) {
    if (last.c > bb.mid && last.c < bb.upper) { score += 5; dir += 0.3; }
    else if (last.c < bb.mid && last.c > bb.lower) { score += 5; dir -= 0.3; }
  }
  if (Math.abs(last.c - support) / last.c < 0.01) { score += 5; dir += 0.3; reasons.push('نزدیک حمایت'); }
  else if (Math.abs(last.c - resistance) / last.c < 0.01) { score += 5; dir -= 0.3; reasons.push('نزدیک مقاومت'); }

  if (div && div.includes('مثبت')) { score += 10; dir += 0.7; reasons.push(div); }
  else if (div && div.includes('منفی')) { score += 10; dir -= 0.7; reasons.push(div); }

  const bias = dir > 0.5 ? 'BUY' : dir < -0.5 ? 'SELL' : 'NEUTRAL';
  return {
    tf, price: last.c, score, dir, bias, reasons,
    e20, e50, e200, rsi: r, macd: m, atr: a, bb,
    structure: structure.type, bos: structure.bos, choch: structure.choch,
    patterns, volRatio, support, resistance, divergence: div
  };
}

async function analyzeAsset(asset) {
  const tfs = ['15m', '1h', '4h', '1d'];
  const tfWeights = { '15m': 0.10, '1h': 0.30, '4h': 0.40, '1d': 0.20 };
  const results = {};
  try {
    const fetches = await Promise.all(tfs.map(tf =>
      fetch(`https://api.binance.com/api/v3/klines?symbol=${asset.symbol}&interval=${tf}&limit=220`, { cache: 'no-store' })
        .then(r => r.ok ? r.json() : null).catch(() => null)
    ));
    for (let i = 0; i < tfs.length; i++) {
      const raw = fetches[i];
      if (!Array.isArray(raw) || raw.length < 60) { results[tfs[i]] = null; continue; }
      const candles = raw.map(x => ({ o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5], t: x[0] }));
      results[tfs[i]] = analyzeTF(candles, tfs[i]);
    }
  } catch (e) { return null; }

  let totalScore = 0, totalWeight = 0, totalDir = 0;
  const allReasons = [];
  for (const tf of tfs) {
    const r = results[tf];
    if (!r) continue;
    totalScore += r.score * tfWeights[tf];
    totalWeight += tfWeights[tf];
    totalDir += r.dir * tfWeights[tf];
    allReasons.push(`[${tf}] ${r.reasons.slice(0, 3).join(' | ')}`);
  }
  if (totalWeight === 0) return null;
  const bias = totalDir > 0.4 ? 'BUY' : totalDir < -0.4 ? 'SELL' : 'NEUTRAL';
  const primary = results['1h'] || results['4h'] || results['1d'];
  return {
    asset, results, normalizedScore: totalScore / totalWeight, dir: totalDir, bias,
    reasons: allReasons,
    price: primary.price, atr: primary.atr,
    support: primary.support, resistance: primary.resistance, rsi: primary.rsi
  };
}

// ---------- 8. NEWS & CALENDAR ----------
const NEWS_FEEDS = [
  { name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
  { name: 'BLS', url: 'https://www.bls.gov/feed/bls_latest.rss' },
  { name: 'EIA', url: 'https://www.eia.gov/rss/press_rss.xml' },
  { name: 'Google Geopolitics', url: 'https://news.google.com/rss/search?q=Iran+Israel+US+oil+geopolitics&hl=en-US&gl=US&ceid=US:en' },
  { name: 'Google Markets', url: 'https://news.google.com/rss/search?q=Federal+Reserve+Bitcoin+gold+markets&hl=en-US&gl=US&ceid=US:en' }
];
const CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';

let latestNews = [], latestNewsAt = 0;
let latestCalendar = [], latestCalendarAt = 0;

function cleanText(s) { const d = document.createElement('div'); d.innerHTML = s || ''; return (d.textContent || '').trim(); }
function parseRSS(xml, feed) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) throw Error('RSS invalid');
  return [...doc.querySelectorAll('item, entry')].slice(0, 15).map(it => ({
    title: cleanText(it.querySelector('title')?.textContent),
    link: it.querySelector('link')?.textContent || it.querySelector('link')?.getAttribute('href') || '',
    date: it.querySelector('pubDate')?.textContent || it.querySelector('updated')?.textContent || '',
    source: feed.name, feed: feed.name
  })).filter(x => x.title);
}

async function loadNews() {
  const all = [], failed = [];
  for (const feed of NEWS_FEEDS) {
    try {
      const r = await fetch('https://api.allorigins.win/raw?url=' + encodeURIComponent(feed.url), { cache: 'no-store' });
      if (!r.ok) throw 0;
      const items = parseRSS(await r.text(), feed);
      if (!items.length) throw 0;
      all.push(...items);
    } catch { failed.push(feed.name); }
  }
  all.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  latestNews = [...new Map(all.map(x => [x.title, x])).values()].slice(0, 40);
  latestNewsAt = Date.now();
  save(STORAGE.NEWS, { at: latestNewsAt, items: latestNews });
  return { count: latestNews.length, failed };
}

async function loadCalendar() {
  try {
    const r = await fetch('https://api.allorigins.win/raw?url=' + encodeURIComponent(CALENDAR_URL), { cache: 'no-store' });
    if (!r.ok) throw 0;
    const data = await r.json();
    if (!Array.isArray(data)) throw 0;
    latestCalendar = data.map(x => ({
      date: x.date, country: x.country || '—', title: x.title || '—',
      impact: x.impact || 'نامشخص', previous: x.previous ?? '—',
      forecast: x.forecast ?? '—', actual: x.actual ?? '—'
    })).filter(x => x.date && !isNaN(new Date(x.date).getTime()))
      .sort((a, b) => new Date(a.date) - new Date(b.date));
    latestCalendarAt = Date.now();
    save(STORAGE.CAL, { at: latestCalendarAt, items: latestCalendar });
    return { count: latestCalendar.length };
  } catch (e) { return { count: 0, error: e.message }; }
}

function newsDirection(text) {
  const t = String(text || '').toLowerCase();
  if (/rate cut|cuts rates|dovish|easing|کاهش نرخ|سیاست انبساطی/.test(t)) return 1;
  if (/rate hike|hikes rates|hawkish|tightening|افزایش نرخ|سیاست انقباضی/.test(t)) return -1;
  if (/hotter than|higher than forecast|inflation rises|تورم بالاتر/.test(t)) return -1;
  if (/cooler than|below forecast|inflation falls|تورم کمتر/.test(t)) return 1;
  if (/ceasefire|de-escalation|آتش.?بس|کاهش تنش/.test(t)) return 1;
  if (/attack|escalation|strike|sanction|حمله|تشدید تنش/.test(t)) return -1;
  if (/etf inflow|adoption|bullish|partnership|رشد|پذیرش/.test(t)) return 1;
  if (/ban|hack|crackdown|sec lawsuit|ممنوعیت|هک/.test(t)) return -1;
  return 0;
}

function relevantNews(item, assetId) {
  const t = ((item.title || '') + ' ' + (item.source || '')).toLowerCase();
  const common = /federal reserve|fomc|fed |interest rate|cpi|ppi|pce|inflation|payroll|nfp|unemployment|dollar|iran|israel|geopolit|sanction|فدرال رزرو|تورم|ایران|اسرائیل/.test(t);
  if (['BTC', 'ETH', 'SOL', 'BNB', 'XRP'].includes(assetId)) return common || /bitcoin|ethereum|crypto|sec|etf|بیت.?کوین|رمزارز/.test(t);
  if (assetId === 'XAU' || assetId === 'G18') return common || /gold|bullion|طلا/.test(t);
  if (assetId === 'XAG') return common || /silver|نقره/.test(t);
  if (assetId === 'WTI') return /oil|crude|opec|eia|نفت|اوپک/.test(t) || common;
  if (['IRR_USD', 'COIN'].includes(assetId)) return /iran|iranian|تحریم|ایران|دلار|ریال/.test(t) || common;
  return common;
}

function eventRelevant(ev, assetId) {
  const t = ((ev.title || '') + ' ' + (ev.country || '')).toLowerCase();
  const usd = /united states|\bus\b|usd|federal|cpi|ppi|pce|payroll|employment|interest rate|fed|آمریکا|تورم|اشتغال|فدرال/.test(t);
  if (['BTC', 'ETH', 'SOL', 'BNB', 'XRP'].includes(assetId)) return usd || /crypto|bitcoin|رمزارز/.test(t);
  if (assetId === 'XAU' || assetId === 'G18') return usd || /gold|طلا/.test(t);
  if (assetId === 'XAG') return usd || /silver|نقره/.test(t);
  if (assetId === 'WTI') return usd || /oil|crude|نفت/.test(t);
  if (['IRR_USD', 'COIN'].includes(assetId)) return usd || /iran|ایران/.test(t);
  return usd;
}

function numericValue(v) {
  if (v === null || v === undefined || v === '—' || v === '') return null;
  const m = String(v).replace(/,/g, ' ').match(/[-+]?[0-9]*\.?[0-9]+/);
  return m ? Number(m[0]) : null;
}

function scoreNewsForAsset(assetId) {
  const now = Date.now();
  if (latestNewsAt === 0 || now - latestNewsAt > 24 * 3600000) {
    return { score: 50, maxScore: 100, reasons: ['خبرخوان تازه نیست'], confidence: 20, effect: 'نامشخص' };
  }
  const fresh = latestNews.filter(x => relevantNews(x, assetId))
    .filter(x => { const d = new Date(x.date || 0).getTime(); return !isFinite(d) || (now - d < 72 * 3600000 && now - d > -3600000); })
    .slice(0, 15);
  if (!fresh.length) return { score: 50, maxScore: 100, reasons: ['خبر مرتبطی یافت نشد'], confidence: 30, effect: 'خنثی' };
  let pos = 0, neg = 0;
  fresh.forEach(x => { const d = newsDirection(x.title); if (d > 0) pos++; else if (d < 0) neg++; });
  let score = 50, effect = 'خنثی', confidence = 40;
  const reasons = [`${fresh.length} تیتر مرتبط بررسی شد`];
  if (pos > neg + 1) { score = 75; effect = 'مثبت'; confidence = Math.min(75, 45 + pos * 5); reasons.push(`${pos} مثبت در برابر ${neg} منفی`); }
  else if (neg > pos + 1) { score = 25; effect = 'منفی'; confidence = Math.min(75, 45 + neg * 5); reasons.push(`${neg} منفی در برابر ${pos} مثبت`); }
  else if (pos >= 2 && neg >= 2) { score = 50; effect = 'متناقض'; confidence = 35; reasons.push('اخبار متناقض'); }
  return { score, maxScore: 100, reasons, confidence, effect };
}

function scoreCalendarForAsset(assetId) {
  const now = Date.now();
  if (latestCalendarAt === 0 || now - latestCalendarAt > 24 * 3600000) {
    return { score: 50, maxScore: 100, reasons: ['تقویم تازه نیست'], risk: 'نامشخص', imminent: false };
  }
  const upcoming = latestCalendar.map(ev => ({ ...ev, ms: new Date(ev.date).getTime() }))
    .filter(ev => isFinite(ev.ms) && ev.ms >= now && ev.ms <= now + 24 * 3600000 && eventRelevant(ev, assetId));
  const high = upcoming.filter(ev => String(ev.impact).toLowerCase() === 'high' || /زیاد|بالا/.test(String(ev.impact)));
  const imminent = high.filter(ev => ev.ms - now <= 2 * 3600000);
  const reasons = [];
  let score = 70, risk = 'پایین';
  if (imminent.length) { score = 20; risk = 'بسیار بالا'; reasons.push(`رویداد مهم طی ۲ ساعت: ${imminent.map(x => x.title).slice(0, 2).join('، ')}`); }
  else if (high.length) { score = 45; risk = 'بالا'; reasons.push(`${high.length} رویداد مهم در ۲۴ ساعت`); }
  else if (upcoming.length) { score = 60; risk = 'متوسط'; reasons.push(`${upcoming.length} رویداد متوسط`); }
  else reasons.push('رویداد مهمی در ۲۴ ساعت نیست');
  return { score, maxScore: 100, reasons, risk, imminent: imminent.length > 0, upcoming: upcoming.length };
}

function scoreDataQuality(asset) {
  if (!asset.data) return { score: 0, maxScore: 100, reasons: ['داده در دسترس نیست'], quality: 'فاقد داده' };
  return { score: 85, maxScore: 100, reasons: [asset.source + ' — قابل اعتماد'], quality: 'معتبر' };
}

// ---------- 9. IRAN, SILVER, OIL DATA FETCHERS ----------
let iranData = { USD: null, G18: null, COIN: null, at: 0 };
let silverData = { price: null, candles: null, at: 0 };
let oilData = { price: null, candles: null, at: 0 };

// Iran market: scrape tgju.org via allorigins proxy
async function fetchIranMarket() {
  try {
    const url = 'https://www.tgju.org/';
    const proxy = 'https://api.allorigins.win/raw?url=' + encodeURIComponent(url);
    const r = await fetch(proxy, { cache: 'no-store' });
    if (!r.ok) throw 0;
    const html = await r.text();

    // Parse prices from HTML - tgju uses specific data attributes
    const extract = (key) => {
      // Try multiple patterns - tgju structure varies
      const patterns = [
        new RegExp(`data-symbol="${key}"[^>]*>.*?<td[^>]*class="price"[^>]*>([0-9,]+)`, 'is'),
        new RegExp(`"${key}".*?"price":([0-9.]+)`, 'i'),
        new RegExp(`id="price-${key}"[^>]*>([0-9,]+)`, 'i')
      ];
      for (const p of patterns) {
        const m = html.match(p);
        if (m) return Number(m[1].replace(/,/g, ''));
      }
      return null;
    };

    // Alternative: parse from JSON-LD or table rows
    const parseTable = () => {
      const out = { USD: null, G18: null, COIN: null };
      // Look for price patterns near known symbols
      const usdMatch = html.match(/price_usd[^>]*>([0-9,]+)/i) || html.match(/"usd".*?"price":([0-9.]+)/i);
      const g18Match = html.match(/price_gold18[^>]*>([0-9,]+)/i) || html.match(/"gold18".*?"price":([0-9.]+)/i);
      const coinMatch = html.match(/price_coin[^>]*>([0-9,]+)/i) || html.match(/"coin".*?"price":([0-9.]+)/i);
      if (usdMatch) out.USD = Number(usdMatch[1].replace(/,/g, ''));
      if (g18Match) out.G18 = Number(g18Match[1].replace(/,/g, ''));
      if (coinMatch) out.COIN = Number(coinMatch[1].replace(/,/g, ''));
      return out;
    };

    const data = parseTable();
    iranData = { ...data, at: Date.now() };
    save(STORAGE.IRAN_DATA, iranData);
    return iranData;
  } catch (e) {
    console.warn('Iran market fetch failed:', e);
    return iranData;
  }
}

// Silver: metals.live API (free, no CORS, JSON)
async function fetchSilver() {
  try {
    const r = await fetch('https://api.metals.live/v1/spot/silver', { cache: 'no-store' });
    if (!r.ok) throw 0;
    const data = await r.json();
    // Format: [{price: 30.5, ...}]
    const price = Array.isArray(data) && data[0]?.price ? data[0].price : null;
    if (price) {
      silverData = { price, at: Date.now(), candles: null };
    }
    return silverData;
  } catch (e) {
    console.warn('Silver fetch failed:', e);
    return silverData;
  }
}

// Oil: Yahoo Finance via allorigins
async function fetchOil() {
  try {
    const url = 'https://query1.finance.yahoo.com/v8/finance/chart/CL=F?interval=1d&range=1mo';
    const proxy = 'https://api.allorigins.win/raw?url=' + encodeURIComponent(url);
    const r = await fetch(proxy, { cache: 'no-store' });
    if (!r.ok) throw 0;
    const data = await r.json();
    const result = data?.chart?.result?.[0];
    if (!result) throw 0;
    const price = result.meta?.regularMarketPrice;
    const timestamps = result.timestamp || [];
    const quotes = result.indicators?.quote?.[0] || {};
    const candles = [];
    for (let i = 0; i < timestamps.length; i++) {
      if (quotes.open?.[i] != null && quotes.close?.[i] != null) {
        candles.push({
          t: timestamps[i] * 1000,
          o: quotes.open[i], h: quotes.high[i], l: quotes.low[i],
          c: quotes.close[i], v: quotes.volume?.[i] || 0
        });
      }
    }
    oilData = { price, candles, at: Date.now() };
    return oilData;
  } catch (e) {
    console.warn('Oil fetch failed:', e);
    return oilData;
  }
}

// ---------- 10. SIGNAL GENERATION ----------
function computeSignalLevels(analysis, direction) {
  const { price, atr: atrVal, support, resistance } = analysis;
  if (!atrVal || atrVal <= 0) return null;
  const slDistance = atrVal * 1.5;
  let entry, sl, tp1, tp2, tp3, orderType;
  if (direction === 'BUY') {
    const distToSupport = (price - support) / price;
    const distToResistance = (resistance - price) / price;
    if (distToSupport < 0.005 && distToSupport > 0) { entry = support + atrVal * 0.2; orderType = 'BUY LIMIT'; }
    else if (distToResistance < 0.005 && distToResistance > 0) { entry = resistance + atrVal * 0.1; orderType = 'BUY STOP'; }
    else { entry = price; orderType = 'BUY NOW'; }
    sl = entry - slDistance;
    tp1 = entry + slDistance * 1.5; tp2 = entry + slDistance * 2.5; tp3 = entry + slDistance * 4.0;
  } else {
    const distToResistance = (resistance - price) / price;
    const distToSupport = (price - support) / price;
    if (distToResistance < 0.005 && distToResistance > 0) { entry = resistance - atrVal * 0.2; orderType = 'SELL LIMIT'; }
    else if (distToSupport < 0.005 && distToSupport > 0) { entry = support - atrVal * 0.1; orderType = 'SELL STOP'; }
    else { entry = price; orderType = 'SELL NOW'; }
    sl = entry + slDistance;
    tp1 = entry - slDistance * 1.5; tp2 = entry - slDistance * 2.5; tp3 = entry - slDistance * 4.0;
  }
  const rr = Math.abs(tp1 - entry) / Math.abs(entry - sl);
  return { entry, sl, tp1, tp2, tp3, rr, orderType, slDistance };
}

function calculatePositionSize(entry, sl) {
  const riskAmount = account.balance * account.riskPerTrade;
  const lossPerUnit = Math.abs(entry - sl);
  if (lossPerUnit <= 0) return null;
  const size = riskAmount / lossPerUnit;
  const notional = size * entry;
  const margin = notional / account.leverage;
  const feeRate = 0.001;
  const fees = notional * feeRate * 2;
  return { size, riskAmount, lossPerUnit, notional, margin, fees };
}

function buildSignal(analysis, newsScore, calScore, dataScore) {
  const w = account.weights;
  const weighted = analysis.normalizedScore * w.tech + newsScore.score * w.news + calScore.score * w.cal + dataScore.score * w.data;
  const maxWeighted = 100 * w.tech + 100 * w.news + 100 * w.cal + 100 * w.data;
  const percent = (weighted / maxWeighted) * 100;

  let finalDir = analysis.dir;
  if (newsScore.effect === 'مثبت') finalDir += 0.3;
  else if (newsScore.effect === 'منفی') finalDir -= 0.3;
  if (calScore.imminent) finalDir *= 0.3;
  if (newsScore.effect === 'متناقض') finalDir *= 0.6;

  const direction = finalDir > 0.3 ? 'BUY' : finalDir < -0.3 ? 'SELL' : null;

  let decision = 'WAIT', reason = '';
  if (calScore.imminent) { decision = 'WAIT'; reason = `رویداد مهم نزدیک — ورود پرریسک است`; }
  else if (!direction) { decision = 'WAIT'; reason = 'جهت بازار مشخص نیست'; }
  else if (percent >= account.minScoreForExecution) { decision = direction; reason = `امتیاز ${percent.toFixed(1)} ≥ ${account.minScoreForExecution}`; }
  else if (percent >= account.minScoreForConditional) { decision = direction; reason = `امتیاز ${percent.toFixed(1)} — ورود شرطی`; }
  else { decision = 'WAIT'; reason = `امتیاز ${percent.toFixed(1)} زیر آستانه`; }

  if (decision === 'WAIT') {
    return {
      asset: analysis.asset, decision: 'WAIT', score: percent,
      direction: direction || 'خنثی', reason,
      newsEffect: newsScore.effect, calRisk: calScore.risk,
      technicalBias: analysis.bias,
      allReasons: { tech: analysis.reasons, news: newsScore.reasons, cal: calScore.reasons, data: dataScore.reasons }
    };
  }

  const levels = computeSignalLevels(analysis, direction);
  if (!levels) return { asset: analysis.asset, decision: 'WAIT', score: percent, reason: 'ATR نامعتبر' };

  let orderType = levels.orderType;
  if (percent < account.minScoreForExecution && (orderType === 'BUY NOW' || orderType === 'SELL NOW')) {
    orderType = direction === 'BUY' ? 'BUY LIMIT' : 'SELL LIMIT';
    if (direction === 'BUY') levels.entry = analysis.support + levels.slDistance * 0.3;
    else levels.entry = analysis.resistance - levels.slDistance * 0.3;
    levels.rr = Math.abs(levels.tp1 - levels.entry) / Math.abs(levels.entry - levels.sl);
  }

  const pos = calculatePositionSize(levels.entry, levels.sl);
  if (!pos) return { asset: analysis.asset, decision: 'WAIT', score: percent, reason: 'محاسبه حجم ممکن نیست' };

  const openRisk = computeOpenRisk();
  if (openRisk + pos.riskAmount > account.balance * account.maxTotalOpenRisk) {
    return { asset: analysis.asset, decision: 'WAIT', score: percent, reason: `ریسک باز مجاز پر شده` };
  }
  const openCount = load(STORAGE.ORDERS).filter(o => o.status === 'باز').length;
  if (openCount >= account.maxOpenTrades) {
    return { asset: analysis.asset, decision: 'WAIT', score: percent, reason: `حداکثر معاملات باز تکمیل شده` };
  }
  if (levels.rr < account.minRR) {
    return { asset: analysis.asset, decision: 'WAIT', score: percent, reason: `R:R=${levels.rr.toFixed(2)} کمتر از ${account.minRR}` };
  }

  const marketType = analysis.asset.market === 'crypto' ? 'Spot' : 'Futures';
  const invalidation = direction === 'BUY'
    ? `شکست حمایت ${fmt(levels.sl, 2)}`
    : `شکست مقاومت ${fmt(levels.sl, 2)}`;

  return {
    asset: analysis.asset, decision: orderType, score: percent,
    direction: direction === 'BUY' ? 'Long' : 'Short',
    market: marketType, side: direction,
    currentPrice: analysis.price,
    entry: levels.entry, sl: levels.sl,
    tp1: levels.tp1, tp2: levels.tp2, tp3: levels.tp3,
    rr: levels.rr, slDistance: levels.slDistance,
    size: pos.size, riskAmount: pos.riskAmount,
    riskPercent: account.riskPerTrade * 100,
    notional: pos.notional, margin: pos.margin, fees: pos.fees,
    expiry: calScore.imminent ? 'لغو تا انتشار خبر' : '2 ساعت',
    invalidation,
    technicalBias: analysis.bias,
    newsEffect: newsScore.effect, calRisk: calScore.risk,
    reason,
    allReasons: { tech: analysis.reasons, news: newsScore.reasons, cal: calScore.reasons, data: dataScore.reasons },
    createdAt: Date.now()
  };
}

let lastScanResults = [];
const sourcesStatus = {};

function computeOpenRisk() {
  return load(STORAGE.ORDERS).filter(o => o.status === 'باز' && Number.isFinite(o.riskAmount)).reduce((s, o) => s + o.riskAmount, 0);
}

async function scanAll() {
  const status = $('scanStatus');
  const btn = $('scanBtn');
  btn.disabled = true;
  status.textContent = 'در حال تازه‌سازی خبرها، تقویم، بازار ایران، نقره و نفت...';
  $('netPill').textContent = 'در حال بررسی';
  $('netPill').className = 'pill muted';

  // Parallel fetch all external data
  const [newsRes, calRes, iranRes, silverRes, oilRes] = await Promise.allSettled([
    loadNews(), loadCalendar(),
    fetchIranMarket(), fetchSilver(), fetchOil()
  ]);

  sourcesStatus.news = newsRes.status === 'fulfilled' ? 'ok' : 'fail';
  sourcesStatus.calendar = calRes.status === 'fulfilled' ? 'ok' : 'fail';
  sourcesStatus.iran = iranRes.status === 'fulfilled' && iranRes.value?.USD ? 'ok' : 'fail';
  sourcesStatus.silver = silverRes.status === 'fulfilled' && silverRes.value?.price ? 'ok' : 'fail';
  sourcesStatus.oil = oilRes.status === 'fulfilled' && oilRes.value?.price ? 'ok' : 'fail';
  renderSources();

  status.textContent = 'در حال تحلیل تکنیکال دارایی‌های کریپتو...';

  const signals = [];
  // Crypto + XAU (Binance-based)
  const binanceAssets = ASSETS.filter(a => a.data && a.symbol && !a.symbol.endsWith('_PROXY'));
  for (const asset of binanceAssets) {
    status.textContent = `تحلیل ${asset.name}...`;
    const analysis = await analyzeAsset(asset);
    if (!analysis) continue;
    const newsScore = scoreNewsForAsset(asset.id);
    const calScore = scoreCalendarForAsset(asset.id);
    const dataScore = scoreDataQuality(asset);
    signals.push(buildSignal(analysis, newsScore, calScore, dataScore));
  }

  // Add info cards for Iran, Silver, Oil (price display only - no technical signal since no candles)
  if (iranData.USD) signals.push({
    asset: ASSETS.find(a => a.id === 'IRR_USD'),
    decision: 'WAIT', score: 0,
    direction: 'اطلاعات قیمت', reason: 'بازار ایران — فقط نمایش قیمت (تحلیل تکنیکال نیازمند داده کندلی است)',
    currentPrice: iranData.USD, newsEffect: '—', calRisk: '—', technicalBias: '—',
    allReasons: { tech: ['داده کندلی در دسترس نیست'], news: ['—'], cal: ['—'], data: ['tgju.org'] }
  });
  if (iranData.G18) signals.push({
    asset: ASSETS.find(a => a.id === 'G18'),
    decision: 'WAIT', score: 0,
    direction: 'اطلاعات قیمت', reason: 'طلای ۱۸ عیار — فقط نمایش قیمت',
    currentPrice: iranData.G18, newsEffect: '—', calRisk: '—', technicalBias: '—',
    allReasons: { tech: ['داده کندلی در دسترس نیست'], news: ['—'], cal: ['—'], data: ['tgju.org'] }
  });
  if (iranData.COIN) signals.push({
    asset: ASSETS.find(a => a.id === 'COIN'),
    decision: 'WAIT', score: 0,
    direction: 'اطلاعات قیمت', reason: 'سکه امامی — فقط نمایش قیمت',
    currentPrice: iranData.COIN, newsEffect: '—', calRisk: '—', technicalBias: '—',
    allReasons: { tech: ['داده کندلی در دسترس نیست'], news: ['—'], cal: ['—'], data: ['tgju.org'] }
  });
  if (silverData.price) signals.push({
    asset: ASSETS.find(a => a.id === 'XAG'),
    decision: 'WAIT', score: 0,
    direction: 'اطلاعات قیمت', reason: `نقره جهانی — قیمت لحظه‌ای: $${fmt(silverData.price, 2)}`,
    currentPrice: silverData.price, newsEffect: '—', calRisk: '—', technicalBias: '—',
    allReasons: { tech: ['داده کندلی در دسترس نیست'], news: ['—'], cal: ['—'], data: ['metals.live'] }
  });
  if (oilData.price) signals.push({
    asset: ASSETS.find(a => a.id === 'WTI'),
    decision: 'WAIT', score: 0,
    direction: 'اطلاعات قیمت', reason: `نفت WTI — قیمت لحظه‌ای: $${fmt(oilData.price, 2)}`,
    currentPrice: oilData.price, newsEffect: '—', calRisk: '—', technicalBias: '—',
    allReasons: { tech: ['داده کندلی در دسترس نیست'], news: ['—'], cal: ['—'], data: ['Yahoo Finance'] }
  });

  lastScanResults = signals;
  save(STORAGE.SIGNALS, { at: Date.now(), signals });
  save(STORAGE.SCAN, { at: Date.now(), count: signals.length });

  renderDashboard();
  renderSignals(signals);
  renderNews();
  renderCalendar();

  const actionable = signals.filter(s => s.decision !== 'WAIT' && s.score > 0).length;
  status.textContent = `اسکن کامل شد: ${signals.length} دارایی | ${actionable} سیگنال اجرایی | ${new Date().toLocaleString('fa-IR')}`;
  $('netPill').textContent = actionable ? `${actionable} فرصت فعال` : 'داده دریافت شد';
  $('netPill').className = 'pill ' + (actionable ? 'positive' : 'muted');
  $('analysisTime').textContent = new Date().toLocaleString('fa-IR');
  btn.disabled = false;
}

// ---------- 11. UI RENDERING ----------
function renderSources() {
  const grid = $('sourcesGrid');
  if (!grid) return;
  const items = [
    { name: 'Binance (کریپتو)', key: 'binance', status: 'ok' },
    { name: 'RSS خبری', key: 'news', status: sourcesStatus.news || 'pending' },
    { name: 'تقویم اقتصادی', key: 'calendar', status: sourcesStatus.calendar || 'pending' },
    { name: 'بازار ایران (tgju)', key: 'iran', status: sourcesStatus.iran || 'pending' },
    { name: 'نقره (metals.live)', key: 'silver', status: sourcesStatus.silver || 'pending' },
    { name: 'نفت (Yahoo)', key: 'oil', status: sourcesStatus.oil || 'pending' }
  ];
  grid.innerHTML = items.map(i => `
    <div class="source-item">
      <div class="source-dot ${i.status}"></div>
      <div class="source-name">${i.name}</div>
      <div class="source-status">${i.status === 'ok' ? 'فعال' : i.status === 'fail' ? 'خطا' : 'در انتظار'}</div>
    </div>
  `).join('');
}

function renderDashboard() {
  const openRisk = computeOpenRisk();
  const freeRisk = account.balance * account.maxTotalOpenRisk - openRisk;
  const openCount = load(STORAGE.ORDERS).filter(o => o.status === 'باز').length;
  const actionable = lastScanResults.filter(s => s.decision !== 'WAIT' && s.score > 0);
  const best = actionable.sort((a, b) => b.score - a.score)[0];

  $('dBalance').textContent = fmt(account.balance, 2) + ' USDT';
  $('dBaseRisk').textContent = fmt(account.balance * account.riskPerTrade, 2) + ' USDT';
  $('dOpenRisk').textContent = fmt(openRisk, 2) + ' USDT';
  $('dFreeRisk').textContent = fmt(Math.max(0, freeRisk), 2) + ' USDT';
  $('dOpenCount').textContent = openCount + ' / ' + account.maxOpenTrades;
  $('dSignals').textContent = actionable.length;
  $('dBest').innerHTML = best
    ? `<b>${best.asset.name}</b> — ${best.decision} — امتیاز ${best.score.toFixed(1)} — ورود ${fmt(best.entry, 2)}`
    : '<span style="color:var(--text-muted)">فرصتی یافت نشد</span>';
}

function renderSignals(signals) {
  const container = $('signals');
  if (!signals.length) { container.innerHTML = '<div class="empty"><p>هیچ دارایی با داده معتبر یافت نشد.</p></div>'; return; }
  container.innerHTML = signals.map(s => renderSignalCard(s)).join('');
}

function renderSignalCard(s) {
  const isWait = s.decision === 'WAIT';
  const isInfo = !s.score || s.score === 0; // Price info card (Iran, Silver, Oil)
  const color = isWait ? 'muted' : (s.direction === 'Long' || s.side === 'BUY' ? 'positive' : 'negative');
  const decisionLabel = isWait ? 'WAIT' : s.decision;
  const dirLabel = isWait ? (s.direction || 'خنثی') : s.direction;
  const cardClass = !isWait && s.side === 'BUY' ? 'buy-signal' : !isWait && s.side === 'SELL' ? 'sell-signal' : '';

  if (isInfo || isWait) {
    return `<article class="signal ${cardClass}">
      <div class="orderhead"><h3>${escapeHTML(s.asset.name)}</h3><span class="pill ${color}">${isInfo ? 'قیمت' : 'WAIT'}</span></div>
      <div class="decision" style="color:${isInfo ? 'var(--text)' : 'var(--warning)'}">
        ${isInfo ? fmt(s.currentPrice) : 'WAIT'}
        <small style="font-size:11px;color:var(--text-muted)">| ${isInfo ? 'فقط نمایش' : 'امتیاز: ' + s.score.toFixed(1)}</small>
      </div>
      <div class="kv">
        <span>منبع داده</span><b>${escapeHTML(s.asset.source || '—')}</b>
        <span>سوگیری تکنیکال</span><b>${s.technicalBias || '—'}</b>
        <span>اثر اخبار</span><b>${s.newsEffect || '—'}</b>
        <span>ریسک تقویم</span><b>${s.calRisk || '—'}</b>
      </div>
      <p style="margin-top:8px"><b>دلیل:</b> ${escapeHTML(s.reason)}</p>
      <details style="margin-top:6px;font-size:11.5px;color:var(--text-muted)"><summary>جزئیات</summary>
        <div style="margin-top:4px"><b>تکنیکال:</b> ${(s.allReasons?.tech || []).slice(0,3).join(' | ') || '—'}</div>
        <div><b>داده:</b> ${(s.allReasons?.data || []).join(' | ') || '—'}</div>
      </details>
    </article>`;
  }

  return `<article class="signal ${cardClass}">
    <div class="orderhead"><h3>${escapeHTML(s.asset.name)}</h3><span class="pill ${color}">${decisionLabel}</span></div>
    <div class="decision" style="color:${s.side==='BUY'?'var(--accent)':'var(--danger)'}">${decisionLabel} <small style="font-size:11px;color:var(--text-muted)">| ${dirLabel} | امتیاز ${s.score.toFixed(1)}</small></div>
    <div class="kv">
      <span>بازار</span><b>${s.market}</b>
      <span>قیمت فعلی</span><b>${fmt(s.currentPrice)}</b>
      <span>نقطه ورود</span><b style="color:var(--accent)">${fmt(s.entry)}</b>
      <span>حد ضرر</span><b style="color:var(--danger)">${fmt(s.sl)}</b>
      <span>حد سود ۱</span><b>${fmt(s.tp1)}</b>
      <span>حد سود ۲</span><b>${fmt(s.tp2)}</b>
      <span>حد سود ۳</span><b>${fmt(s.tp3)}</b>
      <span>R:R</span><b>${s.rr.toFixed(2)}</b>
      <span>حجم پیشنهادی</span><b>${fmt(s.size, 5)} ${s.asset.name}</b>
      <span>ریسک (USDT)</span><b>${fmt(s.riskAmount, 2)}</b>
      <span>درصد ریسک</span><b>${s.riskPercent.toFixed(2)}%</b>
      <span>ناشنال</span><b>${fmt(s.notional, 2)} USDT</b>
      <span>مارجین</span><b>${fmt(s.margin, 2)} USDT</b>
      <span>کارمزد تقریبی</span><b>${fmt(s.fees, 3)} USDT</b>
      <span>اعتبار سفارش</span><b>${s.expiry}</b>
    </div>
    <p style="margin-top:8px"><b>دلیل ورود:</b> ${escapeHTML(s.reason)}</p>
    <p><b>شرط ابطال:</b> ${escapeHTML(s.invalidation)}</p>
    <div class="signal-actions">
      <button class="btn-primary" onclick='saveSignalAsOrder(${JSON.stringify(s).replace(/'/g, "&#39;")})'>💾 ثبت سفارش</button>
      <button class="btn-secondary" onclick='copySignal(${JSON.stringify(s).replace(/'/g, "&#39;")})'>📋 کپی</button>
    </div>
    <details style="margin-top:8px;font-size:11.5px;color:var(--text-muted)"><summary>جزئیات امتیاز</summary>
      <div style="margin-top:4px"><b>تکنیکال:</b> ${(s.allReasons?.tech || []).slice(0,4).join(' | ')}</div>
      <div><b>اخبار:</b> ${(s.allReasons?.news || []).join(' | ')}</div>
      <div><b>تقویم:</b> ${(s.allReasons?.cal || []).join(' | ')}</div>
    </details>
  </article>`;
}

window.saveSignalAsOrder = (s) => {
  const orders = load(STORAGE.ORDERS);
  const order = {
    symbol: s.asset.name, market: s.market, side: s.side === 'BUY' ? 'BUY' : 'SELL',
    orderType: s.decision, entry: s.entry, stop: s.sl,
    target1: s.tp1, target2: s.tp2, target3: s.tp3,
    quantity: s.size, riskAmount: s.riskAmount, rr: s.rr,
    status: 'در انتظار', created: Date.now(),
    reason: s.reason, invalidation: s.invalidation, signalScore: s.score
  };
  orders.unshift(order);
  save(STORAGE.ORDERS, orders);
  renderOrders();
  renderDashboard();
  alert('سفارش در دفتر داخلی ثبت شد. برای اجرا، آن را در LBank وارد کنید.');
};

window.copySignal = (s) => {
  const txt = `${s.asset.name} — ${s.decision} ${s.direction}
ورود: ${fmt(s.entry)}
SL: ${fmt(s.sl)}
TP1: ${fmt(s.tp1)} | TP2: ${fmt(s.tp2)} | TP3: ${fmt(s.tp3)}
حجم: ${fmt(s.size, 5)}
ریسک: ${fmt(s.riskAmount, 2)} USDT (${s.riskPercent.toFixed(2)}%)
R:R: ${s.rr.toFixed(2)}`;
  navigator.clipboard.writeText(txt).then(() => alert('کپی شد — در LBank وارد کنید'));
};

function renderNews() {
  const container = $('news');
  if (!latestNews.length) { container.innerHTML = '<div class="empty">خبری دریافت نشد.</div>'; return; }
  container.innerHTML = latestNews.slice(0, 20).map(x => {
    const dir = newsDirection(x.title);
    const dirLabel = dir > 0 ? 'مثبت' : dir < 0 ? 'منفی' : 'خنثی';
    const dirColor = dir > 0 ? 'positive' : dir < 0 ? 'negative' : 'muted';
    return `<div class="news-item">
      <h4>${escapeHTML(x.title)}</h4>
      <div class="news-meta">${escapeHTML(x.date ? new Date(x.date).toLocaleString('fa-IR') : '—')} • ${escapeHTML(x.source)} • <span class="pill muted">${escapeHTML(x.feed)}</span></div>
      <div class="news-impact"><b>جهت:</b> <span class="${dirColor}">${dirLabel}</span></div>
      ${x.link && /^https?:\/\//i.test(x.link) ? `<a href="${encodeURI(x.link)}" target="_blank" rel="noopener" class="news-link">باز کردن منبع ↗</a>` : ''}
    </div>`;
  }).join('');
  $('newsStatus').textContent = `${latestNews.length} خبر | ${new Date(latestNewsAt).toLocaleString('fa-IR')}`;
}

function renderCalendar() {
  const rows = $('calendarRows');
  if (!latestCalendar.length) { rows.innerHTML = '<tr><td colspan="7">تقویم دریافت نشد.</td></tr>'; return; }
  const tehranDate = v => { const d = new Date(v); return isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' }).format(d); };
  rows.innerHTML = latestCalendar.slice(0, 30).map(x => {
    const imp = String(x.impact).toLowerCase();
    const impClass = imp === 'high' ? 'negative' : imp === 'medium' ? 'warning' : 'positive';
    return `<tr>
      <td>${escapeHTML(tehranDate(x.date))}</td>
      <td>${escapeHTML(x.country)}</td>
      <td>${escapeHTML(x.title)}</td>
      <td><span class="pill ${impClass}">${escapeHTML(x.impact)}</span></td>
      <td>${escapeHTML(String(x.previous))}</td>
      <td>${escapeHTML(String(x.forecast))}</td>
      <td>${escapeHTML(String(x.actual))}</td>
    </tr>`;
  }).join('');
  const upcoming = latestCalendar.filter(x => new Date(x.date).getTime() >= Date.now()).length;
  $('calendarStatus').textContent = `${latestCalendar.length} رویداد | ${upcoming} آینده | ${new Date(latestCalendarAt).toLocaleString('fa-IR')}`;
}

// ---------- 12. ORDERS ----------
function renderOrders() {
  const orders = load(STORAGE.ORDERS);
  const container = $('orders');
  if (!orders.length) { container.innerHTML = '<div class="empty">سفارشی ثبت نشده است.</div>'; renderPerformance(); return; }
  container.innerHTML = orders.map((o, i) => `
    <div class="order">
      <div class="orderhead">
        <b>${escapeHTML(o.symbol)} • ${escapeHTML(o.market)} • ${escapeHTML(o.side)} • ${escapeHTML(o.orderType || '—')}</b>
        <span class="pill ${o.status === 'باز' ? 'positive' : 'muted'}">${escapeHTML(o.status)}</span>
      </div>
      <div class="kv">
        <span>ورود</span><b>${fmt(o.entry)}</b>
        <span>SL</span><b>${fmt(o.stop)}</b>
        <span>TP1</span><b>${fmt(o.target1)}</b>
        <span>حجم</span><b>${fmt(o.quantity || 0, 5)}</b>
        <span>R:R</span><b>${(o.rr || 0).toFixed(2)}</b>
        <span>ریسک</span><b>${fmt(o.riskAmount || 0, 2)} USDT</b>
      </div>
      ${o.status === 'بسته شده' ? `<div class="resultline">نتیجه: ${escapeHTML(o.outcome || '—')} | PnL: ${fmt(o.pnl || 0, 2)} USDT</div>` : ''}
      <div class="order-actions">
        ${o.status !== 'بسته شده' ? `<button class="btn-secondary" onclick="setOrderStatus(${i},'باز')">باز</button>` : ''}
        ${o.status !== 'بسته شده' ? `<button class="btn-secondary" onclick="setOrderStatus(${i},'لغو شده')">لغو</button>` : ''}
        ${o.status === 'باز' ? `<button class="btn-secondary" onclick="setOrderStatus(${i},'در انتظار اجرا')">ثبت در LBank</button>` : ''}
        ${o.status !== 'بسته شده' ? `<button class="btn-primary" onclick="closeTrade(${i})">بستن</button>` : ''}
        <button class="btn-secondary" onclick="deleteOrder(${i})">حذف</button>
      </div>
    </div>
  `).join('');
  renderPerformance();
  renderDashboard();
}

window.setOrderStatus = (i, s) => {
  const a = load(STORAGE.ORDERS); a[i].status = s; a[i].updated = Date.now();
  save(STORAGE.ORDERS, a); renderOrders();
};
window.closeTrade = (i) => {
  const a = load(STORAGE.ORDERS), o = a[i];
  const outcome = prompt('نتیجه: برد / باخت / سربه‌سر');
  if (!outcome || !['برد', 'باخت', 'سربه‌سر'].includes(outcome.trim())) { alert('گزینه معتبر وارد کن'); return; }
  const pnlRaw = prompt('سود/زیان خالص به USDT (برای ضرر عدد منفی):', outcome.trim() === 'برد' ? '1' : outcome.trim() === 'باخت' ? '-1' : '0');
  if (pnlRaw === null) return;
  const pnl = Number(pnlRaw);
  if (!Number.isFinite(pnl)) { alert('مقدار معتبر نیست'); return; }
  o.status = 'بسته شده'; o.outcome = outcome.trim(); o.pnl = pnl; o.closed = Date.now();
  o.realizedR = (Number(o.quantity) > 0 && Math.abs(o.entry - o.stop) > 0) ? pnl / (Math.abs(o.entry - o.stop) * Number(o.quantity)) : null;
  save(STORAGE.ORDERS, a); renderOrders();
};
window.deleteOrder = (i) => {
  const a = load(STORAGE.ORDERS); a.splice(i, 1); save(STORAGE.ORDERS, a); renderOrders();
};

function renderPerformance() {
  const closed = load(STORAGE.ORDERS).filter(o => o.status === 'بسته شده' && Number.isFinite(o.pnl));
  const n = closed.length;
  const w = closed.filter(o => o.pnl > 0).length;
  const total = closed.reduce((s, o) => s + o.pnl, 0);
  const rTrades = closed.filter(o => Number.isFinite(o.realizedR));
  const avgR = rTrades.length ? rTrades.reduce((s, o) => s + o.realizedR, 0) / rTrades.length : null;
  $('perfCount').textContent = n;
  $('perfWin').textContent = n ? (w / n * 100).toFixed(1) + '٪' : '—';
  $('perfPnl').textContent = fmt(total, 2) + ' USDT';
  $('perfR').textContent = avgR === null ? '—' : avgR.toFixed(2) + 'R';
}

// ---------- 13. SETTINGS ----------
function renderSettings() {
  $('setBalance').value = account.balance;
  $('setRisk').value = (account.riskPerTrade * 100).toFixed(2);
  $('setMaxRisk').value = (account.maxRiskPerTrade * 100).toFixed(2);
  $('setTotalRisk').value = (account.maxTotalOpenRisk * 100).toFixed(2);
  $('setLeverage').value = account.leverage;
  $('setMaxTrades').value = account.maxOpenTrades;
  $('setMinRR').value = account.minRR;
}
$('settingsForm').onsubmit = (e) => {
  e.preventDefault();
  account.balance = +$('setBalance').value;
  account.riskPerTrade = +$('setRisk').value / 100;
  account.maxRiskPerTrade = +$('setMaxRisk').value / 100;
  account.maxTotalOpenRisk = +$('setTotalRisk').value / 100;
  account.leverage = +$('setLeverage').value;
  account.maxOpenTrades = +$('setMaxTrades').value;
  account.minRR = +$('setMinRR').value;
  saveAccount();
  renderDashboard();
  alert('تنظیمات ذخیره شد');
};

// ---------- 14. NAVIGATION ----------
const pageTitles = {
  dashboard: ['داشبورد', 'نمای کلی حساب و بازار'],
  signals: ['سیگنال‌ها', 'سیگنال‌های اجرایی با حجم و ریسک محاسبه‌شده'],
  orders: ['سفارش‌ها', 'دفتر سفارش‌های ثبت‌شده'],
  news: ['اخبار', 'اخبار اقتصاد کلان و ژئوپلیتیک'],
  calendar: ['تقویم اقتصادی', 'رویدادهای مهم پیش رو'],
  performance: ['کارنامه', 'آمار معاملات بسته‌شده'],
  settings: ['تنظیمات', 'پیکربندی حساب و ریسک']
};

document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', (e) => {
    e.preventDefault();
    const section = item.dataset.section;
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    item.classList.add('active');
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    $('view-' + section).classList.add('active');
    const [title, sub] = pageTitles[section] || ['', ''];
    $('pageTitle').textContent = title;
    $('pageSubtitle').textContent = sub;
    // Close mobile sidebar
    $('sidebar').classList.remove('open');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
});

// Mobile menu
$('menuBtn').onclick = () => $('sidebar').classList.toggle('open');

// Theme toggle
$('themeToggle').onclick = () => {
  const current = document.documentElement.getAttribute('data-theme');
  applyTheme(current === 'dark' ? 'light' : 'dark');
};

// ---------- 15. EXPORT ----------
$('export').onclick = () => {
  const data = {
    account, orders: load(STORAGE.ORDERS), signals: load(STORAGE.SIGNALS),
    news: load(STORAGE.NEWS), calendar: load(STORAGE.CAL), iranData, silverData, oilData,
    exportedAt: Date.now()
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `trading-analyst-v5-${Date.now()}.json`; a.click();
};

// ---------- 16. INIT ----------
function init() {
  try {
    const n = JSON.parse(localStorage.getItem(STORAGE.NEWS) || 'null');
    if (n && Array.isArray(n.items)) { latestNews = n.items; latestNewsAt = n.at || 0; }
    const c = JSON.parse(localStorage.getItem(STORAGE.CAL) || 'null');
    if (c && Array.isArray(c.items)) { latestCalendar = c.items; latestCalendarAt = c.at || 0; }
    const ir = JSON.parse(localStorage.getItem(STORAGE.IRAN_DATA) || 'null');
    if (ir) iranData = ir;
  } catch {}
  renderSettings();
  renderOrders();
  renderDashboard();
  renderSources();
  if (latestNews.length) renderNews();
  if (latestCalendar.length) renderCalendar();
  $('scanBtn').onclick = scanAll;
  $('newsRefresh').onclick = async () => { await loadNews(); renderNews(); };
  $('calendarRefresh').onclick = async () => { await loadCalendar(); renderCalendar(); };
}
init();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}