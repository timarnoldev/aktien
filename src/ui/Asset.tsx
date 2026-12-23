import { useEffect, useMemo, useState } from 'react'
import { known, TYPE_LABEL } from '../lib/catalog'
import { DAY, knockout } from '../lib/engine'
import { dateTime, num, price } from '../lib/format'
import { fetchChart, loadHistory, useViews, visibleBars, type ChartData } from '../lib/market'
import { setRoot, useRoot } from '../lib/state'
import type { Account, Bar, Instrument } from '../lib/types'
import { Delta, Icon, Row, Seg } from './bits'
import { PriceChart, type Line } from './Chart'
import { OrderList, PositionRow, PositionSheet, useLiveAccount } from './Depot'
import { Ticket } from './Ticket'

type Range = '1T' | '1W' | '1M' | '6M' | '1J' | '5J' | 'Max'
const LIVE: Record<Range, [string, string]> = { '1T': ['1d', '5m'], '1W': ['5d', '15m'], '1M': ['1mo', '1h'], '6M': ['6mo', '1d'], '1J': ['1y', '1d'], '5J': ['5y', '1wk'], Max: ['max', '1mo'] }
const REPLAY: Partial<Record<Range, number>> = { '1M': 23, '6M': 130, '1J': 260, '5J': 1300, Max: 100000 }

export function Asset({ symbol, account }: { symbol: string; account: Account }) {
  const replay = account.mode === 'replay'
  const { watch } = useRoot()
  const { a } = useLiveAccount(account)
  const { views, loading } = useViews(account, [symbol])
  const v = views.get(symbol)
  const [range, setRange] = useState<Range>(replay ? '6M' : '1T')
  const [kind, setKind] = useState<'candle' | 'line'>('candle')
  const [data, setData] = useState<{ key: string; d: ChartData } | null>(null)
  const [daily, setDaily] = useState<Bar[]>([])
  const [error, setError] = useState('')
  const [ticket, setTicket] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    let on = true
    setError('')
    const load = () => (replay ? loadHistory(account, symbol) : fetchChart(symbol, LIVE[range][1], { range: LIVE[range][0] }))
      .then((d) => { if (on) setData({ key: replay ? 'r' : range, d }) }).catch((e) => { if (on) setError(e.message) })
    void load()
    const t = !replay && range === '1T' ? setInterval(load, 60000) : undefined
    return () => { on = false; clearInterval(t) }
  }, [symbol, replay ? 'r' : range, account.id])
  useEffect(() => {
    // Tagesschlüsse für die Schwankungsbreite, aus der Optionspreise entstehen
    if (!replay) fetchChart(symbol, '1d', { range: '6mo' }).then((d) => setDaily(d.bars)).catch(() => {})
  }, [symbol, replay])

  const bars = useMemo(() => {
    if (!data) return []
    if (replay) return visibleBars(data.d, account.simTime!)
    const b = data.d.bars.filter((x) => x[0] <= (v?.time ?? Infinity))
    const last = b.at(-1)
    // Den laufenden Kurs in die letzte Kerze einrechnen
    if (last && v && v.time > data.d.meta.time) b[b.length - 1] = [last[0], last[1], Math.max(last[2], v.price), Math.min(last[3], v.price), v.price, last[5]]
    return b
  }, [data, v?.price, v?.time, account.simTime, replay])
  const hist = replay ? bars : daily
  const positions = a.positions.filter((p) => p.inst.symbol === symbol)
  const orders = a.orders.filter((o) => o.inst.symbol === symbol)
  const lines: Line[] = [
    ...positions.filter((p) => !p.option).flatMap((p): Line[] => [
      { price: p.entry, label: 'Einstand', tone: 'ink' },
      ...(p.sl ? [{ price: p.sl, label: 'Stop', tone: 'down' as const }] : []),
      ...(p.trail ? [{ price: p.ref * (1 - (p.side * p.trail) / 100), label: 'Trailing', tone: 'down' as const }] : []),
      ...(p.tp ? [{ price: p.tp, label: 'Ziel', tone: 'up' as const }] : []),
      ...(p.product === 'lev' ? [{ price: knockout(p), label: 'K.-o.', tone: 'down' as const }] : []),
    ]),
    ...orders.filter((o) => !o.option).flatMap((o): Line[] => [
      ...(o.limit ? [{ price: o.limit, label: 'Limit', tone: 'ink' as const }] : []), ...(o.stop ? [{ price: o.stop, label: 'Stop-Order', tone: 'ink' as const }] : [])]),
  ]
  const name = known(symbol)?.name ?? v?.name ?? symbol
  const saved = watch.some((w) => w.symbol === symbol)
  const year = hist.filter((b) => b[0] > (hist.at(-1)?.[0] ?? 0) - 365 * DAY)
  const pos = positions.find((p) => p.id === open)
  const inst: Instrument | null = v ? { symbol, name, type: v.type, currency: v.currency } : null
  return (
    <div className="stack">
      <header className="asset-head">
        <button type="button" className="icon" aria-label="Zurück" onClick={() => (history.length > 1 ? history.back() : (location.hash = '#/markt'))}><Icon name="back" /></button>
        <div><h1>{name}</h1><p className="muted">{symbol}{v && ` · ${TYPE_LABEL[v.type] ?? v.type} · ${v.exchange}`}</p></div>
        <button type="button" className="icon" aria-pressed={saved} aria-label={saved ? 'Nicht mehr merken' : 'Merken'} disabled={!v}
          onClick={() => setRoot({ watch: saved ? watch.filter((w) => w.symbol !== symbol) : [...watch, { symbol, name, type: v!.type }] })}><Icon name="star" fill={saved} /></button>
      </header>
      {v ? (
        <div><p className="big">{price(v.price, v.currency)}</p>
          <p><Delta value={v.prev ? v.price / v.prev - 1 : null} /> <span className="muted">{replay ? 'zum Vortag' : `${v.open ? 'Stand' : 'Börse geschlossen, letzter Kurs'} ${dateTime(v.time)}`}</span></p></div>
      ) : <p className="muted">{loading ? 'Kurs wird geladen …' : replay ? 'An diesem Tag wurde der Wert noch nicht gehandelt.' : 'Kein Kurs verfügbar.'}</p>}
      <div className="stack tight">
        <div className="chart-ctl">
          <Seg label="Zeitraum" value={range} onChange={setRange} options={(Object.keys(LIVE) as Range[]).filter((r) => !replay || REPLAY[r]).map((id) => ({ id, label: id }))} />
          <Seg label="Darstellung" value={kind} onChange={setKind} options={[{ id: 'candle', label: 'Kerzen' }, { id: 'line', label: 'Linie' }]} />
        </div>
        {error && !bars.length ? <p className="empty down" role="alert">{error}</p>
          : <PriceChart bars={bars} kind={kind} lines={lines} intraday={!replay && ['1T', '1W', '1M'].includes(range)} view={replay ? REPLAY[range] : undefined} label={`Kursverlauf ${name}, ${bars.length} Kerzen`} />}
      </div>
      {(positions.length > 0 || orders.length > 0) && (
        <section><h2>In deinem Depot</h2>
          {positions.length > 0 && <ul className="list">{positions.map((p) => <PositionRow key={p.id} a={a} p={p} view={v} onOpen={() => setOpen(p.id)} />)}</ul>}
          {orders.length > 0 && <OrderList a={a} orders={orders} />}
        </section>
      )}
      {year.length > 1 && v && (
        <dl className="stats">
          <Row k={replay ? '52-Wochen-Hoch' : '6-Monats-Hoch'}>{price(Math.max(...year.map((b) => b[2])), v.currency)}</Row>
          <Row k={replay ? '52-Wochen-Tief' : '6-Monats-Tief'}>{price(Math.min(...year.map((b) => b[3])), v.currency)}</Row>
          <Row k="Volumen zuletzt">{num(hist.at(-1)?.[5] ?? 0, 0)}</Row>
        </dl>
      )}
      {inst && v && <div className="cta"><button type="button" className="btn primary" onClick={() => setTicket(true)}>Handeln</button></div>}
      {ticket && inst && v && <Ticket a={a} inst={inst} spot={v.price} open={v.open} closes={hist.map((b) => b[4])} onClose={() => setTicket(false)} />}
      {pos && <PositionSheet a={a} p={pos} view={v} onClose={() => setOpen(null)} />}
    </div>
  )
}
