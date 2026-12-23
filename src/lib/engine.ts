// Rechenkern: reine Funktionen ohne DOM und Netzwerk. Dieselbe Logik verrechnet
// Live-Ticks, die Zeit seit dem letzten Besuch, Zeitreisen und das Blind-Training.
//
// Jede Position ist gleich aufgebaut:  Wert = Sicherheit + Seite × Menge × (Kurs − Einstand)
// Aktie: Sicherheit = voller Kaufpreis. Hebel: ein Bruchteil. Option: Kurs = Prämie.
import type { Account, Bar, Feed, Instrument, OptionSpec, Order, Position, Side, Trade, TradeKind } from './types'

export const DAY = 86_400_000
export const YEAR = 365 * DAY
const RATE = 0.02
const FINANCING_LONG = 0.05
const FINANCING_SHORT = 0.025
const HALF_SPREAD: Record<string, number> = {
  EQUITY: 0.0005, ETF: 0.0003, CRYPTOCURRENCY: 0.001, CURRENCY: 0.0001, FUTURE: 0.0002, INDEX: 0.0001, MUTUALFUND: 0.0005,
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

// ---------- Optionen (Black-Scholes) ----------
const cdf = (x: number) => {
  const k = 1 / (1 + 0.2316419 * Math.abs(x))
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2)
  const p = d * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))))
  return x > 0 ? 1 - p : p
}
export function optionPrice(o: OptionSpec, spot: number, t: number): { price: number; delta: number } {
  const T = (o.expiry - t) / YEAR
  const sign = o.kind === 'call' ? 1 : -1
  if (T <= 0 || spot <= 0) {
    const v = Math.max(0, sign * (spot - o.strike))
    return { price: v, delta: v > 0 ? sign : 0 }
  }
  const sd = o.iv * Math.sqrt(T)
  const d1 = (Math.log(spot / o.strike) + (RATE + (o.iv * o.iv) / 2) * T) / sd
  const disc = o.strike * Math.exp(-RATE * T)
  return {
    price: Math.max(0, sign * (spot * cdf(sign * d1) - disc * cdf(sign * (d1 - sd)))),
    delta: sign * cdf(sign * d1),
  }
}
/** Annualisierte Schwankung der letzten 60 Kerzen mit kleinem Aufschlag des Emittenten */
export function volatility(closes: number[], perYear = 252): number {
  const c = closes.slice(-61)
  const r = c.slice(1).map((v, i) => Math.log(v / c[i])).filter(Number.isFinite)
  if (r.length < 10) return 0.35
  const m = r.reduce((a, b) => a + b, 0) / r.length
  const s = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1))
  return Math.min(3, Math.max(0.06, s * Math.sqrt(perYear) * 1.1))
}

// ---------- Bewertung ----------
type Priced = { option?: OptionSpec }
export const mark = (x: Priced, spot: number, t: number) => (x.option ? optionPrice(x.option, spot, t).price : spot)

export function fxRate(a: Account, currency: string): number {
  if (currency === 'EUR') return 1
  const minor: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' }
  if (minor[currency]) return fxRate(a, minor[currency]) / 100
  return a.fx[currency] ?? NaN
}
/** Leitwährung zu einer Kurswährung (GBp → GBP), null für EUR */
export const fxCurrency = (c: string): string | null =>
  c === 'EUR' ? null : ({ GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' } as Record<string, string>)[c] ?? c

const native = (p: Position, px: number) => Math.max(0, p.margin + p.side * p.qty * (px - p.entry))
export function positionValue(a: Account, p: Position, t: number): number {
  const spot = a.last[p.inst.symbol]
  return native(p, spot == null ? p.entry : mark(p, spot, t)) * fxRate(a, p.inst.currency)
}
export const equity = (a: Account, t: number) => a.cash + a.positions.reduce((s, p) => s + positionValue(a, p, t), 0)
/** Kurs, bei dem die Sicherheit aufgebraucht ist */
export const knockout = (p: Pick<Position, 'entry' | 'side' | 'margin' | 'qty'>) => p.entry - (p.side * p.margin) / p.qty

export const halfSpread = (o: { inst: Instrument; option?: OptionSpec }) => (o.option ? 0.01 : HALF_SPREAD[o.inst.type] ?? 0.0005)
const slip = (o: { inst: Instrument; option?: OptionSpec }, px: number, buying: boolean) => px * (1 + (buying ? 1 : -1) * halfSpread(o))

export function marginPerUnit(o: Pick<Order, 'product' | 'side' | 'leverage'>, px: number, spot: number): number {
  if (o.product === 'spot') return px
  if (o.product === 'lev') return px / o.leverage
  return o.side === 1 ? px : Math.max(0.25 * spot, px)
}

// ---------- Buchungen ----------
type Src = { inst: Instrument; product: Order['product']; side: Side; leverage: number; option?: OptionSpec }
function log(a: Account, out: Trade[], kind: TradeKind, t: number, src: Src, qty: number, price: number, cash: number, pnl?: number) {
  const tr: Trade = {
    id: uid(), t, kind, inst: src.inst, product: src.product, side: src.side, qty, price, leverage: src.leverage, cash,
    ...(src.option && { option: src.option }), ...(pnl !== undefined && { pnl }),
  }
  a.trades.push(tr)
  if (a.trades.length > 3000) a.trades.splice(0, a.trades.length - 3000)
  out.push(tr)
}

function openAt(a: Account, out: Trade[], o: Order, px: number, spot: number, t: number, kind: TradeKind = 'open'): Position | null {
  const fx = fxRate(a, o.inst.currency)
  const need = marginPerUnit(o, px, spot) * o.qty * fx
  const have = a.cash - a.fee
  // Kleine Kurslücken sollen eine knapp kalkulierte Order nicht platzen lassen
  if (kind === 'open' && o.type !== 'limit' && have > 0 && need > have && need <= have * 1.1) o = { ...o, qty: (o.qty * have) / need }
  const margin = marginPerUnit(o, px, spot) * o.qty
  const cost = margin * fx + a.fee
  if (!(cost <= a.cash + 1e-6) || !(px > 0) || !(o.qty > 0)) {
    log(a, out, 'rejected', t, o, o.qty, px, 0)
    return null
  }
  a.cash -= cost
  log(a, out, kind, t, o, o.qty, px, -cost)
  const same = o.product === 'spot' ? a.positions.find((p) => p.product === 'spot' && p.inst.symbol === o.inst.symbol) : undefined
  if (same) {
    same.entry = (same.entry * same.qty + px * o.qty) / (same.qty + o.qty)
    same.qty += o.qty
    same.margin += margin
    same.cost += cost
    Object.assign(same, o.protect)
    return same
  }
  const p: Position = {
    id: uid(), inst: o.inst, product: o.product, side: o.side, qty: o.qty, entry: px, margin, leverage: o.leverage,
    ref: px, openedAt: t, accruedAt: t, cost, ...o.protect, ...(o.option && { option: o.option }),
  }
  a.positions.push(p)
  return p
}

function closeAt(a: Account, out: Trade[], p: Position, qty: number, px: number, t: number, kind: TradeKind) {
  const part = Math.min(1, qty / p.qty)
  const gross = native(p, px) * part * fxRate(a, p.inst.currency)
  const fee = kind === 'knockout' || kind === 'expiry' ? 0 : Math.min(a.fee, gross)
  const cost = p.cost * part
  a.cash += gross - fee
  log(a, out, kind, t, p, p.qty * part, px, gross - fee, gross - fee - cost)
  if (part > 1 - 1e-9) a.positions = a.positions.filter((x) => x !== p)
  else {
    p.qty *= 1 - part
    p.margin *= 1 - part
    p.cost -= cost
  }
}

/** Hebelkosten laufen zeitanteilig von der Sicherheit ab. */
function accrue(p: Position, t: number) {
  if (p.product === 'lev' && t > p.accruedAt) {
    const notional = p.qty * p.entry
    const yearly = p.side === 1 ? notional * (1 - 1 / p.leverage) * FINANCING_LONG : notional * FINANCING_SHORT
    p.margin -= (yearly * (t - p.accruedAt)) / YEAR
  }
  p.accruedAt = Math.max(p.accruedAt, t)
}

interface Ohlc { o: number; h: number; l: number; c: number }
function markBar(x: Priced, b: Ohlc, t: number): Ohlc {
  if (!x.option) return b
  const f = (s: number) => optionPrice(x.option!, s, t).price
  const [hi, lo] = x.option.kind === 'call' ? [b.h, b.l] : [b.l, b.h]
  return { o: f(b.o), h: f(hi), l: f(lo), c: f(b.c) }
}

/** Ausführungskurs einer Order innerhalb einer Kerze; `atOpen`, wenn schon die Eröffnung reicht */
function fill(o: Order, b: Ohlc): { px: number; atOpen: boolean } | null {
  const buy = o.side === 1
  const reachedUp = (lvl: number) => (b.o >= lvl ? b.o : b.h >= lvl ? lvl : null)
  const reachedDown = (lvl: number) => (b.o <= lvl ? b.o : b.l <= lvl ? lvl : null)
  const hit = (px: number | null, exact = false) =>
    px == null ? null : { px: exact ? px : slip(o, px, buy), atOpen: px === b.o }
  const asLimit = () => hit(buy ? reachedDown(o.limit!) : reachedUp(o.limit!), true)
  switch (o.type) {
    case 'market': return hit(b.o)
    case 'limit': return asLimit()
    case 'stop': return hit(buy ? reachedUp(o.stop!) : reachedDown(o.stop!))
    case 'stoplimit': {
      if (o.triggered) return asLimit()
      const px = buy ? reachedUp(o.stop!) : reachedDown(o.stop!)
      if (px == null) return null
      o.triggered = true
      return (buy ? px <= o.limit! : px >= o.limit!) ? hit(px, true) : null
    }
    case 'trailing': {
      const ref = o.ref ?? b.o
      const lvl = ref * (1 + (o.side * o.trailBy!) / 100)
      const px = buy ? reachedUp(lvl) : reachedDown(lvl)
      o.ref = buy ? Math.min(ref, b.l) : Math.max(ref, b.h)
      return hit(px)
    }
  }
}

function checkPosition(a: Account, out: Trade[], p: Position, spot: Ohlc, t: number) {
  if (p.option && t >= p.option.expiry) {
    closeAt(a, out, p, p.qty, mark(p, spot.o, p.option.expiry), t, 'expiry')
    return
  }
  accrue(p, t)
  const b = markBar(p, spot, t)
  const s = p.side
  const worst = s === 1 ? b.l : b.h
  const best = s === 1 ? b.h : b.l
  const stops: [number, TradeKind][] = []
  const ko = knockout(p)
  if (p.product === 'lev' || (p.product === 'option' && s === -1)) stops.push([ko, 'knockout'])
  if (p.sl) stops.push([p.sl, 'sl'])
  if (p.trail) stops.push([p.ref * (1 - (s * p.trail) / 100), 'trail'])
  // Die Marke, die der Kurs zuerst erreicht. Bei Unklarheit zählt der ungünstige Fall zuerst.
  stops.sort((x, y) => s * (y[0] - x[0]))
  const exit = (px: number, kind: TradeKind) => closeAt(a, out, p, p.qty, kind === 'knockout' ? px : slip(p, px, s === -1), t, kind)
  if (stops.length) {
    const [lvl, kind] = stops[0]
    if (s * (b.o - lvl) <= 0) return exit(b.o, s * (b.o - ko) <= 0 && p.product !== 'spot' ? 'knockout' : kind)
    if (p.tp && s * (b.o - p.tp) >= 0) return exit(b.o, 'tp')
    if (s * (worst - lvl) <= 0) return exit(lvl, kind)
  }
  if (p.tp && s * (best - p.tp) >= 0) return exit(s * (b.o - p.tp) >= 0 ? b.o : p.tp, 'tp')
  p.ref = s === 1 ? Math.max(p.ref, best) : Math.min(p.ref, best)
}

export function nextPlanDate(t: number, every: 'week' | 'month'): number {
  if (every === 'week') return t + 7 * DAY
  const d = new Date(t)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + 1)
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()))
  return d.getTime()
}

function processBar(a: Account, out: Trade[], symbol: string, b: Ohlc, t: number) {
  a.last[symbol] = b.o
  for (const plan of a.plans) {
    if (plan.inst.symbol !== symbol || plan.nextAt > t) continue
    const px = slip(plan, b.o, true)
    const qty = Math.max(0, plan.amount - a.fee) / (px * fxRate(a, plan.inst.currency))
    openAt(a, out, { id: '', inst: plan.inst, product: 'spot', side: 1, qty, leverage: 1, type: 'market', protect: {}, createdAt: t }, px, b.o, t, 'plan')
    while (plan.nextAt <= t) plan.nextAt = nextPlanDate(plan.nextAt, plan.every)
  }
  const fresh = new Set<Position>()
  for (const o of [...a.orders]) {
    if (o.inst.symbol !== symbol) continue
    const drop = () => { a.orders = a.orders.filter((x) => x !== o) }
    if ((o.expiresAt && t >= o.expiresAt) || (o.option && t >= o.option.expiry)) {
      drop()
      log(a, out, 'expired', t, o, o.qty, 0, 0)
      continue
    }
    const target = o.closes ? a.positions.find((p) => p.id === o.closes) : undefined
    if (o.closes && !target) { drop(); continue }
    const f = fill(o, markBar(o, b, t))
    if (!f) continue
    drop()
    if (target) { accrue(target, t); closeAt(a, out, target, o.qty, f.px, t, 'close') }
    else {
      const p = openAt(a, out, o, f.px, b.o, t)
      if (p && !f.atOpen) fresh.add(p)
    }
  }
  for (const p of [...a.positions]) {
    if (p.inst.symbol !== symbol) continue
    // Mitten in der Kerze eröffnet: der Verlauf davor ist unbekannt, nur der Schluss zählt.
    checkPosition(a, out, p, fresh.has(p) ? { o: b.c, h: b.c, l: b.c, c: b.c } : b, t)
  }
  a.last[symbol] = b.c
}

function applySplit(a: Account, out: Trade[], symbol: string, ratio: number, t: number) {
  const scale = (x: { sl?: number; tp?: number }) => {
    if (x.sl) x.sl /= ratio
    if (x.tp) x.tp /= ratio
  }
  for (const p of a.positions) {
    if (p.inst.symbol !== symbol) continue
    p.qty *= ratio
    p.entry /= ratio
    p.ref /= ratio
    scale(p)
    if (p.option) p.option = { ...p.option, strike: p.option.strike / ratio }
    log(a, out, 'split', t, p, p.qty, ratio, 0)
  }
  for (const o of a.orders) {
    if (o.inst.symbol !== symbol) continue
    o.qty *= ratio
    if (o.limit) o.limit /= ratio
    if (o.stop) o.stop /= ratio
    if (o.ref) o.ref /= ratio
    if (o.option) o.option = { ...o.option, strike: o.option.strike / ratio }
    scale(o.protect)
  }
  if (a.last[symbol]) a.last[symbol] /= ratio
}

function applyDividend(a: Account, out: Trade[], symbol: string, amount: number, t: number) {
  for (const p of a.positions) {
    if (p.inst.symbol !== symbol || p.option || p.openedAt >= t) continue
    const cash = p.side * p.qty * amount
    const eur = cash * fxRate(a, p.inst.currency)
    if (p.product === 'spot') a.cash += eur
    else p.margin += cash
    log(a, out, 'dividend', t, p, p.qty, amount, eur)
  }
}

export function recordEquity(a: Account, t: number, gap = DAY) {
  const v = Math.round(equity(a, t) * 100) / 100
  if (!Number.isFinite(v)) return
  const prev = a.equity[a.equity.length - 2]
  // Der letzte Punkt wandert mit, bis der Mindestabstand erreicht ist
  if (prev && t - prev[0] < gap) a.equity[a.equity.length - 1] = [t, v]
  else a.equity.push([t, v])
  if (a.equity.length > 1500) a.equity = a.equity.filter((_, i, all) => i % 2 === 0 || i > all.length - 300)
}

/**
 * Verrechnet alle Kerzen seit dem letzten Stand in zeitlicher Reihenfolge und
 * gibt ein neues Konto samt neuer Buchungen zurück.
 */
export function advance(
  account: Account,
  feeds: Record<string, Feed>,
  fxFeeds: Record<string, Feed>,
  until: number,
  opts: { splits?: boolean; equityGap?: number } = {},
): { account: Account; events: Trade[] } {
  const a = structuredClone(account)
  const out: Trade[] = []
  type Step = { t: number; rank: number; run: () => void }
  const steps: Step[] = []

  for (const [cur, f] of Object.entries(fxFeeds)) {
    let before: Bar | undefined
    for (const b of f.bars) {
      if (b[0] > until) break
      if (a.equity.length && b[0] < a.equity[a.equity.length - 1][0] - f.barMs) { before = b; continue }
      steps.push({ t: b[0], rank: 0, run: () => { a.fx[cur] = b[4] } })
    }
    if (before) a.fx[cur] = before[4]
    else if (a.fx[cur] == null && f.bars.length) a.fx[cur] = f.bars[0][4]
  }
  for (const [symbol, f] of Object.entries(feeds)) {
    const cursor = a.cursors[symbol] ?? 0
    // Yahoo liefert Kurse nach einem Split rückwirkend bereinigt, also Bestände zuerst anpassen
    const seen = (a.corporate[symbol] ??= cursor)
    const due = (t: number) => t > seen && t <= until && t > account.createdAt
    const done = (t: number) => { a.corporate[symbol] = Math.max(a.corporate[symbol], t) }
    if (opts.splits) for (const [t, ratio] of f.splits ?? []) if (due(t) && ratio > 0) { applySplit(a, out, symbol, ratio, t); done(t) }
    for (const [t, amount] of f.dividends ?? []) {
      if (due(t)) { steps.push({ t, rank: 1, run: () => applyDividend(a, out, symbol, amount, t) }); done(t) }
    }
    let end = cursor
    for (const b of f.bars) {
      const stop = b[0] + f.barMs
      if (stop <= cursor && f.barMs > 0) continue
      if (f.barMs === 0 && b[0] <= cursor) continue
      if (b[0] > until) break
      const partial = b[0] < cursor
      const bar: Ohlc = partial ? { o: b[4], h: b[4], l: b[4], c: b[4] } : { o: b[1], h: b[2], l: b[3], c: b[4] }
      const t = Math.max(b[0], cursor)
      steps.push({ t, rank: 2, run: () => processBar(a, out, symbol, bar, t) })
      end = Math.max(end, Math.min(stop, until))
    }
    a.cursors[symbol] = end
  }
  steps.sort((x, y) => x.t - y.t || x.rank - y.rank)

  let day = 0
  for (const s of steps) {
    const d = Math.floor(s.t / DAY)
    if (day && d > day) recordEquity(a, (day + 1) * DAY - 1)
    day = d
    s.run()
  }
  recordEquity(a, until, opts.equityGap ?? DAY)
  return { account: a, events: out }
}

/** Sofortige Ausführung zum aktuellen Kurs (Markt offen). */
export function executeNow(account: Account, o: Order, spot: number, t: number): { account: Account; events: Trade[] } {
  const a = structuredClone(account)
  const out: Trade[] = []
  a.last[o.inst.symbol] = spot
  const px = slip(o, mark(o, spot, t), o.side === 1)
  if (o.closes) {
    const p = a.positions.find((x) => x.id === o.closes)
    if (p) { accrue(p, t); closeAt(a, out, p, o.qty, px, t, 'close') }
  } else openAt(a, out, o, px, spot, t)
  recordEquity(a, t)
  return { account: a, events: out }
}

export function newAccount(p: { name: string; mode: 'live' | 'replay'; start: number; fee: number; now: number; simStart?: number }): Account {
  return {
    id: uid(), name: p.name, mode: p.mode, start: p.start, cash: p.start, fee: p.fee, createdAt: p.now,
    ...(p.simStart && { simTime: p.simStart, simStart: p.simStart }),
    positions: [], orders: [], plans: [], trades: [], equity: [[p.now, p.start]], cursors: {}, corporate: {}, last: {}, fx: {},
  }
}

export const holds = (a: Account, symbol: string) => [...a.positions, ...a.orders, ...a.plans].some((x) => x.inst.symbol === symbol)

/** Beginnt die Verrechnung eines Symbols ab `t`. Bereits verfolgte Symbole laufen unverändert weiter. */
export function track(a: Account, symbol: string, t: number) {
  if (holds(a, symbol)) return
  a.cursors[symbol] = t
  a.corporate[symbol] = t
}

export function stats(a: Account) {
  const closed = a.trades.filter((t) => t.pnl !== undefined)
  const wins = closed.filter((t) => t.pnl! > 0)
  const sum = (x: Trade[]) => x.reduce((s, t) => s + (t.pnl ?? 0), 0)
  let peak = a.start, dd = 0
  for (const [, v] of a.equity) { peak = Math.max(peak, v); dd = Math.max(dd, 1 - v / peak) }
  const loss = -sum(closed.filter((t) => t.pnl! <= 0))
  return {
    closed: closed.length, winRate: closed.length ? wins.length / closed.length : null, realized: sum(closed),
    dividends: a.trades.filter((t) => t.kind === 'dividend').reduce((s, t) => s + t.cash, 0),
    drawdown: dd, factor: loss > 0 ? sum(wins) / loss : null,
  }
}
