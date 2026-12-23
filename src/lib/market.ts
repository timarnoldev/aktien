// Kursdaten: Live-Ticks (WebSocket), Abfragen als Rückfallebene, Historie und Nachberechnung.
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { known } from './catalog'
import { advance, DAY, equity, fxCurrency, holds } from './engine'
import { kindLabel } from './format'
import { getRoot, nowOf, putAccount, setRecap, setRoot, toast, type Recap } from './state'
import type { Account, AssetType, Bar, Feed, Trade } from './types'

export interface Meta { symbol: string; name: string; type: AssetType; currency: string; exchange: string; price: number; time: number; prev: number | null; open: [number, number] | null }
export interface Quote extends Meta { spark: number[]; got: number }
export interface ChartData { meta: Meta; bars: Bar[]; dividends: [number, number][]; splits: [number, number][] }

// Leer = gleicher Server; auf GitHub Pages die Adresse des Kurs-Proxys
const API = import.meta.env.VITE_API_BASE ?? ''
async function api<T>(path: string): Promise<T> {
  const r = await fetch(API + path, { signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Keine Verbindung')
  return r.json()
}
export const fetchChart = (symbol: string, interval: string, q: { range?: string; from?: number }) =>
  api<ChartData>(`/api/chart?symbol=${encodeURIComponent(symbol)}&interval=${interval}&${q.from != null ? `from=${Math.round(q.from)}` : `range=${q.range}`}`)
export const searchSymbols = (q: string) => api<{ symbol: string; name: string; type: AssetType; exchange: string }[]>(`/api/search?q=${encodeURIComponent(q)}`)

// ---------- Aktuelle Kurse ----------
const quotes = new Map<string, Quote>()
let version = 0
const subs = new Set<() => void>()
const bump = () => { version++; subs.forEach((s) => s()) }
const subscribe = (l: () => void) => { subs.add(l); return () => { subs.delete(l) } }
const useVersion = () => useSyncExternalStore(subscribe, () => version)
export const getQuote = (s: string) => quotes.get(s)
export const isOpen = (q: Quote | undefined) => !!q?.open && Date.now() >= q.open[0] && Date.now() < q.open[1]
export const fxSymbol = (cur: string) => `${cur}EUR=X`

const wanted = new Map<string, number>()
const accountSymbols = (a: Account) => [...new Set([...a.positions, ...a.orders, ...a.plans].map((x) => x.inst.symbol))]
const accountFx = (a: Account) => [...new Set([...a.positions, ...a.orders, ...a.plans].map((x) => fxCurrency(x.inst.currency)).filter((c): c is string => !!c))]
const liveAccounts = () => getRoot().accounts.filter((a) => a.mode === 'live')
const needed = () => [...new Set([
  ...wanted.keys(),
  ...liveAccounts().flatMap((a) => [...accountSymbols(a), ...accountFx(a).map(fxSymbol)]),
])]

export async function refreshQuotes(symbols: string[]): Promise<void> {
  if (!symbols.length) return
  const list = await api<Quote[]>(`/api/quotes?symbols=${symbols.map(encodeURIComponent).join(',')}`)
  const got = Date.now()
  for (const q of list) {
    const old = quotes.get(q.symbol)
    quotes.set(q.symbol, { ...q, name: known(q.symbol)?.name ?? q.name, ...(old && old.time > q.time && { price: old.price, time: old.time }), got })
  }
  for (const c of new Set(list.map((q) => fxCurrency(q.currency)).filter(Boolean))) want([fxSymbol(c!)], false)
  bump()
  applyTicks(list.map((q) => q.symbol))
}

let pending: ReturnType<typeof setTimeout> | undefined
function want(symbols: string[], release = true): () => void {
  let fresh = false
  for (const s of symbols) {
    if (!wanted.has(s)) fresh = true
    wanted.set(s, (wanted.get(s) ?? 0) + 1)
  }
  if (fresh) pending ??= setTimeout(() => {
    pending = undefined
    subscribeStream()
    void refreshQuotes(needed().filter((s) => Date.now() - (quotes.get(s)?.got ?? 0) > 15000)).catch(() => {})
  }, 30)
  return () => {
    if (release) for (const s of symbols) { const n = (wanted.get(s) ?? 1) - 1; n > 0 ? wanted.set(s, n) : wanted.delete(s) }
  }
}
export function useQuotes(symbols: string[]): Map<string, Quote> {
  const key = symbols.join(',')
  useEffect(() => want(key ? key.split(',') : []), [key])
  useVersion()
  return quotes
}

// ---------- Ticks ----------
/** Minimaler Protobuf-Leser für Yahoos PricingData */
function decode(b64: string) {
  const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const dv = new DataView(u.buffer)
  let i = 0
  const varint = () => { let r = 0, m = 1, b; do { b = u[i++]; r += (b & 127) * m; m *= 128 } while (b & 128); return r }
  const out = { id: '', price: 0, time: 0, hours: -1 }
  while (i < u.length) {
    const tag = varint(), field = Math.floor(tag / 8), wire = tag & 7
    if (wire === 0) { const v = varint(); if (field === 3) out.time = v / 2; else if (field === 7) out.hours = v }
    else if (wire === 5) { if (field === 2) out.price = dv.getFloat32(i, true); i += 4 }
    else if (wire === 1) i += 8
    else if (wire === 2) { const n = varint(); if (field === 1) out.id = new TextDecoder().decode(u.subarray(i, i + n)); i += n }
    else break
  }
  return out
}
let ws: WebSocket | null = null
let retry = 1000
export let streaming = false
function connect() {
  if (ws || !navigator.onLine) return
  ws = new WebSocket('wss://streamer.finance.yahoo.com/?version=2')
  ws.onopen = () => { streaming = true; retry = 1000; subscribeStream(); bump() }
  ws.onmessage = (e) => {
    try {
      const t = decode(JSON.parse(e.data).message)
      if (/^[A-Z]{3}=X$/.test(t.id)) t.id = 'USD' + t.id
      const q = quotes.get(t.id)
      // Nur Kurse aus dem regulären Handel (1), kein vor-/nachbörslicher
      if (!q || t.hours !== 1 || !(t.price > 0) || t.time < q.time) return
      quotes.set(t.id, { ...q, price: Number(t.price.toPrecision(7)), time: t.time, got: Date.now() })
      dirty.add(t.id)
      flush ??= setTimeout(() => { flush = undefined; const d = [...dirty]; dirty.clear(); bump(); applyTicks(d) }, 400)
    } catch { /* einzelne unlesbare Nachricht überspringen */ }
  }
  ws.onclose = () => { ws = null; streaming = false; bump(); setTimeout(connect, retry); retry = Math.min(30000, retry * 2) }
}
const dirty = new Set<string>()
let flush: ReturnType<typeof setTimeout> | undefined
const subscribeStream = () => { if (ws?.readyState === 1) ws.send(JSON.stringify({ subscribe: needed() })) }

export function announce(events: Trade[]) {
  for (const e of events.slice(-3)) toast(`${kindLabel(e)}: ${e.inst.name}`, e.kind === 'rejected' || e.kind === 'knockout' || e.kind === 'sl')
}

const GAP = 10 * 60000
let syncing: Promise<void> | null = null
let lastSync = 0
function applyTicks(symbols: string[]) {
  if (syncing) return
  for (const a of liveAccounts()) {
    const feeds: Record<string, Feed> = {}, fx: Record<string, Feed> = {}
    let behind = false
    for (const s of symbols) {
      const q = quotes.get(s)
      if (!q) continue
      const bar: Bar = [q.time, q.price, q.price, q.price, q.price, 0]
      if (holds(a, s)) {
        if (q.time <= (a.cursors[s] ?? 0)) continue
        // Lücke (App schlief, Börse öffnet neu): erst die Historie samt Splits verrechnen
        if (q.time - (a.cursors[s] ?? 0) > GAP && Date.now() - lastSync > 60000) behind = true
        else feeds[s] = { bars: [bar], barMs: 0 }
      }
      const m = /^([A-Z]{3})EUR=X$/.exec(s)
      if (m && accountFx(a).includes(m[1])) fx[m[1]] = { bars: [bar], barMs: 0 }
    }
    if (behind) void syncLive()
    if (!Object.keys(feeds).length && !Object.keys(fx).length) continue
    const r = advance(a, feeds, fx, Date.now(), { equityGap: GAP })
    putAccount(r.account, r.events.length > 0)
    announce(r.events)
  }
}

// ---------- Verrechnung seit dem letzten Besuch ----------
function resolution(from: number): [string, number] {
  const age = Date.now() - from
  if (age < 6 * DAY) return ['1m', 60000]
  if (age < 57 * DAY) return ['5m', 300000]
  if (age < 715 * DAY) return ['1h', 3600000]
  return ['1d', DAY]
}
const failed = new Map<string, number>()
export function syncLive(): Promise<void> {
  return (syncing ??= doSync().finally(() => { syncing = null; lastSync = Date.now(); bump() }))
}
async function doSync() {
  const since = getRoot().lastSeen
  const from = new Map<string, number>()
  for (const a of liveAccounts()) {
    const syms = accountSymbols(a)
    for (const s of syms) from.set(s, Math.min(from.get(s) ?? Infinity, a.cursors[s] ?? a.createdAt))
    const oldest = Math.min(...syms.map((s) => a.cursors[s] ?? a.createdAt))
    for (const c of accountFx(a)) from.set(fxSymbol(c), Math.min(from.get(fxSymbol(c)) ?? Infinity, oldest))
  }
  const feeds = new Map<string, Feed>()
  const queue = [...from].filter(([s]) => Date.now() - (failed.get(s) ?? 0) > 60000)
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job; (job = queue.shift()); ) {
      const [s, t] = job
      try {
        // Zwei Tage Vorlauf, damit spät gemeldete Dividenden nicht verloren gehen
        const [interval, barMs] = resolution(t - 2 * DAY)
        const d = await fetchChart(s, interval, { from: t - 2 * DAY })
        feeds.set(s, { bars: d.bars, barMs, dividends: d.dividends, splits: d.splits })
        failed.delete(s)
      } catch { failed.set(s, Date.now()) }
    }
  }))
  const recap: Recap = { since, items: [] }
  const until = Date.now()
  // Konten erst jetzt lesen: während des Ladens kann gehandelt worden sein
  for (const a of liveAccounts()) {
    const pick = (list: string[], key = (s: string) => s) => Object.fromEntries(list.flatMap((s) => (feeds.has(key(s)) ? [[s, feeds.get(key(s))!]] : [])))
    const before = equity(a, since || until)
    const r = advance(a, pick(accountSymbols(a)), pick(accountFx(a), fxSymbol), until, { splits: true, equityGap: GAP })
    putAccount(r.account)
    if (r.events.length || holdsAny(a)) recap.items.push({ account: a.name, events: r.events, before, after: equity(r.account, until) })
  }
  const failures = [...from.keys()].filter((s) => !feeds.has(s))
  if (failures.length) toast(`Kurse für ${failures.length === 1 ? failures[0] : failures.length + ' Werte'} fehlen, wird später nachgeholt`, true)
  if (since && until - since > 30 * 60000 && recap.items.length) setRecap(recap)
  else recap.items.forEach((i) => announce(i.events))
  setRoot({ lastSeen: until })
}
const holdsAny = (a: Account) => a.positions.length + a.orders.length + a.plans.length > 0

export function startMarket() {
  connect()
  void syncLive()
  const wake = () => {
    if (document.visibilityState !== 'visible') return
    connect()
    if (Date.now() - getRoot().lastSeen > 60000) void syncLive()
    void refreshQuotes(needed()).catch(() => {})
  }
  document.addEventListener('visibilitychange', wake)
  addEventListener('online', wake)
  setInterval(() => {
    if (document.visibilityState !== 'visible') return
    void refreshQuotes(needed()).catch(() => {})
    if (!syncing) setRoot({ lastSeen: Date.now() }, false)
  }, 20000)
}

// ---------- Historie für Zeitreisen ----------
const histories = new Map<string, ChartData | Promise<ChartData>>()
const historyFrom = (a: Account) => a.simStart! - 5 * 365 * DAY
const hKey = (a: Account, s: string) => `${s}|${historyFrom(a)}`
export async function loadHistory(a: Account, symbol: string): Promise<ChartData> {
  const key = hKey(a, symbol)
  const hit = histories.get(key)
  if (hit) return hit
  const p = fetchChart(symbol, '1d', { from: historyFrom(a) })
  histories.set(key, p)
  try { const d = await p; histories.set(key, d); bump(); return d } catch (e) { histories.delete(key); throw e }
}
/** Nur Kerzen, die am simulierten Tag schon abgeschlossen waren */
export function visibleBars(d: ChartData, simTime: number): Bar[] {
  let lo = 0, hi = d.bars.length
  while (lo < hi) { const m = (lo + hi) >> 1; d.bars[m][0] + DAY <= simTime ? (lo = m + 1) : (hi = m) }
  return d.bars.slice(0, lo)
}
export async function ensureFx(a: Account, currency: string): Promise<number | null> {
  const c = fxCurrency(currency)
  if (!c) return null
  if (a.mode === 'live') {
    if (!quotes.has(fxSymbol(c))) await refreshQuotes([fxSymbol(c)])
    return quotes.get(fxSymbol(c))?.price ?? null
  }
  const d = await loadHistory(a, fxSymbol(c))
  // Vor Dezember 2003 gibt es keine Daten, dann gilt der älteste Kurs
  return (visibleBars(d, a.simTime!).at(-1) ?? d.bars[0])?.[4] ?? null
}
export async function stepReplay(a: Account, target: number): Promise<Trade[]> {
  const weekday = new Date(target - DAY).getUTCDay()
  if (weekday === 6) target += 2 * DAY
  if (weekday === 0) target += DAY
  const max = Math.floor(Date.now() / DAY) * DAY
  if (a.simTime! >= max) throw new Error('Du bist in der Gegenwart angekommen')
  target = Math.min(target, max)
  const load = async (s: string): Promise<Feed> => {
    const d = await loadHistory(a, s)
    return { bars: visibleBars(d, target), barMs: DAY, dividends: d.dividends }
  }
  const syms = accountSymbols(a), fx = accountFx(a)
  const [f, x] = await Promise.all([Promise.all(syms.map(load)), Promise.all(fx.map((c) => load(fxSymbol(c))))])
  const cur = getRoot().accounts.find((y) => y.id === a.id)
  if (!cur || cur.simTime !== a.simTime) return []
  const r = advance(cur, Object.fromEntries(syms.map((s, i) => [s, f[i]])), Object.fromEntries(fx.map((c, i) => [c, x[i]])), target)
  r.account.simTime = target
  // Beim schnellen Abspielen nicht jeden ereignislosen Tag einzeln sichern
  putAccount(r.account, r.events.length > 0)
  return r.events
}

// ---------- Einheitliche Sicht auf Kurse, live wie in der Zeitreise ----------
export interface View { price: number; prev: number | null; spark: number[]; currency: string; name: string; type: AssetType; exchange: string; open: boolean; time: number }
export function useViews(a: Account | null, symbols: string[]): { views: Map<string, View>; loading: boolean } {
  const replay = a?.mode === 'replay'
  const key = symbols.join(',')
  useQuotes(replay ? [] : symbols)
  const v = useVersion()
  const account = replay ? a!.id : ''
  useEffect(() => {
    if (replay) for (const s of key ? key.split(',') : []) loadHistory(a!, s).catch(() => { missing.add(hKey(a!, s)); bump() })
  }, [account, key])
  return useMemo(() => {
    const views = new Map<string, View>()
    let loading = false
    for (const s of key ? key.split(',') : []) {
      if (!replay) {
        const q = quotes.get(s)
        if (q) views.set(s, { ...q, open: isOpen(q) })
        else loading = true
        continue
      }
      const d = histories.get(hKey(a!, s))
      if (!d || d instanceof Promise) { if (!missing.has(hKey(a!, s))) loading = true; continue }
      const b = visibleBars(d, a!.simTime!)
      const last = b.at(-1)
      if (!last || a!.simTime! - last[0] > 15 * DAY) continue
      views.set(s, {
        price: last[4], prev: b.at(-2)?.[4] ?? null, spark: b.slice(-30).map((x) => x[4]), currency: d.meta.currency,
        name: known(s)?.name ?? d.meta.name, type: d.meta.type, exchange: d.meta.exchange, open: true, time: last[0],
      })
    }
    return { views, loading }
  }, [v, key, replay, a?.simTime, account])
}
const missing = new Set<string>()
export const fxNow = (a: Account, currency: string): number => {
  const c = fxCurrency(currency)
  if (!c) return 1
  const unit = c === currency ? 1 : 0.01
  if (a.mode === 'live') return (quotes.get(fxSymbol(c))?.price ?? a.fx[c] ?? NaN) * unit
  const d = histories.get(hKey(a, fxSymbol(c)))
  if (!d || d instanceof Promise) return (a.fx[c] ?? NaN) * unit
  return ((visibleBars(d, a.simTime!).at(-1) ?? d.bars[0])?.[4] ?? NaN) * unit
}
export { nowOf }
