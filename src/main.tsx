import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './schemes.css'
import './welcome.css'
import { loadOwnPhoto } from './platform/ownPhoto'
import { startUpdates } from './platform/updates'
import { checkPack } from './platform/voice/pack'
import { StoreProvider } from './state/store'

startUpdates()
void loadOwnPhoto()
void checkPack()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
)
