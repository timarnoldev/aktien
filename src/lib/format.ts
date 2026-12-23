import type { Trade } from './types'
const nf = (o: Intl.NumberFormatOptions) => new Intl.NumberFormat('de-DE', o)
const eur2 = nf({ style: 'currency', currency: 'EUR' })
const eurSigned = nf({ style: 'currency', currency: 'EUR', signDisplay: 'exceptZero' })
const pctF = nf({ style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' })
export const eur = (n: number) => (Number.isFinite(n) ? eur2.format(n) : '–')
export const eurS = (n: number) => (Number.isFinite(n) ? eurSigned.format(n) : '–')
export const pct = (n: number | null | undefined) => (n != null && Number.isFinite(n) ? pctF.format(n) : '–')
const digits = (n: number) => { const a = Math.abs(n); return a >= 1000 ? 2 : a >= 10 ? 2 : a >= 1 ? 4 : 6 }
export const num = (n: number, d = digits(n)) => nf({ minimumFractionDigits: Math.min(2, d), maximumFractionDigits: d }).format(n)
export const qtyF = (n: number) => nf({ maximumSignificantDigits: n >= 1000 ? 8 : 6 }).format(n)
const SIGN: Record<string, string> = { EUR: '€', USD: '$', GBP: '£', GBp: 'p', JPY: '¥', CHF: 'CHF' }
export const price = (n: number | null | undefined, cur = 'EUR') => (n == null || !Number.isFinite(n) ? '–' : `${num(n)} ${SIGN[cur] ?? cur}`)
export const date = (t: number, utc = false) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', ...(utc && { timeZone: 'UTC' }) })
export const dateLong = (t: number) => new Date(t).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
export const dateTime = (t: number) => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
/** „1.234,5“, „1.000“ und „1234.5“ verstehen */
export function parseNum(s: string): number {
  const t = s.trim().replace(/\s/g, '')
  if (!t) return NaN
  return Number(t.includes(',') || /^[1-9]\d{0,2}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t)
}
export const toInput = (n: number) => String(Number(n.toPrecision(n >= 1000 ? 7 : 5))).replace('.', ',')

export function productName(x: Pick<Trade, 'product' | 'side' | 'leverage' | 'option'>): string {
  if (x.product === 'lev') return `${x.side === 1 ? 'Long' : 'Short'} ×${x.leverage}`
  if (x.option) return `${x.side === -1 ? 'Verkaufter ' : ''}${x.option.kind === 'call' ? 'Call' : 'Put'} ${num(x.option.strike)} bis ${date(x.option.expiry, true)}`
  return ''
}
export const KIND: Record<Trade['kind'], string> = {
  open: 'Eröffnet', close: 'Geschlossen', sl: 'Stop-Loss ausgelöst', tp: 'Gewinnziel erreicht', trail: 'Trailing-Stop ausgelöst',
  knockout: 'Ausgeknockt', expiry: 'Option verfallen', dividend: 'Dividende', split: 'Aktiensplit', plan: 'Sparplan ausgeführt',
  rejected: 'Abgelehnt: zu wenig Guthaben', expired: 'Order abgelaufen',
}
export const kindLabel = (t: Trade) => (t.kind === 'open' && t.product === 'spot' ? 'Gekauft' : t.kind === 'close' && t.product === 'spot' ? 'Verkauft' : KIND[t.kind])
