import { DAY, executeNow, holds, track } from './engine'
import { fxCurrency } from './engine'
import { announce, ensureFx, getQuote, isOpen, loadHistory, refreshQuotes, visibleBars } from './market'
import { getActive, nowOf, putAccount, toast } from './state'
import type { Account, Instrument, Order, Plan, Position, Protection } from './types'

/** Frischer Kurs und aktuelles Konto unmittelbar vor der Ausführung */
async function fresh(inst: Instrument): Promise<{ a: Account; spot: number; t: number; open: boolean; from: number }> {
  const a0 = getActive()
  if (!a0) throw new Error('Kein Depot ausgewählt')
  let spot: number, open = true, from: number
  if (a0.mode === 'live') {
    await refreshQuotes([inst.symbol])
    const q = getQuote(inst.symbol)
    if (!q || Date.now() - q.got > 60000) throw new Error('Kein aktueller Kurs verfügbar')
    spot = q.price
    open = isOpen(q)
    from = open ? q.time : Date.now()
  } else {
    const last = visibleBars(await loadHistory(a0, inst.symbol), a0.simTime!).at(-1)
    if (!last) throw new Error('An diesem Tag noch nicht handelbar')
    spot = last[4]
    from = a0.simTime!
  }
  const rate = await ensureFx(a0, inst.currency)
  const cur = getActive()
  if (!cur || cur.id !== a0.id || cur.simTime !== a0.simTime) throw new Error('Der Stand hat sich geändert, bitte noch einmal')
  const a = structuredClone(cur)
  const c = fxCurrency(inst.currency)
  if (c) {
    if (!rate) throw new Error(`Kein Wechselkurs für ${c}`)
    a.fx[c] = rate
  }
  return { a, spot, t: nowOf(a), open, from }
}

export async function place(o: Order): Promise<void> {
  const { a, spot, t, open, from } = await fresh(o.inst)
  const held = holds(a, o.inst.symbol)
  track(a, o.inst.symbol, from)
  if (o.type === 'market' && open) {
    const r = executeNow(a, { ...o, createdAt: t }, spot, t)
    putAccount(r.account)
    announce(r.events)
    return
  }
  // Bei geschlossenem Markt darf nichts aus der Zeit vor der Order zählen
  if (held && !open) a.cursors[o.inst.symbol] = Math.max(a.cursors[o.inst.symbol] ?? 0, from)
  a.last[o.inst.symbol] ??= spot
  a.orders.push({ ...o, createdAt: t, ...(o.type === 'trailing' && { ref: spot }) })
  putAccount(a)
  toast(open ? 'Order ist aktiv' : 'Börse geschlossen: Order wartet auf die Eröffnung')
}

export const closePosition = (p: Position, qty: number) =>
  place({
    id: crypto.randomUUID?.() ?? String(Math.random()), inst: p.inst, product: p.product, side: p.side === 1 ? -1 : 1, qty, leverage: p.leverage,
    option: p.option, type: 'market', protect: {}, closes: p.id, createdAt: 0,
  })

export async function addPlan(p: Omit<Plan, 'nextAt'>): Promise<void> {
  const { a, spot, t, from } = await fresh(p.inst)
  track(a, p.inst.symbol, from)
  a.last[p.inst.symbol] ??= spot
  a.plans.push({ ...p, nextAt: t })
  putAccount(a)
  toast('Sparplan angelegt')
}
function edit(fn: (a: Account) => void) {
  const a = getActive()
  if (!a) return
  const c = structuredClone(a)
  fn(c)
  putAccount(c)
}
export const cancelOrder = (id: string) => { edit((a) => { a.orders = a.orders.filter((o) => o.id !== id) }); toast('Order gestrichen') }
export const removePlan = (id: string) => { edit((a) => { a.plans = a.plans.filter((o) => o.id !== id) }); toast('Sparplan beendet') }
export const setProtection = (id: string, pr: Protection, ref: number) => {
  edit((a) => {
    const p = a.positions.find((x) => x.id === id)
    if (!p) return
    if (pr.trail && pr.trail !== p.trail) p.ref = ref
    p.sl = pr.sl
    p.tp = pr.tp
    p.trail = pr.trail
  })
  toast('Absicherung gespeichert')
}
export const DURATIONS = [{ label: '1 Tag', days: 1 }, { label: '1 Woche', days: 7 }, { label: '1 Monat', days: 30 }, { label: 'Unbefristet', days: 0 }]
export const expiresAt = (t: number, days: number) => (days ? t + days * DAY : undefined)
