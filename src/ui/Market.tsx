import { useEffect, useState } from 'react'
import { CATALOG, known, TYPE_LABEL, type Entry } from '../lib/catalog'
import { price } from '../lib/format'
import { searchSymbols, useViews } from '../lib/market'
import { useRoot } from '../lib/state'
import type { Account } from '../lib/types'
import { Delta, Spark } from './bits'

export function Market({ account }: { account: Account }) {
  const { watch } = useRoot()
  const [cat, setCat] = useState(() => sessionStorage.getItem('cat') ?? 'de')
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Entry[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!q.trim()) { setHits(null); setError(''); return }
    let on = true
    const t = setTimeout(async () => {
      try { const r = await searchSymbols(q); if (on) { setHits(r); setError('') } } catch { if (on) setError('Suche nicht erreichbar. Prüf deine Verbindung.') }
    }, 300)
    return () => { on = false; clearTimeout(t) }
  }, [q])
  const pick = (id: string) => { setCat(id); sessionStorage.setItem('cat', id) }
  const items = q.trim() ? hits ?? [] : cat === 'watch' ? watch : CATALOG.find((c) => c.id === cat)!.items
  const { views, loading } = useViews(account, items.map((i) => i.symbol))
  return (
    <div className="stack">
      <h1>Märkte</h1>
      <input id="suche" type="search" className="search" placeholder="Name, Kürzel oder ISIN" aria-label="Wertpapier suchen" value={q} onChange={(e) => setQ(e.target.value)} />
      {!q.trim() && (
        <div className="cats" role="group" aria-label="Kategorie">
          {[{ id: 'watch', label: 'Gemerkt' }, ...CATALOG].map((c) => <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => pick(c.id)}>{c.label}</button>)}
        </div>
      )}
      {error && <p className="down" role="alert">{error}</p>}
      {!q.trim() && cat === 'watch' && !watch.length && <p className="empty">Tippe bei einem Wert auf den Stern, dann findest du ihn hier wieder.</p>}
      {q.trim() && hits?.length === 0 && !error && <p className="empty">Nichts gefunden für „{q}“. Versuch es mit dem Börsenkürzel, zum Beispiel SAP.DE.</p>}
      <ul className="list" aria-busy={loading}>
        {items.map((i) => {
          const v = views.get(i.symbol)
          return (
            <li key={i.symbol}><a className="row quote" href={`#/w/${encodeURIComponent(i.symbol)}`}>
              <div><strong>{known(i.symbol)?.name ?? i.name}</strong><small>{i.symbol}{q.trim() ? ` · ${TYPE_LABEL[i.type]}` : v && !v.open ? ' · zu' : ''}</small></div>
              <Spark data={v?.spark ?? []} base={account.mode === 'live' ? v?.prev : undefined} />
              <div className="end">{v ? <><strong>{price(v.price, v.currency)}</strong><small><Delta value={v.prev ? v.price / v.prev - 1 : null} /></small></> : <small className="muted">{loading ? 'lädt …' : account.mode === 'replay' ? 'damals nicht gehandelt' : 'kein Kurs'}</small>}</div>
            </a></li>
          )
        })}
      </ul>
    </div>
  )
}
