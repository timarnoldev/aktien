import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PRACTICE, type Entry } from '../lib/catalog'
import { advance, DAY, equity, executeNow, knockout, newAccount, uid } from '../lib/engine'
import { date, eur, eurS, pct } from '../lib/format'
import { fetchChart, type ChartData } from '../lib/market'
import { getRoot, setRoot, TRAINING0, useRoot } from '../lib/state'
import type { Account, Bar, Instrument, Side } from '../lib/types'
import { Delta, Icon, Row, Seg, SPEEDS, useSpeed } from './bits'
import { PriceChart } from './Chart'

const SHOWN = 120
const PLAY = 60
const X: Instrument = { symbol: '?', name: 'Unbekannter Wert', type: 'EQUITY', currency: 'EUR' }
interface Round { entry: Entry; bars: Bar[]; from: number; to: number }
const cache = new Map<string, Promise<ChartData>>()

async function draw(): Promise<Round> {
  for (let i = 0; i < 6; i++) {
    const entry = PRACTICE[Math.floor(Math.random() * PRACTICE.length)]
    try {
      let p = cache.get(entry.symbol)
      if (!p) cache.set(entry.symbol, (p = fetchChart(entry.symbol, '1d', { from: 0 })))
      const all = (await p).bars
      const start = Math.floor(Math.random() * (all.length - SHOWN - PLAY))
      if (start < 0) continue
      const w = all.slice(start, start + SHOWN + PLAY)
      // Lücken in der Historie überspringen: 60 Handelstage sind knapp drei Monate
      if (w[w.length - 1][0] - w[0][0] > (SHOWN + PLAY) * 1.7 * DAY) continue
      // Alte Reihen haben teils nur Schlusskurse oder Nullwerte, die taugen nicht zum Üben
      if (w.some((b) => b[3] <= 0) || w.filter((b) => b[2] === b[3]).length > 10) continue
      // Auf 100 normiert und mit neutralen Daten, damit nichts den Wert verrät
      const k = 100 / w[SHOWN - 1][4]
      const bars = w.map((b, j): Bar => [j * DAY + DAY, b[1] * k, b[2] * k, b[3] * k, b[4] * k, 0])
      return { entry, bars, from: w[SHOWN][0], to: w[w.length - 1][0] }
    } catch { cache.delete(entry.symbol) }
  }
  throw new Error('Gerade lassen sich keine Kurse laden. Prüf deine Verbindung und versuch es noch einmal.')
}

export function Training() {
  const { training } = useRoot()
  const [round, setRound] = useState<Round | null>(null)
  const [acc, setAcc] = useState<Account | null>(null)
  const [i, setI] = useState(0)
  const [lev, setLev] = useState<'1' | '2' | '5' | '10'>('1')
  const [play, setPlay] = useState(false)
  const [speed, setSpeed] = useSpeed()
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const scored = useRef(false)

  const next = useCallback(async () => {
    setRound(null); setError(''); setPlay(false); setMsg('')
    try {
      const r = await draw()
      const t0 = r.bars[SHOWN - 1][0] + DAY
      const a = newAccount({ name: 'Training', mode: 'replay', start: getRoot().training.balance, fee: 0, now: t0, simStart: t0 })
      a.cursors['?'] = t0
      a.last['?'] = 100
      scored.current = false
      setAcc(a); setI(0); setRound(r)
    } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { void next() }, [next])

  const now = round ? round.bars[SHOWN - 1 + i][0] + DAY : 0
  const spot = round ? round.bars[SHOWN - 1 + i][4] : 0
  const p = acc?.positions[0]
  const value = acc ? equity(acc, now) : 0
  const done = !!round && i >= PLAY

  const step = useCallback(() => {
    if (!round || !acc || i >= PLAY) return
    const bar = round.bars[SHOWN + i]
    let r = advance(acc, { '?': { bars: [bar], barMs: DAY } }, {}, bar[0] + DAY)
    if (r.events.some((e) => e.kind === 'knockout')) { setMsg('Ausgeknockt. Der Einsatz ist weg.'); setPlay(false) }
    if (i + 1 >= PLAY) {
      const open = r.account.positions[0]
      if (open) r = executeNow(r.account, { id: uid(), inst: X, product: open.product, side: open.side === 1 ? -1 : 1, qty: open.qty, leverage: 1, type: 'market', protect: {}, closes: open.id, createdAt: 0 }, bar[4], bar[0] + DAY)
      if (!scored.current) {
        scored.current = true
        const end = equity(r.account, bar[0] + DAY), res = end / r.account.start - 1, hold = bar[4] / 100 - 1
        const t = getRoot().training
        setRoot({ training: { balance: end < 100 ? TRAINING0.balance : end, rounds: t.rounds + 1, wins: t.wins + (res > 0 ? 1 : 0), beat: t.beat + (res > hold ? 1 : 0), best: Math.max(t.best, res), results: [...t.results, res].slice(-30) } })
      }
      setPlay(false)
    }
    setAcc(r.account)
    setI(i + 1)
  }, [round, acc, i])
  useEffect(() => { if (play) { const t = setTimeout(step, 450 / Number(speed)); return () => clearTimeout(t) } }, [play, step, speed])

  const trade = (side: Side | 0) => {
    if (!acc || done) return
    setMsg('')
    let a = acc
    const open = a.positions[0]
    const order = { id: uid(), inst: X, product: 'lev' as const, leverage: Number(lev), type: 'market' as const, protect: {}, createdAt: now }
    if (open) a = executeNow(a, { ...order, side: open.side === 1 ? -1 : 1, qty: open.qty, closes: open.id }, spot, now).account
    if (side) a = executeNow(a, { ...order, side, qty: (a.cash * 0.999 * Number(lev)) / spot }, spot, now).account
    setAcc(a)
  }
  const shown = useMemo(() => {
    if (!round) return []
    if (i < PLAY) return round.bars.slice(0, SHOWN + i)
    return round.bars
  }, [round, i])
  const res = acc ? value / acc.start - 1 : 0
  const hold = spot / 100 - 1
  const pnl = p && acc ? value - acc.cash - p.cost : 0
  return (
    <div className="stack">
      <header className="between"><h1>Blind-Training</h1><span className="chip">{done ? 'Auflösung' : round ? `Noch ${PLAY - i} Tage` : 'Neue Runde'}</span></header>
      {error ? <div className="empty"><p role="alert">{error}</p><button type="button" className="btn" onClick={next}>Noch einmal versuchen</button></div> : <>
        {done && round ? (
          <div className="reveal"><p className="muted">Das war</p><p className="big">{round.entry.name}</p><p>{date(round.from, true)} bis {date(round.to, true)}</p></div>
        ) : <p className="muted">Ein echter Chart, Name und Zeitraum bleiben geheim. Du hast 60 Handelstage. Steigt er oder fällt er?</p>}
        <div className={round ? '' : 'loading'}>
          <PriceChart bars={shown} kind="candle" view={i < PLAY ? 100 : undefined} hideTime label={`Anonymer Chart mit ${shown.length} Tageskerzen`}
            lines={p ? [{ price: p.entry, label: p.side === 1 ? 'Long' : 'Short', tone: 'ink' }, ...(Number(p.leverage) > 1 ? [{ price: knockout(p), label: 'K.-o.', tone: 'down' as const }] : [])] : done ? [{ price: 100, label: 'Start', tone: 'ink' }] : []} />
        </div>
        {done ? <>
          <dl className="stats"><Row k="Dein Ergebnis"><Delta value={res} /></Row><Row k="Kaufen und halten"><Delta value={hold} /></Row></dl>
          <p>{res > hold ? 'Du warst besser als einfaches Halten.' : 'Einfaches Halten wäre besser gewesen.'}</p>
          <button type="button" className="btn primary" onClick={next}>Nächste Runde</button>
        </> : <div className="stack tight play">
          <div className="between"><strong>{eur(value || training.balance)}</strong>{p ? <span>{p.side === 1 ? 'Long' : 'Short'} ×{p.leverage} <Delta value={pnl} text={eurS(pnl)} /></span> : <span className="muted">{msg || 'Keine Position'}</span>}</div>
          {!p && <Seg label="Hebel" value={lev} onChange={setLev} options={(['1', '2', '5', '10'] as const).map((id) => ({ id, label: `×${id}` }))} />}
          <div className="grid2">
            {p ? <><button type="button" className="btn" onClick={() => trade(0)}>Schließen</button><button type="button" className="btn" onClick={() => trade(p.side === 1 ? -1 : 1)}>Drehen auf {p.side === 1 ? 'Short' : 'Long'}</button></>
              : <><button type="button" className="btn primary" data-tone="up" disabled={!round} onClick={() => trade(1)}>Long, steigt</button><button type="button" className="btn primary" data-tone="down" disabled={!round} onClick={() => trade(-1)}>Short, fällt</button></>}
          </div>
          <div className="nextday">
            <button type="button" className="btn" disabled={!round || play} onClick={step}>Nächster Tag</button>
            <button type="button" className="btn icon" disabled={!round} aria-label={play ? 'Anhalten' : 'Abspielen'} onClick={() => setPlay(!play)}><Icon name={play ? 'pause' : 'play'} fill={!play} /></button>
          </div>
          <Seg label="Abspieltempo" value={speed} onChange={setSpeed} options={SPEEDS.map((id) => ({ id, label: `Tempo ×${id}` }))} />
        </div>}
      </>}
      <section><h2>Deine Bilanz</h2>
        <dl className="stats">
          <Row k="Trainingskonto">{eur(training.balance)}</Row><Row k="Runden">{training.rounds}</Row>
          <Row k="Im Plus beendet">{training.rounds ? `${Math.round((training.wins / training.rounds) * 100)} %` : '–'}</Row>
          <Row k="Besser als Halten">{training.rounds ? `${Math.round((training.beat / training.rounds) * 100)} %` : '–'}</Row>
          <Row k="Beste Runde">{training.rounds ? pct(training.best) : '–'}</Row>
        </dl>
      </section>
    </div>
  )
}
