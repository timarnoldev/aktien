import { describe, expect, it } from 'vitest'
import { advance, DAY, equity, executeNow, knockout, newAccount, nextPlanDate, optionPrice } from '../src/lib/engine'
import type { Account, Bar, Feed, Instrument, Order } from '../src/lib/types'

const T0 = Date.UTC(2024, 0, 1)
const inst: Instrument = { symbol: 'X', name: 'X', type: 'EQUITY', currency: 'EUR' }
const acc = (over: Partial<Account> = {}): Account => ({ ...newAccount({ name: 't', mode: 'live', start: 10000, fee: 0, now: T0 }), cursors: { X: T0 }, ...over })
const order = (o: Partial<Order>): Order => ({ id: 'o' + Math.random(), inst, product: 'spot', side: 1, qty: 10, leverage: 1, type: 'market', protect: {}, createdAt: T0, ...o })
const bars = (...rows: [number, number, number, number][]): Feed => ({ barMs: DAY, bars: rows.map((r, i) => [T0 + i * DAY, ...r, 0] as Bar) })
const run = (a: Account, f: Feed, days = f.bars.length, o = {}) => advance(a, { X: f }, {}, T0 + days * DAY, o)
const withOrder = (o: Partial<Order>) => acc({ orders: [order(o)] })

describe('Orders', () => {
  it('Limit füllt am Limit, bei Eröffnungslücke zur besseren Eröffnung', () => {
    expect(run(withOrder({ type: 'limit', limit: 95 }), bars([100, 101, 94, 99])).account.positions[0].entry).toBe(95)
    expect(run(withOrder({ type: 'limit', limit: 95 }), bars([90, 92, 89, 91])).account.positions[0].entry).toBe(90)
    expect(run(withOrder({ type: 'limit', limit: 95 }), bars([100, 101, 96, 99])).account.orders).toHaveLength(1)
  })
  it('Stop-Limit wartet nach Auslösung auf das Limit', () => {
    const a = withOrder({ type: 'stoplimit', stop: 105, limit: 106 })
    const one = run(a, bars([110, 112, 109, 111]))
    expect(one.account.orders[0].triggered).toBe(true)
    const two = run(a, bars([110, 112, 109, 111], [108, 109, 104, 105]))
    expect(two.account.positions[0].entry).toBe(106)
  })
  it('Trailing-Kauf folgt dem Tief', () => {
    const r = run(withOrder({ type: 'trailing', trailBy: 10 }), bars([100, 100, 80, 80], [82, 90, 81, 89]))
    expect(r.account.positions[0].entry).toBeCloseTo(88 * 1.0005)
  })
  it('lehnt ohne Deckung ab und lässt Guthaben unberührt', () => {
    const r = run(withOrder({ qty: 1000 }), bars([100, 100, 100, 100]))
    expect(r.events[0].kind).toBe('rejected')
    expect(r.account.cash).toBe(10000)
  })
  it('verfällt nach Ablauf', () => {
    const r = run(withOrder({ type: 'limit', limit: 50, expiresAt: T0 + DAY }), bars([100, 100, 90, 100], [60, 60, 40, 50]))
    expect(r.events.map((e) => e.kind)).toEqual(['expired'])
  })
})

describe('Positionen', () => {
  it('Stop-Loss greift vor Take-Profit in derselben Kerze', () => {
    const r = run(withOrder({ protect: { sl: 95, tp: 105 } }), bars([100, 110, 90, 100]))
    expect(r.events[1].kind).toBe('sl')
  })
  it('Stop-Loss bei Kurslücke zur Eröffnung, nicht zum Stop', () => {
    const r = run(withOrder({ protect: { sl: 95 } }), bars([100, 101, 99, 100], [80, 82, 79, 81]))
    expect(r.events[1].price).toBeCloseTo(80 * 0.9995)
  })
  it('Trailing-Stop zieht nach', () => {
    const r = run(withOrder({ protect: { trail: 10 } }), bars([100, 100, 100, 100], [120, 150, 119, 148], [140, 141, 130, 131]))
    expect(r.events[1].kind).toBe('trail')
    expect(r.events[1].price).toBeCloseTo(135 * 0.9995)
  })
  it('Hebel 10 long wird bei -10 % ausgeknockt, Verlust höchstens der Einsatz', () => {
    const r = run(withOrder({ product: 'lev', leverage: 10 }), bars([100, 100, 100, 100], [99, 99, 50, 60]))
    expect(r.events[1].kind).toBe('knockout')
    expect(r.account.positions).toHaveLength(0)
    expect(r.account.cash).toBeCloseTo(10000 - 100.05, 1)
  })
  it('Short verdient bei fallendem Kurs', () => {
    const a = executeNow(acc(), order({ product: 'lev', side: -1, leverage: 2 }), 100, T0).account
    expect(equity(run(a, bars([100, 100, 80, 80])).account, T0 + DAY)).toBeGreaterThan(10190)
    expect(knockout(a.positions[0])).toBeCloseTo(150, 0)
  })
  it('rechnet Fremdwährung um', () => {
    const usd = { ...inst, currency: 'USD' }
    const a = executeNow(acc({ fx: { USD: 0.5 } }), order({ inst: usd }), 100, T0).account
    expect(a.cash).toBeCloseTo(10000 - 500.25)
    const r = advance(a, {}, { USD: { barMs: DAY, bars: [[T0 + DAY, 1, 1, 1, 1, 0]] } }, T0 + 2 * DAY).account
    expect(equity(r, T0)).toBeCloseTo(10000 - 500.25 + 1000)
  })
})

describe('Nachberechnung', () => {
  it('in einem Rutsch und in Häppchen kommt dasselbe heraus', () => {
    const f = bars([100, 105, 95, 102], [102, 112, 101, 110], [108, 109, 90, 92], [92, 99, 91, 98])
    const a = withOrder({ product: 'lev', leverage: 3, type: 'limit', limit: 97, protect: { trail: 8 } })
    const once = run(a, f).account
    let step = a
    for (let d = 1; d <= 4; d++) step = advance(step, { X: { ...f, bars: f.bars.slice(0, d) } }, {}, T0 + d * DAY).account
    expect(step.cash).toBeCloseTo(once.cash, 6)
    expect(step.trades.length).toBe(once.trades.length)
  })
  it('verrechnet Kerzen nicht doppelt', () => {
    const f = bars([100, 100, 100, 100], [100, 100, 100, 100])
    const a = run(acc({ plans: [{ id: 'p', inst, amount: 100, every: 'month', nextAt: T0 }] }), f).account
    expect(run(a, f).events).toHaveLength(0)
  })
  it('Sparplan kauft monatlich nach', () => {
    const f = bars(...Array.from({ length: 70 }, () => [100, 100, 100, 100] as [number, number, number, number]))
    const r = run(acc({ plans: [{ id: 'p', inst, amount: 100, every: 'month', nextAt: T0 }] }), f)
    expect(r.events.filter((e) => e.kind === 'plan')).toHaveLength(3)
    expect(r.account.positions).toHaveLength(1)
    expect(r.account.cash).toBeCloseTo(9700)
  })
  it('Dividende und Split', () => {
    const a = executeNow(acc(), order({ protect: { sl: 50 } }), 100, T0).account
    const f: Feed = { ...bars([100, 100, 100, 100], [50, 50, 50, 50]), dividends: [[T0 + DAY, 1]], splits: [[T0 + DAY, 2]] }
    const r = run(a, f, 2, { splits: true }).account
    expect(r.positions[0].qty).toBe(20)
    expect(r.positions[0].sl).toBe(25)
    expect(r.cash - a.cash).toBeCloseTo(20)
  })
  it('Monatsende bleibt gültig', () => {
    expect(new Date(nextPlanDate(Date.UTC(2024, 0, 31), 'month')).toISOString().slice(0, 10)).toBe('2024-02-29')
  })
})

describe('Optionen', () => {
  const o = { kind: 'call' as const, strike: 100, expiry: T0 + 365 * DAY, iv: 0.2 }
  it('Black-Scholes-Referenzwert und Put-Call-Parität', () => {
    const c = optionPrice(o, 100, T0).price
    expect(c).toBeCloseTo(8.916, 2)
    expect(c - optionPrice({ ...o, kind: 'put' }, 100, T0).price).toBeCloseTo(100 - 100 * Math.exp(-0.02), 3)
  })
  it('wird bei Verfall mit dem inneren Wert abgerechnet', () => {
    const opt = { ...o, expiry: T0 + DAY }
    const a = executeNow(acc(), order({ product: 'option', option: opt }), 100, T0).account
    const r = run(a, bars([100, 100, 100, 100], [120, 120, 120, 120]))
    expect(r.events[0]).toMatchObject({ kind: 'expiry', price: 20 })
  })
  it('geschriebene Option: Prämie bleibt bei wertlosem Verfall', () => {
    const a = executeNow(acc(), order({ product: 'option', side: -1, option: { ...o, expiry: T0 + DAY } }), 100, T0).account
    const prem = a.positions[0].entry * 10
    expect(run(a, bars([100, 100, 100, 100], [90, 90, 90, 90])).account.cash).toBeCloseTo(10000 + prem)
  })
})
