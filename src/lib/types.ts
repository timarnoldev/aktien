export type AssetType = 'EQUITY' | 'ETF' | 'CRYPTOCURRENCY' | 'CURRENCY' | 'FUTURE' | 'INDEX' | 'MUTUALFUND'
export type Side = 1 | -1
export type Product = 'spot' | 'lev' | 'option'
export type OrderType = 'market' | 'limit' | 'stop' | 'stoplimit' | 'trailing'
/** [Beginn ms, Open, High, Low, Close, Volumen] */
export type Bar = [number, number, number, number, number, number]

export interface Instrument { symbol: string; name: string; type: AssetType; currency: string }
export interface OptionSpec { kind: 'call' | 'put'; strike: number; expiry: number; iv: number }
export interface Protection { sl?: number; tp?: number; trail?: number }

export interface Position extends Protection {
  id: string; inst: Instrument; product: Product; side: Side; qty: number
  /** Einstandskurs und Sicherheitsleistung in Handelswährung */
  entry: number; margin: number; leverage: number
  option?: OptionSpec
  /** Höchst-/Tiefststand für Trailing-Stop */
  ref: number
  openedAt: number; accruedAt: number
  /** Eingesetztes Kapital in EUR inkl. Gebühren */
  cost: number
}

export interface Order {
  id: string; inst: Instrument; product: Product; side: Side; qty: number; leverage: number
  option?: OptionSpec; type: OrderType; limit?: number; stop?: number; trailBy?: number; ref?: number; triggered?: boolean
  protect: Protection
  /** gesetzt = schließt diese Position */
  closes?: string
  createdAt: number; expiresAt?: number
}

export interface Plan { id: string; inst: Instrument; amount: number; every: 'week' | 'month'; nextAt: number }

export type TradeKind = 'open' | 'close' | 'sl' | 'tp' | 'trail' | 'knockout' | 'expiry' | 'dividend' | 'split' | 'plan' | 'rejected' | 'expired'
export interface Trade {
  id: string; t: number; kind: TradeKind; inst: Instrument; product: Product; side: Side; qty: number
  price: number; leverage: number; option?: OptionSpec; cash: number; pnl?: number
}

export interface Account {
  id: string; name: string; mode: 'live' | 'replay'; start: number; cash: number; fee: number
  createdAt: number
  /** Zeitreise: Ende des letzten sichtbaren Handelstags */
  simTime?: number
  simStart?: number
  positions: Position[]; orders: Order[]; plans: Plan[]; trades: Trade[]
  equity: [number, number][]
  /** Bis wohin die Kurse je Symbol schon verrechnet sind */
  cursors: Record<string, number>
  /** Letzte verbuchte Dividende bzw. letzter Split je Symbol */
  corporate: Record<string, number>
  last: Record<string, number>
  /** EUR je Einheit Fremdwährung */
  fx: Record<string, number>
}

export interface Feed { bars: Bar[]; barMs: number; dividends?: [number, number][]; splits?: [number, number][] }
