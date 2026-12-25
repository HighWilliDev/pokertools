import './styles.css'
import { render } from 'preact'
import { registerSW } from 'virtual:pwa-register'
import { App } from './ui/App'

// Офлайн-режим и автообновление: новая версия подтягивается при следующем запуске
registerSW({ immediate: true })

render(<App />, document.getElementById('app')!)
