import type { AssetType } from './types'
export interface Entry { symbol: string; name: string; type: AssetType }
const list = (type: AssetType, s: string): Entry[] => s.trim().split('\n').map((l) => { const [symbol, name] = l.trim().split('|'); return { symbol, name, type } })

export const CATALOG: { id: string; label: string; items: Entry[] }[] = [
  { id: 'de', label: 'Deutschland', items: list('EQUITY', `SAP.DE|SAP
    SIE.DE|Siemens
    ALV.DE|Allianz
    DTE.DE|Deutsche Telekom
    RHM.DE|Rheinmetall
    MBG.DE|Mercedes-Benz
    BMW.DE|BMW
    VOW3.DE|Volkswagen Vz.
    DBK.DE|Deutsche Bank
    BAS.DE|BASF
    ADS.DE|Adidas
    IFX.DE|Infineon
    BAYN.DE|Bayer
    LHA.DE|Lufthansa`) },
  { id: 'us', label: 'USA', items: list('EQUITY', `AAPL|Apple
    NVDA|Nvidia
    MSFT|Microsoft
    AMZN|Amazon
    GOOGL|Alphabet
    META|Meta
    TSLA|Tesla
    AMD|AMD
    NFLX|Netflix
    JPM|JPMorgan Chase
    KO|Coca-Cola
    MCD|McDonald’s
    DIS|Disney
    BA|Boeing`) },
  { id: 'etf', label: 'ETFs', items: list('ETF', `EUNL.DE|iShares Core MSCI World
    VWCE.DE|Vanguard FTSE All-World
    SXR8.DE|iShares Core S&P 500
    EXS1.DE|iShares Core DAX
    IS3N.DE|iShares Core MSCI EM IMI
    SPY|SPDR S&P 500
    QQQ|Invesco QQQ (Nasdaq 100)
    TLT|US-Staatsanleihen 20+ Jahre`) },
  { id: 'crypto', label: 'Krypto', items: list('CRYPTOCURRENCY', `BTC-USD|Bitcoin
    ETH-USD|Ethereum
    SOL-USD|Solana
    XRP-USD|XRP
    BNB-USD|BNB
    DOGE-USD|Dogecoin
    ADA-USD|Cardano
    LTC-USD|Litecoin`) },
  { id: 'fut', label: 'Rohstoffe', items: list('FUTURE', `GC=F|Gold
    SI=F|Silber
    CL=F|Rohöl WTI
    BZ=F|Rohöl Brent
    NG=F|Erdgas
    HG=F|Kupfer
    ZW=F|Weizen
    KC=F|Kaffee`) },
  { id: 'idx', label: 'Indizes', items: list('INDEX', `^GDAXI|DAX
    ^STOXX50E|Euro Stoxx 50
    ^GSPC|S&P 500
    ^NDX|Nasdaq 100
    ^DJI|Dow Jones
    ^N225|Nikkei 225
    ^FTSE|FTSE 100
    ^VIX|VIX Volatilität`) },
  { id: 'fx', label: 'Devisen', items: list('CURRENCY', `EURUSD=X|Euro / US-Dollar
    EURGBP=X|Euro / Pfund
    EURCHF=X|Euro / Franken
    EURJPY=X|Euro / Yen
    GBPUSD=X|Pfund / US-Dollar
    USDJPY=X|US-Dollar / Yen`) },
]
const all = new Map(CATALOG.flatMap((c) => c.items).map((e) => [e.symbol, e]))
export const known = (symbol: string) => all.get(symbol)
export const PRACTICE = CATALOG.filter((c) => c.id !== 'fx').flatMap((c) => c.items).filter((e) => e.symbol !== '^VIX')

export const TYPE_LABEL: Record<AssetType, string> = {
  EQUITY: 'Aktie', ETF: 'ETF', CRYPTOCURRENCY: 'Krypto', CURRENCY: 'Devisen', FUTURE: 'Rohstoff/Future', INDEX: 'Index', MUTUALFUND: 'Fonds',
}
export const MAX_LEVERAGE: Record<AssetType, number> = {
  EQUITY: 10, ETF: 10, CRYPTOCURRENCY: 10, CURRENCY: 30, FUTURE: 20, INDEX: 20, MUTUALFUND: 1,
}
const d = (s: string) => Date.parse(s + 'T00:00:00Z')
export const SCENARIOS = [
  { id: 'dotcom', name: 'Dotcom-Blase', hint: 'Tech auf dem Höhepunkt, März 2000', date: d('2000-03-01') },
  { id: 'lehman', name: 'Finanzkrise', hint: 'Zwei Wochen vor Lehman, September 2008', date: d('2008-09-01') },
  { id: 'corona', name: 'Corona-Crash', hint: 'Kurz vor dem Absturz, Februar 2020', date: d('2020-02-10') },
  { id: 'krypto', name: 'Krypto-Rausch', hint: 'Bitcoin bei rund 10.000 Dollar, Oktober 2020', date: d('2020-10-01') },
  { id: 'zins', name: 'Zinswende', hint: 'Aktien am Hoch, Januar 2022', date: d('2022-01-03') },
]
