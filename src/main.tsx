import '@fontsource-variable/archivo/wdth.css'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { startMarket } from './lib/market'
import { App } from './ui/App'

registerSW({ immediate: true })
startMarket()
void navigator.storage?.persist?.()
createRoot(document.getElementById('root')!).render(<App />)
