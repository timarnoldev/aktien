import { useState } from 'react'
import { DAY, equity, fxCurrency, knockout, mark, positionValue, stats } from '../lib/engine'
import { date, eur, eurS, num, parseNum, pct, price, productName, qtyF, toInput } from '../lib/format'
import { fxSymbol, streaming, useViews, type View } from '../lib/market'
import { nowOf, setRoot, useRoot } from '../lib/state'
import { cancelOrder, closePosition, removePlan, setProtection } from '../lib/trade'
import type { Account, Order, Position } from '../lib/types'
import { Delta, Field, Row, Seg, Sheet, useBusy } from './bits'
import { EquityChart } from './Chart'

const TYPE: Record<Order['type'], string> = { market: 'Market', limit: 'Limit', stop: 'Stop', stoplimit: 'Stop-Limit', trailing: 'Trailing' }

/** Konto mit den gerade angezeigten Kursen, ohne es zu speichern */
export function useLiveAccount(a: Account): { a: Account; views: Map<string, View> } {
  const all = [...a.positions, ...a.orders, ...a.plans]
  const syms = [...new Set(all.map((x) => x.inst.symbol))]
  const curs = [...new Set(all.map((x) => fxCurrency(x.inst.currency)).filter((c): c is string => !!c))]
  const { views } = useViews(a, [...syms, ...curs.map(fxSymbol)])
  if (a.mode === 'replay') return { a, views }
  const last = { ...a.last }, fx = { ...a.fx }
  for (const s of syms) { const v = views.get(s); if (v) last[s] = v.price }
  for (const c of curs) { const v = views.get(fxSymbol(c)); if (v) fx[c] = v.price }
  return { a: { ...a, last, fx }, views }
}

export function PositionRow({ a, p, onOpen, view }: { a: Account; p: Position; onOpen: () => void; view?: View }) {
  const v = positionValue(a, p, nowOf(a))
  return (
    <li><button type="button" className="row" onClick={onOpen}>
      <div><strong>{p.inst.name}</strong><small>{qtyF(p.qty)} Stück{p.product !== 'spot' && <> · {productName(p)}</>}{view && !view.open && ' · Börse zu'}</small></div>
      <div className="end"><strong>{eur(v)}</strong><small><Delta value={v - p.cost} text={`${eurS(v - p.cost)} (${pct(v / p.cost - 1)})`} /></small></div>
    </button></li>
  )
}

export function Depot({ account }: { account: Account }) {
  const { a, views } = useLiveAccount(account)
  const { accounts } = useRoot()
  const [open, setOpen] = useState<string | null>(null)
  const now = nowOf(a)
  const total = equity(a, now)
  const s = stats(a)
  const pos = a.positions.find((p) => p.id === open)
  const curve: [number, number][] = [...a.equity.filter((e) => e[0] < now), [now, total]]
  return (
    <div className="stack">
      <header className="hero">
        <div className="between">
          {accounts.length > 1 ? (
            <select id="depot-wahl" aria-label="Depot wechseln" value={a.id} onChange={(e) => setRoot({ activeId: e.target.value })}>
              {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          ) : <h1>{a.name}</h1>}
          <span className="chip">{a.mode === 'replay' ? 'Zeitreise' : streaming ? 'Live' : 'Verbinde …'}</span>
        </div>
        <p className="big">{eur(total)}</p>
        <p><Delta value={total / a.start - 1} text={`${eurS(total - a.start)} (${pct(total / a.start - 1)})`} /> <span className="muted">seit Start mit {eur(a.start)}</span></p>
        {curve.length > 2 && <EquityChart data={curve} start={a.start} />}
        <dl className="stats">
          <Row k="Frei verfügbar">{eur(a.cash)}</Row>
          <Row k="Investiert">{eur(total - a.cash)}</Row>
          <Row k="Trefferquote">{s.winRate == null ? '–' : `${Math.round(s.winRate * 100)} % von ${s.closed}`}</Row>
          <Row k="Größter Rückgang">{num(s.drawdown * 100, 1)} %</Row>
        </dl>
      </header>
      <section>
        <h2>Positionen</h2>
        {a.positions.length ? (
          <ul className="list">{[...a.positions].sort((x, y) => positionValue(a, y, now) - positionValue(a, x, now)).map((p) => <PositionRow key={p.id} a={a} p={p} view={views.get(p.inst.symbol)} onOpen={() => setOpen(p.id)} />)}</ul>
        ) : <div className="empty"><p>Noch keine Position. Such dir unter Märkte einen Wert aus und platziere deine erste Order.</p><a className="btn" href="#/markt">Märkte öffnen</a></div>}
      </section>
      {a.orders.length > 0 && <section><h2>Offene Orders</h2><OrderList a={a} orders={a.orders} /></section>}
      {a.plans.length > 0 && (
        <section><h2>Sparpläne</h2><ul className="list">{a.plans.map((p) => (
          <li key={p.id} className="row"><div><strong>{p.inst.name}</strong><small>{eur(p.amount)} {p.every === 'week' ? 'wöchentlich' : 'monatlich'}, nächste Ausführung ab {date(p.nextAt, a.mode === 'replay')}</small></div>
            <button type="button" className="btn ghost" onClick={() => removePlan(p.id)}>Beenden</button></li>
        ))}</ul></section>
      )}
      {pos && <PositionSheet a={a} p={pos} view={views.get(pos.inst.symbol)} onClose={() => setOpen(null)} />}
    </div>
  )
}

export function OrderList({ a, orders }: { a: Account; orders: Order[] }) {
  return (
    <ul className="list">{orders.map((o) => {
      const buy = o.side === 1
      const lvl = o.type === 'limit' ? ` bei ${price(o.limit, o.inst.currency)}` : o.type === 'stop' ? ` bei ${price(o.stop, o.inst.currency)}`
        : o.type === 'stoplimit' ? ` ab ${price(o.stop, o.inst.currency)}, Limit ${price(o.limit, o.inst.currency)}${o.triggered ? ' (ausgelöst)' : ''}`
        : o.type === 'trailing' ? ` mit ${num(o.trailBy!, 1)} % Abstand` : ' zur nächsten Eröffnung'
      return (
        <li key={o.id} className="row"><div><strong>{o.closes ? 'Schließen' : buy ? 'Kauf' : 'Verkauf'} {o.inst.name}</strong>
          <small>{qtyF(o.qty)} Stück {productName(o)} · {TYPE[o.type]}{lvl}{o.expiresAt ? ` · gültig bis ${date(o.expiresAt - (a.mode === 'replay' ? DAY : 0), a.mode === 'replay')}` : ''}</small></div>
          <button type="button" className="btn ghost" onClick={() => cancelOrder(o.id)}>Streichen</button></li>
      )
    })}</ul>
  )
}

export function PositionSheet({ a, p, view, onClose }: { a: Account; p: Position; view?: View; onClose: () => void }) {
  const now = nowOf(a)
  const spot = view?.price ?? a.last[p.inst.symbol] ?? p.entry
  const px = mark(p, spot, now)
  const value = positionValue(a, p, now)
  const cur = p.inst.currency
  const [part, setPart] = useState<'25' | '50' | '75' | '100'>('100')
  const [sl, setSl] = useState(p.sl ? toInput(p.sl) : '')
  const [tp, setTp] = useState(p.tp ? toInput(p.tp) : '')
  const [trail, setTrail] = useState(p.trail ? toInput(p.trail) : '')
  const { busy, error, run } = useBusy()
  const s = p.side
  const n = { sl: parseNum(sl), tp: parseNum(tp), trail: parseNum(trail) }
  const eSl = sl && (!(n.sl > 0) ? 'Bitte eine Zahl eingeben' : s * (px - n.sl) <= 0 && `Muss ${s === 1 ? 'unter' : 'über'} ${price(px, cur)} liegen`)
  const eTp = tp && (!(n.tp > 0) ? 'Bitte eine Zahl eingeben' : s * (n.tp - px) <= 0 && `Muss ${s === 1 ? 'über' : 'unter'} ${price(px, cur)} liegen`)
  const eTr = trail && !(n.trail > 0 && n.trail < 100) && 'Zwischen 0 und 100 %'
  const waiting = a.orders.some((o) => o.closes === p.id)
  return (
    <Sheet title={p.inst.name} onClose={onClose}>
      <div><p className="big">{eur(value)}</p><Delta value={value - p.cost} text={`${eurS(value - p.cost)} (${pct(value / p.cost - 1)})`} /></div>
      <dl className="stats">
        <Row k="Art">{productName(p) || 'Direktkauf'}</Row>
        <Row k="Stück">{qtyF(p.qty)}</Row>
        <Row k={p.option ? 'Einstandsprämie' : 'Einstandskurs'}>{price(p.entry, cur)}</Row>
        <Row k={p.option ? 'Aktuelle Prämie' : 'Aktueller Kurs'}>{price(px, cur)}</Row>
        <Row k="Eingesetzt">{eur(p.cost)}</Row>
        {(p.product === 'lev' || (p.option && s === -1)) && <Row k="Knock-out bei">{price(knockout(p), cur)}</Row>}
        <Row k="Eröffnet">{date(p.openedAt - (a.mode === 'replay' ? 1 : 0), a.mode === 'replay')}</Row>
      </dl>
      <div className="stack tight">
        <Seg label="Anteil" value={part} onChange={setPart} options={[{ id: '25', label: '25 %' }, { id: '50', label: '50 %' }, { id: '75', label: '75 %' }, { id: '100', label: 'Alles' }]} />
        <button type="button" className="btn primary" disabled={busy || waiting} onClick={() => run(() => closePosition(p, (p.qty * Number(part)) / 100)).then((ok) => { if (ok) onClose() })}>
          {waiting ? 'Wird zur Eröffnung geschlossen' : busy ? 'Wird ausgeführt …' : `Für ca. ${eur((value * Number(part)) / 100)} ${p.product === 'spot' ? 'verkaufen' : 'schließen'}`}
        </button>
        {error && <p className="down" role="alert">{error}</p>}
      </div>
      <form className="stack tight" onSubmit={(e) => { e.preventDefault(); if (!eSl && !eTp && !eTr) { setProtection(p.id, { sl: n.sl || undefined, tp: n.tp || undefined, trail: n.trail || undefined }, px); onClose() } }}>
        <h3>Absicherung{p.option && ' (auf die Prämie)'}</h3>
        <div className="grid2">
          <Field id="p-sl" label="Stop-Loss" value={sl} onChange={setSl} unit={cur} error={eSl} />
          <Field id="p-tp" label="Gewinnziel" value={tp} onChange={setTp} unit={cur} error={eTp} />
        </div>
        <Field id="p-tr" label="Trailing-Stop" value={trail} onChange={setTrail} unit="%" error={eTr} hint="Zieht mit, sobald der Kurs zu deinen Gunsten läuft." />
        <button className="btn" disabled={!!(eSl || eTp || eTr)}>Absicherung speichern</button>
      </form>
      <a className="btn ghost" href={`#/w/${encodeURIComponent(p.inst.symbol)}`} onClick={onClose}>Chart öffnen</a>
    </Sheet>
  )
}
