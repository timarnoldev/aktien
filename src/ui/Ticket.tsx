import { useEffect, useMemo, useState } from 'react'
import { MAX_LEVERAGE } from '../lib/catalog'
import { DAY, halfSpread, marginPerUnit, optionPrice, uid, volatility } from '../lib/engine'
import { date, eur, num, parseNum, price, qtyF, toInput } from '../lib/format'
import { ensureFx, fxNow } from '../lib/market'
import { nowOf } from '../lib/state'
import { addPlan, DURATIONS, expiresAt, place } from '../lib/trade'
import type { Account, Instrument, OptionSpec, OrderType, Side } from '../lib/types'
import { Field, Row, Seg, Sheet, useBusy } from './bits'

type Tab = 'spot' | 'lev' | 'option' | 'plan'
const TERMS = [{ id: '7', label: '1 Wo.' }, { id: '30', label: '1 Mon.' }, { id: '91', label: '3 Mon.' }, { id: '182', label: '6 Mon.' }, { id: '365', label: '1 Jahr' }]
const HELP: Record<OrderType, string> = {
  market: 'Sofort zum nächsten verfügbaren Kurs.',
  limit: 'Nur zu diesem Kurs oder besser.',
  stop: 'Wird zur Market-Order, sobald der Kurs die Marke erreicht.',
  stoplimit: 'Wird an der Stop-Marke aktiv und füllt dann nur bis zum Limit.',
  trailing: 'Folgt dem Kurs mit festem Abstand und löst bei der Trendwende aus.',
}

export function Ticket({ a, inst, spot, open, closes, onClose }: { a: Account; inst: Instrument; spot: number; open: boolean; closes: number[]; onClose: () => void }) {
  const direct = inst.type !== 'INDEX' && inst.type !== 'CURRENCY'
  const tradable = inst.type !== 'MUTUALFUND'
  const [tab, setTab] = useState<Tab>(direct ? 'spot' : 'lev')
  const [dir, setDir] = useState<'long' | 'short'>('long')
  const [lev, setLev] = useState(Math.min(5, MAX_LEVERAGE[inst.type]))
  const [kind, setKind] = useState<'call' | 'put'>('call')
  const [write, setWrite] = useState<'buy' | 'write'>('buy')
  const [term, setTerm] = useState('91')
  const [money, setMoney] = useState(100)
  const [type, setType] = useState<OrderType>('market')
  const [limit, setLimit] = useState('')
  const [stop, setStop] = useState('')
  const [trailBy, setTrailBy] = useState('5')
  const [unit, setUnit] = useState<'eur' | 'qty'>('eur')
  const [amount, setAmount] = useState('')
  const [sl, setSl] = useState('')
  const [tp, setTp] = useState('')
  const [trail, setTrail] = useState('')
  const [days, setDays] = useState('30')
  const [every, setEvery] = useState<'month' | 'week'>('month')
  const [, loaded] = useState(0)
  const { busy, error, run } = useBusy()
  useEffect(() => { ensureFx(a, inst.currency).then(() => loaded((n) => n + 1), () => {}) }, [inst.currency, a.simTime])

  const cur = inst.currency
  const now = nowOf(a)
  const side: Side = tab === 'lev' ? (dir === 'long' ? 1 : -1) : tab === 'option' && write === 'write' ? -1 : 1
  const iv = useMemo(() => volatility(closes, inst.type === 'CRYPTOCURRENCY' ? 365 : 252), [closes, inst.type])
  // Verfall auf einen festen Tag legen, damit sich die Order während der Eingabe nicht verändert
  const option: OptionSpec | undefined = tab === 'option' ? { kind, strike: Number(((spot * money) / 100).toPrecision(4)), expiry: (Math.ceil(now / DAY) + Number(term)) * DAY, iv } : undefined
  const greek = option && optionPrice(option, spot, now)
  const px = greek ? greek.price : spot
  const N = { limit: parseNum(limit), stop: parseNum(stop), trailBy: parseNum(trailBy), sl: parseNum(sl), tp: parseNum(tp), trail: parseNum(trail) }
  const ref = type === 'limit' || type === 'stoplimit' ? N.limit || px : type === 'stop' ? N.stop || px : px
  const product = tab === 'plan' ? 'spot' : tab
  const fx = fxNow(a, cur)
  const fillPx = ref * (type === 'limit' || type === 'stoplimit' ? 1 : 1 + side * halfSpread({ inst, option }))
  const per = marginPerUnit({ product, side, leverage: lev }, fillPx, spot) * fx
  const raw = parseNum(amount)
  const qty = unit === 'eur' ? Math.floor((Math.max(0, raw - a.fee) / per) * 1e6) / 1e6 : raw
  const cost = qty * per + a.fee
  const ko = product === 'lev' ? fillPx * (1 - side / lev) : 0
  const word = side === 1 ? ['unter', 'über'] : ['über', 'unter']

  const err = {
    limit: (type === 'limit' || type === 'stoplimit') && limit && !(N.limit > 0) && 'Bitte eine Zahl eingeben',
    stop: (type === 'stop' || type === 'stoplimit') && stop && (!(N.stop > 0) ? 'Bitte eine Zahl eingeben' : side * (N.stop - px) <= 0 && `Muss ${word[1]} dem aktuellen Kurs liegen`),
    trailBy: type === 'trailing' && !(N.trailBy > 0 && N.trailBy < 100) && 'Zwischen 0 und 100 %',
    sl: sl && (!(N.sl > 0) ? 'Bitte eine Zahl eingeben' : side * (ref - N.sl) <= 0 ? `Muss ${word[0]} ${price(ref, cur)} liegen` : ko > 0 && side * (N.sl - ko) <= 0 && 'Liegt hinter dem Knock-out'),
    tp: tp && (!(N.tp > 0) ? 'Bitte eine Zahl eingeben' : side * (N.tp - ref) <= 0 && `Muss ${word[1]} ${price(ref, cur)} liegen`),
    trail: trail && !(N.trail > 0 && N.trail < 100) && 'Zwischen 0 und 100 %',
    amount: amount && (!(raw > 0) ? 'Bitte eine Zahl eingeben' : !Number.isFinite(per) ? `Wechselkurs für ${cur} wird geladen` : !(qty > 0) ? 'Zu wenig für die Gebühr' : tab !== 'plan' && cost > a.cash + 0.005 && `Verfügbar sind ${eur(a.cash)}`),
  }
  const incomplete = !amount || ((type === 'limit' || type === 'stoplimit') && !limit) || ((type === 'stop' || type === 'stoplimit') && !stop)
  const plan = tab === 'plan'
  const invalid = plan ? !(raw > a.fee) : incomplete || Object.values(err).some(Boolean) || !(qty > 0) || !Number.isFinite(cost)

  const submit = () => run(async () => {
    if (plan) await addPlan({ id: uid(), inst, amount: raw, every })
    else await place({
      id: uid(), inst, product, side, qty, leverage: product === 'lev' ? lev : 1, option, type, createdAt: now, expiresAt: expiresAt(now, Number(days)),
      ...((type === 'limit' || type === 'stoplimit') && { limit: N.limit }), ...((type === 'stop' || type === 'stoplimit') && { stop: N.stop }), ...(type === 'trailing' && { trailBy: N.trailBy }),
      protect: { ...(N.sl > 0 && { sl: N.sl }), ...(N.tp > 0 && { tp: N.tp }), ...(N.trail > 0 && { trail: N.trail }) },
    })
  }).then((ok) => { if (ok) onClose() })
  const reset = (t: Tab) => { setTab(t); setSl(''); setTp(''); setLimit(''); setStop(''); if (t === 'plan') setUnit('eur') }
  const share = (f: number) => { setUnit('eur'); setAmount(toInput(Math.floor(a.cash * f * 100) / 100)) }
  const chip = (set: (s: string) => void, f: number) => <button type="button" key={f} onClick={() => set(toInput(ref * (1 + (f * side) / 100)))}>{f * side > 0 ? '+' : '−'}{Math.abs(f)} %</button>
  const action = plan ? 'Sparplan anlegen' : tab === 'spot' ? 'Kaufen' : tab === 'lev' ? (dir === 'long' ? 'Long eröffnen' : 'Short eröffnen') : `${kind === 'call' ? 'Call' : 'Put'} ${write === 'buy' ? 'kaufen' : 'schreiben'}`

  return (
    <Sheet title={inst.name} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (!invalid) void submit() }}>
        <Seg<Tab> label="Produkt" value={tab} onChange={reset} options={[...(direct ? [{ id: 'spot' as const, label: 'Direkt' }] : []), ...(tradable ? [{ id: 'lev' as const, label: 'Hebel' }, { id: 'option' as const, label: 'Option' }] : []), ...(direct ? [{ id: 'plan' as const, label: 'Sparplan' }] : [])]} />

        {tab === 'lev' && <div className="stack tight">
          <Seg label="Richtung" value={dir} onChange={(d) => { setDir(d); setSl(''); setTp(''); setStop('') }} options={[{ id: 'long', label: 'Long, steigt', tone: 'up' }, { id: 'short', label: 'Short, fällt', tone: 'down' }]} />
          <div className="field"><label htmlFor="hebel">Hebel <output>×{lev}</output></label>
            <input id="hebel" type="range" min="1" max={MAX_LEVERAGE[inst.type]} value={lev} onChange={(e) => setLev(Number(e.target.value))} /></div>
        </div>}

        {option && greek && <div className="stack tight">
          <Seg label="Optionsart" value={kind} onChange={setKind} options={[{ id: 'call', label: 'Call, steigt', tone: 'up' }, { id: 'put', label: 'Put, fällt', tone: 'down' }]} />
          <Seg label="Kaufen oder schreiben" value={write} onChange={(w) => { setWrite(w); setSl(''); setTp('') }} options={[{ id: 'buy', label: 'Kaufen' }, { id: 'write', label: 'Schreiben' }]} />
          <Seg label="Laufzeit" value={term} onChange={setTerm} options={TERMS} />
          <div className="field"><label htmlFor="strike">Basispreis <output>{price(option.strike, cur)} ({money} %)</output></label>
            <input id="strike" type="range" min="70" max="130" step="1" value={money} onChange={(e) => setMoney(Number(e.target.value))} /></div>
          <dl className="stats">
            <Row k="Prämie je Stück">{price(greek.price, cur)}</Row>
            <Row k="Delta">{num(greek.delta, 2)}</Row>
            <Row k="Gewinnschwelle">{price(option.strike + (kind === 'call' ? 1 : -1) * greek.price, cur)}</Row>
            <Row k="Verfall">{date(option.expiry, true)}</Row>
          </dl>
          <small className="muted">Modellpreis nach Black-Scholes mit {num(iv * 100, 0)} % Schwankungsbreite. 1 Option entspricht 1 Stück des Basiswerts.{write === 'write' && ' Als Schreiber bekommst du die Prämie und hinterlegst eine Sicherheit.'}</small>
        </div>}

        {plan && <Seg label="Rhythmus" value={every} onChange={setEvery} options={[{ id: 'month', label: 'Monatlich' }, { id: 'week', label: 'Wöchentlich' }]} />}

        {!plan && <div className="stack tight">
          <div className="field"><label htmlFor="ordertyp">Orderart</label>
            <select id="ordertyp" value={type} onChange={(e) => setType(e.target.value as OrderType)}>
              <option value="market">Market</option><option value="limit">Limit</option><option value="stop">Stop</option><option value="stoplimit">Stop-Limit</option><option value="trailing">Trailing-Stop</option>
            </select><small className="muted">{HELP[type]}</small></div>
          <div className="grid2">
            {(type === 'stop' || type === 'stoplimit') && <Field id="stop" label="Stop-Marke" value={stop} onChange={setStop} unit={cur} error={err.stop} hint={`Aktuell ${price(px, cur)}`} />}
            {(type === 'limit' || type === 'stoplimit') && <Field id="limit" label="Limit" value={limit} onChange={setLimit} unit={cur} error={err.limit} hint={`Aktuell ${price(px, cur)}`} />}
            {type === 'trailing' && <Field id="abstand" label="Abstand" value={trailBy} onChange={setTrailBy} unit="%" error={err.trailBy} />}
          </div>
          {type !== 'market' && <Seg label="Gültigkeit" value={days} onChange={setDays} options={DURATIONS.map((d) => ({ id: String(d.days), label: d.label }))} />}
        </div>}

        <div className="stack tight">
          <Field id="betrag" label={plan ? 'Sparrate' : unit === 'eur' ? 'Einsatz' : 'Stückzahl'} value={amount} onChange={setAmount} unit={unit === 'eur' ? '€' : 'Stück'} error={err.amount}
            hint={plan ? 'Startet mit dem nächsten Kurs.' : unit === 'eur' ? (qty > 0 ? `≈ ${qtyF(qty)} Stück` : `Verfügbar ${eur(a.cash)}`) : qty > 0 ? `≈ ${eur(cost)}` : undefined} />
          {!plan && <div className="chips">
            {[0.1, 0.25, 0.5, 1].map((f) => <button type="button" key={f} onClick={() => share(f)}>{f === 1 ? 'Alles' : `${f * 100} %`}</button>)}
            <button type="button" onClick={() => { setUnit(unit === 'eur' ? 'qty' : 'eur'); setAmount(unit === 'eur' ? (qty > 0 ? toInput(qty) : '') : cost > 0 ? toInput(Math.round(cost * 100) / 100) : '') }}>{unit === 'eur' ? 'In Stück' : 'In Euro'}</button>
          </div>}
        </div>

        {!plan && <details><summary>Stop-Loss und Gewinnziel{(sl || tp || trail) && ' (gesetzt)'}</summary>
          <div className="stack tight">
            <Field id="sl" label={option ? 'Stop-Loss (Prämie)' : 'Stop-Loss'} value={sl} onChange={setSl} unit={cur} error={err.sl} />
            <div className="chips">{(option ? [-20, -50] : [-2, -5, -10]).map((f) => chip(setSl, f))}</div>
            <Field id="tp" label={option ? 'Gewinnziel (Prämie)' : 'Gewinnziel'} value={tp} onChange={setTp} unit={cur} error={err.tp} />
            <div className="chips">{(option ? [50, 90] : [5, 10, 20]).map((f) => chip(setTp, f))}</div>
            <Field id="trail" label="Trailing-Stop" value={trail} onChange={setTrail} unit="%" error={err.trail} />
          </div></details>}

        {!plan && qty > 0 && Number.isFinite(cost) && <dl className="stats">
          <Row k={side === -1 && option ? 'Sicherheit und Gebühr' : 'Gesamt'}>{eur(cost)}</Row>
          <Row k="davon Gebühr">{eur(a.fee)}</Row>
          {product === 'lev' && <><Row k="Bewegtes Volumen">{eur(cost * lev - a.fee * lev)}</Row><Row k="Knock-out bei">{price(ko, cur)}</Row></>}
        </dl>}
        {!open && <p className="note">Die Börse ist geschlossen. {type === 'market' ? 'Deine Order wird zur nächsten Eröffnung ausgeführt.' : 'Deine Order wird mit der nächsten Eröffnung aktiv.'}</p>}
        {error && <p className="down" role="alert">{error}</p>}
        <button className="btn primary submit" data-tone={side === -1 && tab === 'lev' ? 'down' : undefined} disabled={invalid || busy}>{busy ? 'Wird übermittelt …' : action}</button>
      </form>
    </Sheet>
  )
}
