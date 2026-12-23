import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { DAY } from '../lib/engine'
import { dateLong, dateTime, eur, eurS, kindLabel, productName } from '../lib/format'
import { announce, stepReplay } from '../lib/market'
import { getActive, setRecap, toast, useAccount, useRecap, useRoot, useToasts } from '../lib/state'
import type { Account } from '../lib/types'
import { Asset } from './Asset'
import { Delta, Icon, Sheet, SPEEDS, useSpeed } from './bits'
import { Depot } from './Depot'
import { History } from './History'
import { Market } from './Market'
import { More, NewAccount } from './More'
import { Training } from './Training'

const useHash = () => useSyncExternalStore((l) => { addEventListener('hashchange', l); return () => removeEventListener('hashchange', l) }, () => location.hash)
const TABS = [['depot', 'Depot'], ['markt', 'Märkte'], ['training', 'Training'], ['verlauf', 'Verlauf'], ['mehr', 'Mehr']] as const

export function App() {
  const hash = useHash()
  const root = useRoot()
  const account = useAccount()
  const [, page = 'depot', arg] = hash.split('/')
  const mode = page === 'training' ? 'training' : account?.mode ?? 'live'
  useEffect(() => { document.documentElement.dataset.mode = mode }, [mode])
  useEffect(() => { scrollTo(0, 0) }, [hash])
  const welcome = !root.accounts.length && page !== 'training'
  return (
    <div className="app">
      <nav className="tabs" aria-label="Hauptnavigation">
        {TABS.map(([id, label]) => (
          <a key={id} href={`#/${id}`} aria-current={page === id || (id === 'markt' && page === 'w') ? 'page' : undefined}><Icon name={id} /><span>{label}</span></a>
        ))}
      </nav>
      <main>
        {welcome ? <Welcome /> : page === 'training' ? <Training /> : page === 'mehr' ? <More />
          : !account ? <More /> : page === 'markt' ? <Market account={account} />
          : page === 'w' && arg ? <Asset key={arg + account.id} symbol={decodeURIComponent(arg)} account={account} />
          : page === 'verlauf' ? <History account={account} /> : <Depot account={account} />}
      </main>
      {account?.mode === 'replay' && page !== 'training' && page !== 'mehr' && <TimeBar key={account.id} account={account} />}
      <RecapSheet />
      <Toasts />
    </div>
  )
}

function Welcome() {
  return (
    <section className="welcome stack">
      <div>
        <h1>Handeln lernen, ohne Geld zu verlieren</h1>
        <p className="lead">Leg dein Startbudget fest. Handle mit echten Kursen von heute oder reise zurück in einen Börsentag, dessen Ausgang du noch nicht kennst.</p>
      </div>
      <NewAccount onDone={() => { location.hash = '#/markt' }} />
      <p className="muted">Lieber erst ausprobieren? Im <a href="#/training">Blind-Training</a> handelst du anonyme Charts, ganz ohne Depot.</p>
    </section>
  )
}

function TimeBar({ account }: { account: Account }) {
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState(false)
  const [speed, setSpeed] = useSpeed()
  const tempo = useRef(speed)
  tempo.current = speed
  const step = async (days: number) => {
    const a = getActive()
    if (a?.mode !== 'replay') return false
    try {
      const ev = await stepReplay(a, a.simTime! + days * DAY)
      announce(ev)
      // Beim Abspielen anhalten, wenn etwas passiert, das eine Entscheidung verdient
      return !ev.some((e) => ['sl', 'tp', 'trail', 'knockout', 'expiry', 'rejected'].includes(e.kind))
    } catch (e) { toast(e instanceof Error ? e.message : 'Kurse nicht erreichbar', true); return false }
  }
  useEffect(() => {
    if (!playing) return
    let on = true
    void (async () => {
      while (on) {
        const [ok] = await Promise.all([step(1), new Promise((r) => setTimeout(r, 650 / Number(tempo.current)))])
        if (!ok) { if (on) setPlaying(false); return }
      }
    })()
    return () => { on = false }
  }, [playing])
  const jump = async (d: number) => { if (busy) return; setBusy(true); await step(d); setBusy(false) }
  return (
    <div className="timebar" role="group" aria-label="Zeitreise steuern">
      <time dateTime={new Date(account.simTime! - DAY).toISOString().slice(0, 10)}>{dateLong(account.simTime! - DAY)}</time>
      <button type="button" className="icon" aria-label={playing ? 'Anhalten' : 'Abspielen'} onClick={() => setPlaying(!playing)}><Icon name={playing ? 'pause' : 'play'} fill={!playing} /></button>
      {playing ? SPEEDS.map((s) => (
        <button key={s} type="button" className="speed" aria-pressed={s === speed} aria-label={`Tempo ${s}-fach`} onClick={() => setSpeed(s)}>×{s}</button>
      )) : ([['Tag', 1], ['Woche', 7], ['Monat', 30]] as const).map(([l, d]) => (
        <button key={l} type="button" disabled={busy} onClick={() => jump(d)} aria-label={`Einen ${l} weiter`.replace('Einen Woche', 'Eine Woche')}>+1 {l}</button>
      ))}
    </div>
  )
}

function RecapSheet() {
  const r = useRecap()
  if (!r) return null
  return (
    <Sheet title="Während du weg warst" onClose={() => setRecap(null)}>
      <p className="muted">Seit {dateTime(r.since)} wurden alle Kurse nachgerechnet.</p>
      {r.items.map((i) => (
        <section key={i.account} className="stack tight">
          <div className="between"><h3>{i.account}</h3><strong>{eur(i.after)}</strong></div>
          <div className="between"><span className="muted">Veränderung</span><Delta value={i.after - i.before} text={eurS(i.after - i.before)} /></div>
          {i.events.length ? (
            <ul className="list">{i.events.slice(-30).reverse().map((e) => (
              <li key={e.id} className="row"><div><strong>{kindLabel(e)}</strong><small>{[e.inst.name, productName(e)].filter(Boolean).join(' ')}, {dateTime(e.t)}</small></div>
                <div className="end">{e.pnl !== undefined ? <Delta value={e.pnl} text={eurS(e.pnl)} /> : e.cash ? eurS(e.cash) : ''}</div></li>
            ))}</ul>
          ) : <p className="muted">Keine Order ausgelöst.</p>}
        </section>
      ))}
    </Sheet>
  )
}

function Toasts() {
  const t = useToasts()
  return <div className="toasts" role="status">{t.map((x) => <div key={x.id} className={x.bad ? 'bad' : ''}>{x.text}</div>)}</div>
}
