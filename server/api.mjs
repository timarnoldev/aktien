// Schlanker Proxy zu Yahoo Finance (dort fehlen CORS-Header). Es werden nur
// die drei benötigten Endpunkte durchgereicht und alle Parameter geprüft.
const YAHOO = 'https://query1.finance.yahoo.com'
const INTERVALS = new Set(['1m', '2m', '5m', '15m', '1h', '1d', '1wk', '1mo'])
const RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'max'])
const SYMBOL = /^[A-Za-z0-9.^=\-&]{1,24}$/

// Yahoo kürzt Dollar-Paare mal ab (EUR=X), mal nicht (USDEUR=X). Nach außen immer die lange Form.
const canon = (s) => (/^[A-Z]{3}=X$/.test(s) ? 'USD' + s : s)

const cache = new Map()
async function yahoo(path, ttl) {
  const hit = cache.get(path)
  if (hit && hit.until > Date.now()) return hit.data
  const load = async (host) => {
    const r = await fetch(host + path, {
      headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    })
    if (!r.ok) throw Object.assign(new Error('Yahoo ' + r.status), { status: r.status })
    return r.json()
  }
  const data = load(YAHOO).catch((e) => {
    if (e.status === 404 || e.status === 400) throw e
    return load(YAHOO.replace('query1', 'query2'))
  })
  cache.set(path, { until: Date.now() + ttl, data })
  if (cache.size > 300) cache.delete(cache.keys().next().value)
  try {
    return await data
  } catch (e) {
    cache.delete(path)
    throw e
  }
}

const round = (n) => (n == null ? null : Number(n.toPrecision(8)))

function meta(m) {
  const reg = m.currentTradingPeriod?.regular
  return {
    symbol: canon(m.symbol),
    name: m.longName || m.shortName || m.symbol,
    type: m.instrumentType,
    currency: m.currency,
    exchange: m.fullExchangeName,
    price: m.regularMarketPrice,
    time: (m.regularMarketTime ?? 0) * 1000,
    prev: m.previousClose ?? m.chartPreviousClose ?? null,
    open: reg ? [reg.start * 1000, reg.end * 1000] : null,
  }
}

async function chart(q) {
  const symbol = q.get('symbol') ?? ''
  const interval = q.get('interval') ?? '1d'
  if (!SYMBOL.test(symbol) || !INTERVALS.has(interval)) return [400, { error: 'Ungültige Anfrage' }]
  const p = new URLSearchParams({ interval, events: 'div,split', includePrePost: 'false' })
  if (q.has('from')) {
    const from = Math.floor(Number(q.get('from')) / 1000)
    if (!Number.isFinite(from)) return [400, { error: 'Ungültiges Datum' }]
    // Auf die Minute runden, damit der Cache greift
    p.set('period1', String(from))
    p.set('period2', String(Math.ceil(Date.now() / 60000) * 60))
  } else {
    const range = q.get('range') ?? '1y'
    if (!RANGES.has(range)) return [400, { error: 'Ungültiger Zeitraum' }]
    p.set('range', range)
  }
  const j = await yahoo(`/v8/finance/chart/${encodeURIComponent(symbol)}?${p}`, interval === '1d' ? 60000 : 10000)
  const r = j.chart?.result?.[0]
  if (!r) return [404, { error: 'Keine Daten' }]
  const daily = interval === '1d' || interval === '1wk' || interval === '1mo'
  const off = r.meta.gmtoffset ?? 0
  // Tageskerzen auf Mitternacht UTC des Handelstags legen. Drei Stunden Puffer
  // gleichen aus, dass Yahoo nur den heutigen Sommer-/Winterzeit-Versatz liefert.
  const day = (s) => Math.floor((s + off + 10800) / 86400) * 86400
  const k = r.indicators?.quote?.[0] ?? {}
  const bars = []
  ;(r.timestamp ?? []).forEach((s, i) => {
    const c = k.close?.[i]
    if (!(c > 0) && !(c < 0)) return
    const o = k.open?.[i] || c
    const t = (daily ? day(s) : s) * 1000
    const bar = [t, round(o), round(Math.max(o, c, k.high?.[i] || c)), round(Math.min(o, c, k.low?.[i] || c)), round(c), k.volume?.[i] ?? 0]
    if (bars.length && bars[bars.length - 1][0] >= t) {
      if (bars[bars.length - 1][0] === t) bars[bars.length - 1] = bar
    } else bars.push(bar)
  })
  const when = (s) => (daily ? day(s) : s) * 1000
  return [200, {
    meta: meta(r.meta),
    bars,
    dividends: Object.values(r.events?.dividends ?? {}).map((d) => [when(d.date), d.amount]).sort((a, b) => a[0] - b[0]),
    splits: Object.values(r.events?.splits ?? {}).map((d) => [when(d.date), d.numerator / d.denominator]).sort((a, b) => a[0] - b[0]),
  }]
}

async function quotes(q) {
  const symbols = [...new Set((q.get('symbols') ?? '').split(',').map(canon))].filter((s) => SYMBOL.test(s)).slice(0, 80).sort()
  if (!symbols.length) return [400, { error: 'Keine Symbole' }]
  const groups = []
  for (let i = 0; i < symbols.length; i += 20) groups.push(symbols.slice(i, i + 20))
  const parts = await Promise.all(groups.map((g) =>
    yahoo(`/v7/finance/spark?symbols=${g.map(encodeURIComponent).join(',')}&range=1d&interval=15m`, 4000)))
  const out = parts.flatMap((j) => j.spark?.result ?? []).flatMap((x) => {
    const r = x.response?.[0]
    if (!r?.meta?.regularMarketPrice) return []
    return [{ ...meta(r.meta), spark: (r.indicators?.quote?.[0]?.close ?? []).filter((v) => v != null).map(round) }]
  })
  return [200, out]
}

async function search(q) {
  const term = (q.get('q') ?? '').trim().slice(0, 60)
  if (!term) return [200, []]
  const j = await yahoo(`/v1/finance/search?q=${encodeURIComponent(term)}&quotesCount=15&newsCount=0`, 600000)
  const types = new Set(['EQUITY', 'ETF', 'CRYPTOCURRENCY', 'CURRENCY', 'FUTURE', 'INDEX', 'MUTUALFUND'])
  return [200, (j.quotes ?? []).filter((x) => x.symbol && types.has(x.quoteType) && SYMBOL.test(x.symbol))
    .map((x) => ({ symbol: canon(x.symbol), name: x.longname || x.shortname || x.symbol, type: x.quoteType, exchange: x.exchDisp }))]
}

const routes = { '/api/chart': chart, '/api/quotes': quotes, '/api/search': search }

/** @returns {Promise<[number, unknown] | null>} */
export async function handleApi(url) {
  const route = routes[url.pathname]
  if (!route) return url.pathname.startsWith('/api/') ? [404, { error: 'Unbekannt' }] : null
  try {
    return await route(url.searchParams)
  } catch (e) {
    const gone = e.status === 404 || e.status === 400
    return [gone ? 404 : 502, { error: gone ? 'Keine Daten' : 'Kursanbieter nicht erreichbar' }]
  }
}
