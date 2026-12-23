import { useState } from 'react'
import { stats } from '../lib/engine'
import { date, dateTime, eur, eurS, kindLabel, num, price, productName, qtyF } from '../lib/format'
import type { Account } from '../lib/types'
import { Delta, Row, Seg } from './bits'

export function History({ account: a }: { account: Account }) {
  const [f, setF] = useState<'all' | 'closed'>('all')
  const [n, setN] = useState(60)
  const s = stats(a)
  const items = a.trades.filter((t) => f === 'all' || t.pnl !== undefined).reverse()
  return (
    <div className="stack">
      <h1>Verlauf</h1>
      <dl className="stats">
        <Row k="Realisierter Gewinn"><Delta value={s.realized} text={eurS(s.realized)} /></Row>
        <Row k="Dividenden">{eur(s.dividends)}</Row>
        <Row k="Trefferquote">{s.winRate == null ? '–' : `${Math.round(s.winRate * 100)} %`}</Row>
        <Row k="Profitfaktor">{s.factor == null ? '–' : num(s.factor, 2)}</Row>
      </dl>
      <Seg label="Filter" value={f} onChange={setF} options={[{ id: 'all', label: 'Alle Buchungen' }, { id: 'closed', label: 'Abgeschlossene Trades' }]} />
      {items.length ? (
        <ul className="list">{items.slice(0, n).map((t) => (
          <li key={t.id} className="row"><div><strong>{t.inst.name}</strong>
            <small>{kindLabel(t)} · {a.mode === 'replay' ? date(t.t - (t.kind === 'open' || t.kind === 'close' ? 1 : 0), true) : dateTime(t.t)}</small>
            <small>{t.kind === 'split' ? `Verhältnis ${num(t.price, 0)}:1` : `${qtyF(t.qty)} Stück ${productName(t)}${t.price ? ` zu ${price(t.price, t.inst.currency)}` : ''}`}</small></div>
            <div className="end"><strong>{t.cash ? eurS(t.cash) : ''}</strong>{t.pnl !== undefined && <small><Delta value={t.pnl} text={eurS(t.pnl)} /></small>}</div></li>
        ))}</ul>
      ) : <p className="empty">Noch nichts gebucht. Käufe, Verkäufe, Dividenden und ausgelöste Stops erscheinen hier.</p>}
      {items.length > n && <button type="button" className="btn ghost" onClick={() => setN(n + 100)}>Mehr anzeigen</button>}
    </div>
  )
}
