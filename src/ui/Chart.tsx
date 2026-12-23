import { BaselineSeries, CandlestickSeries, createChart, LineSeries, LineStyle, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts'
import { useEffect, useRef } from 'react'
import { num } from '../lib/format'
import type { Bar } from '../lib/types'

export interface Line { price: number; label: string; tone: 'ink' | 'up' | 'down' }
const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
const useDark = (fn: () => void) => {
  const f = useRef(fn)
  f.current = fn
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)')
    const h = () => f.current()
    m.addEventListener('change', h)
    return () => m.removeEventListener('change', h)
  }, [])
}
const theme = () => ({
  layout: { background: { color: 'transparent' }, textColor: css('--muted'), fontFamily: css('--font'), fontSize: 11 },
  grid: { vertLines: { visible: false }, horzLines: { color: css('--line') } },
})
function base(el: HTMLElement, intraday: boolean): IChartApi {
  return createChart(el, {
    ...theme(), autoSize: true,
    rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: intraday, secondsVisible: false },
    localization: { locale: 'de-DE', priceFormatter: (p: number) => num(p) },
    // Vertikales Wischen soll weiter die Seite scrollen
    handleScroll: { vertTouchDrag: false },
  })
}
const candles = () => ({
  // Steigend hohl, fallend gefüllt: auch ohne Farbsehen unterscheidbar
  upColor: css('--surface'), borderUpColor: css('--up'), wickUpColor: css('--up'),
  priceLineColor: css('--muted'),
  downColor: css('--down'), borderDownColor: css('--down'), wickDownColor: css('--down'),
})

export function PriceChart({ bars, kind, lines = [], intraday = false, view, hideTime, label }: {
  bars: Bar[]; kind: 'candle' | 'line'; lines?: Line[]; intraday?: boolean
  /** Anzahl sichtbarer Kerzen; bei Änderung wird der Ausschnitt neu gesetzt */
  view?: number; hideTime?: boolean; label: string
}) {
  const el = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi>(null)
  const series = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'>>(null)
  const offset = intraday ? -new Date().getTimezoneOffset() * 60 : 0

  useEffect(() => {
    const c = base(el.current!, intraday)
    chart.current = c
    if (hideTime) c.applyOptions({ timeScale: { visible: false }, crosshair: { vertLine: { labelVisible: false } } })
    series.current = kind === 'candle'
      ? c.addSeries(CandlestickSeries, candles())
      : c.addSeries(LineSeries, { color: css('--mode'), lineWidth: 2 })
    return () => { c.remove(); chart.current = null; series.current = null }
  }, [kind, intraday, hideTime])
  useDark(() => {
    chart.current?.applyOptions(theme())
    if (kind === 'candle') (series.current as ISeriesApi<'Candlestick'>)?.applyOptions(candles())
    else (series.current as ISeriesApi<'Line'>)?.applyOptions({ color: css('--mode') })
  })
  useEffect(() => {
    const s = series.current
    if (!s) return
    const time = (b: Bar) => (Math.floor(b[0] / 1000) + offset) as UTCTimestamp
    if (kind === 'candle') (s as ISeriesApi<'Candlestick'>).setData(bars.map((b) => ({ time: time(b), open: b[1], high: b[2], low: b[3], close: b[4] })))
    else (s as ISeriesApi<'Line'>).setData(bars.map((b) => ({ time: time(b), value: b[4] })))
  }, [bars, kind, intraday, hideTime])
  const first = bars[0]?.[0]
  const count = bars.length
  useEffect(() => {
    const c = chart.current
    if (!c || !count) return
    if (view && count > view) c.timeScale().setVisibleLogicalRange({ from: count - view, to: count + 2 })
    else c.timeScale().fitContent()
  }, [view, first, kind, intraday, view ? count : 0])
  const key = JSON.stringify(lines)
  useEffect(() => {
    const s = series.current
    if (!s) return
    const made = lines.map((l) => s.createPriceLine({
      price: l.price, title: l.label, color: css(l.tone === 'ink' ? '--ink' : `--${l.tone}`), lineWidth: 1, axisLabelVisible: true,
      lineStyle: l.tone === 'ink' ? LineStyle.Solid : LineStyle.Dashed,
    }))
    return () => { if (series.current === s) made.forEach((m) => s.removePriceLine(m)) }
  }, [key, kind, intraday, hideTime])
  return <div className="chart" ref={el} role="img" aria-label={label} />
}

export function EquityChart({ data, start }: { data: [number, number][]; start: number }) {
  const el = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi>(null)
  const series = useRef<ISeriesApi<'Baseline'>>(null)
  const colors = () => ({
    topLineColor: css('--up'), topFillColor1: css('--up') + '33', topFillColor2: css('--up') + '08',
    bottomLineColor: css('--down'), bottomFillColor1: css('--down') + '08', bottomFillColor2: css('--down') + '33',
  })
  useEffect(() => {
    const c = base(el.current!, true)
    chart.current = c
    series.current = c.addSeries(BaselineSeries, { baseValue: { type: 'price', price: start }, lineWidth: 2, priceLineVisible: false, ...colors() })
    series.current.createPriceLine({ price: start, title: 'Start', color: css('--muted'), lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false })
    return () => { c.remove(); chart.current = null; series.current = null }
  }, [start])
  useDark(() => { chart.current?.applyOptions(theme()); series.current?.applyOptions(colors()) })
  useEffect(() => {
    const pts = new Map(data.map(([t, v]) => [Math.floor(t / 1000), v]))
    series.current?.setData([...pts].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time: time as UTCTimestamp, value })))
    chart.current?.timeScale().fitContent()
  }, [data, start])
  return <div className="chart small" ref={el} role="img" aria-label="Verlauf des Depotwerts" />
}
