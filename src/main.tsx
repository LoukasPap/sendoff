import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import App from './App.tsx'
import { AnnouncerProvider } from './state/announcer.tsx'
import { ThemeProvider } from './state/theme.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AnnouncerProvider>
        <App />
      </AnnouncerProvider>
    </ThemeProvider>
  </StrictMode>,
)
