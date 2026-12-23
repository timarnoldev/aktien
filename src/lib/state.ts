// Gesamter Zustand der App, dauerhaft im Local Storage.
import { useSyncExternalStore } from 'react'
import type { Entry } from './catalog'
import type { Account, Trade } from './types'

const KEY = 'aktien.v1'
export interface Training { balance: number; rounds: number; wins: number; beat: number; best: number; results: number[] }
export interface Root { accounts: Account[]; activeId: string | null; watch: Entry[]; training: Training; lastSeen: number }
export const TRAINING0: Training = { balance: 10000, rounds: 0, wins: 0, beat: 0, best: 0, results: [] }
const EMPTY: Root = { accounts: [], activeId: null, watch: [], training: TRAINING0, lastSeen: 0 }

function parse(raw: string | null): Root {
  if (!raw) return EMPTY
  const j = JSON.parse(raw)
  if (!j || !Array.isArray(j.accounts)) throw new Error('Unbekanntes Format')
  for (const a of j.accounts) {
    if (typeof a.cash !== 'number' || !['positions', 'orders', 'plans', 'trades', 'equity'].every((k) => Array.isArray(a[k]))) throw new Error('Unbekanntes Format')
    for (const k of ['cursors', 'corporate', 'last', 'fx']) a[k] ??= {}
  }
  return { ...EMPTY, ...j, training: { ...TRAINING0, ...j.training } }
}
function load(): Root {
  const raw = localStorage.getItem(KEY)
  try { return parse(raw) } catch {
    // Beschädigten Stand aufheben statt überschreiben
    if (raw) localStorage.setItem(KEY + '.defekt', raw)
    return EMPTY
  }
}

let root = load()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
export let storageFull = false

function save() {
  clearTimeout(timer)
  timer = undefined
  try { localStorage.setItem(KEY, JSON.stringify(root)); storageFull = false } catch { storageFull = true }
}
export const getRoot = () => root
export function setRoot(patch: Partial<Root>, now = true) {
  root = { ...root, ...patch }
  if (now) save()
  else timer ??= setTimeout(save, 1500)
  listeners.forEach((l) => l())
}
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useRoot = () => useSyncExternalStore(subscribe, getRoot)
export const getActive = () => root.accounts.find((a) => a.id === root.activeId) ?? null
export const useAccount = () => useSyncExternalStore(subscribe, getActive)
export const putAccount = (a: Account, now = true) => setRoot({ accounts: root.accounts.map((x) => (x.id === a.id ? a : x)) }, now)
export const nowOf = (a: Account) => (a.mode === 'replay' ? a.simTime! : Date.now())

export const exportJson = () => JSON.stringify(root)
export const importJson = (raw: string) => setRoot(parse(raw))
export const resetAll = () => setRoot(EMPTY)

// Ein zweiter Tab hat gespeichert: dessen Stand übernehmen
addEventListener('storage', (e) => {
  if (e.key !== KEY || !e.newValue) return
  clearTimeout(timer)
  timer = undefined
  root = parse(e.newValue)
  listeners.forEach((l) => l())
})
addEventListener('pagehide', () => { if (timer) save() })

// ---------- Hinweise ----------
export interface Toast { id: number; text: string; bad?: boolean }
let toasts: Toast[] = []
let n = 0
export function toast(text: string, bad = false) {
  const t = { id: ++n, text, bad }
  toasts = [...toasts.slice(-2), t]
  listeners.forEach((l) => l())
  setTimeout(() => { toasts = toasts.filter((x) => x !== t); listeners.forEach((l) => l()) }, 4500)
}
export const useToasts = () => useSyncExternalStore(subscribe, () => toasts)

export interface Recap { since: number; items: { account: string; events: Trade[]; before: number; after: number }[] }
let recap: Recap | null = null
export const setRecap = (r: Recap | null) => { recap = r; listeners.forEach((l) => l()) }
export const useRecap = () => useSyncExternalStore(subscribe, () => recap)
