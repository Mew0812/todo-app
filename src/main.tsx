import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(<App />)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('./sw.js', document.baseURI), { updateViaCache: 'none' })
    .then(registration => {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && navigator.onLine && !registration.installing && !registration.waiting) {
          void registration.update().catch(() => { /* Retry on the next foreground event. */ })
        }
      })
    }).catch(console.error)
}
