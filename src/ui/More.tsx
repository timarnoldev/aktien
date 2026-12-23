import { useEffect, useRef, useState } from 'react'
import { SCENARIOS } from '../lib/catalog'
import { DAY, newAccount } from '../lib/engine'
import { date, eur, parseNum } from '../lib/format'
import { exportJson, importJson, resetAll, setRoot, storageFull, toast, useRoot } from '../lib/state'
import { Field, Seg } from './bits'

interface InstallEvent extends Event { prompt(): Promise<void> }
let install: InstallEvent | null = null
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); install = e as InstallEvent; dispatchEvent(new Event('installable')) })

export function NewAccount({ onDone }: { onDone: () => void }) {
  const { accounts } = useRoot()
  const [mode, setMode] = useState<'live' | 'replay'>('live')
  const [budget, setBudget] = useState('10000')
  const [fee, setFee] = useState<'0' | '1' | '5'>('1')
  const [scene, setScene] = useState('corona')
  const [own, setOwn] = useState('2015-01-05')
  const n = parseNum(budget)
  const ownMs = Date.parse(own + 'T00:00:00Z')
  const badDate = mode === 'replay' && scene === 'own' && !(ownMs >= Date.UTC(1985, 0, 1) && ownMs < Date.now() - 7 * DAY)
  const create = () => {
    // Zufallsstart ohne Hinweis auf die Phase, mindestens ein Jahr vor heute
    const day = scene === 'own' ? ownMs : scene === 'random' ? Math.floor((Date.UTC(2004, 0, 1) + Math.random() * (Date.now() - 365 * DAY - Date.UTC(2004, 0, 1))) / DAY) * DAY : SCENARIOS.find((s) => s.id === scene)!.date
    const base = mode === 'live' ? 'Live-Depot' : scene === 'own' || scene === 'random' ? `Zeitreise ab ${date(day, true)}` : SCENARIOS.find((s) => s.id === scene)!.name
    let name = base
    for (let i = 2; accounts.some((a) => a.name === name); i++) name = `${base} ${i}`
    const weekday = new Date(day).getUTCDay()
    const start = day + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0) * DAY + DAY
    const a = newAccount({ name, mode, start: n, fee: Number(fee), now: mode === 'live' ? Date.now() : start, ...(mode === 'replay' && { simStart: start }) })
    setRoot({ accounts: [...accounts, a], activeId: a.id })
    onDone()
  }
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); if (n >= 100 && !badDate) create() }}>
      <Seg label="Modus" value={mode} onChange={setMode} options={[{ id: 'live', label: 'Live' }, { id: 'replay', label: 'Zeitreise' }]} />
      <p className="muted">{mode === 'live' ? 'Echte Kurse von heute. Orders, Stops und Sparpläne laufen weiter, auch wenn die App zu ist, und werden beim nächsten Öffnen nachgerechnet.' : 'Starte an einem Tag in der Vergangenheit und spul Tag für Tag vor. Du siehst nur, was man damals wissen konnte.'}</p>
      {mode === 'replay' && <fieldset className="scenes"><legend>Startpunkt</legend>
        {[...SCENARIOS, { id: 'random', name: 'Zufälliger Tag', hint: 'Irgendwann seit 2004' }, { id: 'own', name: 'Eigenes Datum', hint: 'Frei wählbar ab 1985' }].map((s) => (
          <label key={s.id}><input type="radio" name="scene" checked={scene === s.id} onChange={() => setScene(s.id)} /><span><strong>{s.name}</strong><small>{s.hint}</small></span></label>
        ))}
        {scene === 'own' && <div className="field"><label htmlFor="datum">Datum</label><input id="datum" type="date" min="1985-01-01" max={new Date(Date.now() - 8 * DAY).toISOString().slice(0, 10)} value={own} onChange={(e) => setOwn(e.target.value)} />{badDate && <small className="down">Bitte ein Datum zwischen 1985 und letzter Woche wählen</small>}</div>}
      </fieldset>}
      <div className="stack tight">
        <Field id="budget" label="Startbudget" value={budget} onChange={setBudget} unit="€" error={!(n >= 100) && 'Mindestens 100 €'} hint="Steht danach fest und lässt sich nicht aufstocken." />
        <div className="chips">{[1000, 10000, 50000, 100000].map((b) => <button key={b} type="button" onClick={() => setBudget(String(b))}>{b.toLocaleString('de-DE')} €</button>)}</div>
      </div>
      <div className="field"><span className="label">Gebühr je Order</span><Seg label="Gebühr" value={fee} onChange={setFee} options={[{ id: '0', label: 'Keine' }, { id: '1', label: '1 €' }, { id: '5', label: '5 €' }]} /></div>
      <button className="btn primary" disabled={!(n >= 100) || badDate}>{mode === 'live' ? 'Depot eröffnen' : 'Zeitreise starten'}</button>
    </form>
  )
}

export function More() {
  const { accounts, activeId } = useRoot()
  const [creating, setCreating] = useState(false)
  const [, tick] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { const f = () => tick((x) => x + 1); addEventListener('installable', f); return () => removeEventListener('installable', f) }, [])
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone
  const backup = () => {
    const url = URL.createObjectURL(new Blob([exportJson()], { type: 'application/json' }))
    Object.assign(document.createElement('a'), { href: url, download: `aktien-${new Date().toISOString().slice(0, 10)}.json` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const restore = async (f?: File) => {
    if (!f || (accounts.length && !confirm('Deine jetzigen Depots werden durch die Sicherung ersetzt. Fortfahren?'))) return
    try { importJson(await f.text()); toast('Sicherung geladen') } catch { toast('Diese Datei ist keine gültige Sicherung', true) }
  }
  const remove = (id: string, name: string) => {
    if (!confirm(`„${name}“ mit allen Positionen und dem Verlauf löschen?`)) return
    const rest = accounts.filter((a) => a.id !== id)
    setRoot({ accounts: rest, activeId: activeId === id ? rest[0]?.id ?? null : activeId })
  }
  return (
    <div className="stack">
      <h1>Mehr</h1>
      <section><h2>Depots</h2>
        <ul className="list">{accounts.map((a) => (
          <li key={a.id} className="row"><button type="button" className="plain" aria-pressed={a.id === activeId} onClick={() => { setRoot({ activeId: a.id }); location.hash = '#/depot' }}>
            <strong>{a.name}</strong><small>{a.id === activeId ? 'Aktiv · ' : ''}Start mit {eur(a.start)}{a.simTime ? ` · steht am ${date(a.simTime - DAY, true)}` : ''}</small></button>
            <button type="button" className="btn ghost" onClick={() => remove(a.id, a.name)}>Löschen</button></li>
        ))}</ul>
        {creating ? <NewAccount onDone={() => { setCreating(false); location.hash = '#/markt' }} /> : <button type="button" className="btn" onClick={() => setCreating(true)}>Neues Depot oder neue Zeitreise</button>}
      </section>
      {!standalone && <section><h2>Als App installieren</h2>
        {install ? <button type="button" className="btn primary" onClick={async () => { await install?.prompt(); install = null; tick((x) => x + 1) }}>App installieren</button>
          : <p className="muted">iPhone: in Safari auf Teilen tippen, dann „Zum Home-Bildschirm“. Android: im Browsermenü „App installieren“ wählen.</p>}
      </section>}
      <section><h2>Daten</h2>
        <p className="muted">Alles liegt nur auf diesem Gerät. Wenn du die Browserdaten löschst, sind deine Depots weg. Eine Sicherung hilft.</p>
        {storageFull && <p className="down" role="alert">Der Gerätespeicher ist voll. Neue Trades werden nicht gespeichert. Lösch ein altes Depot.</p>}
        <div className="chips"><button type="button" onClick={backup}>Sicherung speichern</button><button type="button" onClick={() => file.current?.click()}>Sicherung laden</button>
          <button type="button" onClick={() => { if (confirm('Wirklich alle Depots, Merkliste und Trainingsergebnisse löschen?')) resetAll() }}>Alles löschen</button></div>
        <input ref={file} id="import" type="file" accept="application/json" hidden onChange={(e) => { void restore(e.target.files?.[0]); e.target.value = '' }} />
      </section>
      <section><h2>So wird gerechnet</h2>
        <ul className="notes">
          <li>Kurse kommen von Yahoo Finance. US-Werte, Krypto und Devisen laufen in Echtzeit, einige Börsen wie Xetra bis zu 15 Minuten verzögert.</li>
          <li>Käufe und Verkäufe enthalten eine kleine Geld-Brief-Spanne von 0,01 bis 0,1 % je nach Wert, Optionen 1 %.</li>
          <li>Hebelpositionen kosten 5 % Zinsen im Jahr auf den geliehenen Teil, Shorts 2,5 %. Mehr als der Einsatz ist nie weg.</li>
          <li>Berührt eine Kerze Stop-Loss und Gewinnziel, zählt der Stop-Loss.</li>
          <li>Steuern werden nicht abgezogen. Historische Kurse sind um Aktiensplits bereinigt.</li>
        </ul>
      </section>
    </div>
  )
}
