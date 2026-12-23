import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// no StrictMode: its double-mount would build the whole city twice
createRoot(document.getElementById('root')!).render(<App />)
