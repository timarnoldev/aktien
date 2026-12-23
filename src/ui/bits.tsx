import { useEffect, useRef, useState, type ReactNode } from 'react'
import { pct } from '../lib/format'

export function Delta({ value, text }: { value: number | null; text?: string }) {
  if (value == null || !Number.isFinite(value)) return <span className="muted">–</span>
  const cls = value > 0 ? 'up' : value < 0 ? 'down' : 'muted'
  return <span className={cls}><span aria-hidden="true">{value > 0 ? '▲ ' : value < 0 ? '▼ ' : ''}</span>{text ?? pct(value)}</span>
}

export function Spark({ data, base }: { data: number[]; base?: number | null }) {
  if (data.length < 2) return <svg className="spark" aria-hidden="true" />
  const lo = Math.min(...data, base ?? Infinity), hi = Math.max(...data, base ?? -Infinity)
  const y = (v: number) => 28 - ((v - lo) / (hi - lo || 1)) * 24
  const x = (i: number) => 2 + (i / (data.length - 1)) * 68
  const up = data[data.length - 1] >= (base ?? data[0])
  return (
    <svg className={`spark ${up ? 'up' : 'down'}`} viewBox="0 0 76 32" aria-hidden="true">
      {base != null && <line x1="0" x2="76" y1={y(base)} y2={y(base)} className="spark-base" />}
      <polyline points={data.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} />
      <circle cx={x(data.length - 1)} cy={y(data[data.length - 1])} r="2.5" />
    </svg>
  )
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; tone?: 'up' | 'down' }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} data-tone={o.tone} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  )
}

export type Speed = '1' | '2' | '5' | '20'
export const SPEEDS: Speed[] = ['1', '2', '5', '20']
/** Abspieltempo, gemeinsam für Zeitreise und Training gemerkt */
export function useSpeed(): [Speed, (s: Speed) => void] {
  const [speed, set] = useState<Speed>(() => SPEEDS.find((s) => s === localStorage.getItem('aktien.tempo')) ?? '1')
  return [speed, (s) => { set(s); try { localStorage.setItem('aktien.tempo', s) } catch { /* Speicher voll: gilt nur für jetzt */ } }]
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close() }}>
      <div className="sheet-in">
        <header><h2>{title}</h2><button type="button" className="icon" aria-label="Schließen" onClick={() => ref.current?.close()}><Icon name="x" /></button></header>
        {children}
      </div>
    </dialog>
  )
}

export function Field({ id, label, value, onChange, unit, hint, error }: { id: string; label: string; value: string; onChange: (v: string) => void; unit?: string; hint?: ReactNode; error?: string | false }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input">
        <input id={id} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={error || hint ? id + '-h' : undefined} />
        {unit && <span>{unit}</span>}
      </div>
      {(error || hint) && <small id={id + '-h'} className={error ? 'down' : 'muted'}>{error || hint}</small>}
    </div>
  )
}

export const Row = ({ k, children }: { k: string; children: ReactNode }) => <div className="kv"><dt>{k}</dt><dd>{children}</dd></div>

export function useBusy() {
  const [busy, set] = useState(false)
  const [error, setError] = useState('')
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return false
    set(true)
    setError('')
    try { await fn(); return true } catch (e) { setError(e instanceof Error && e.name !== 'TimeoutError' && !(e instanceof TypeError) ? e.message : 'Keine Verbindung. Bitte noch einmal versuchen.'); return false } finally { set(false) }
  }
  return { busy, error, run }
}

const PATHS: Record<string, string> = {
  depot: 'M4 19V9m5 10V5m5 14v-7m5 7V8', markt: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4', training: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  verlauf: 'M5 6h14M5 12h14M5 18h9', mehr: 'M4 7h9m5 0h2M4 17h2m5 0h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm-7 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  x: 'M6 6l12 12M18 6 6 18', back: 'M15 5l-7 7 7 7', star: 'm12 4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8L12 4Z', play: 'M8 5v14l11-7L8 5Z', pause: 'M8 5v14M16 5v14', plus: 'M12 5v14M5 12h14',
}
export const Icon = ({ name, fill }: { name: string; fill?: boolean }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
)
