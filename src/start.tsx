import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { installLoadTracking } from './map/loadProgress'
import { preloadBodyTextures } from './map/textures'
import './styles/overlay.css'

// Track and start texture downloads before React mounts so they overlap the data fetch.
installLoadTracking()
preloadBodyTextures()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
