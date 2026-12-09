import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/dm-sans/wght-italic.css'
import './index.css'
import App from './App.tsx'
import { completeSignIn } from './api/auth'
import { AnnouncerProvider } from './state/announcer.tsx'
import { SalaryPeriodProvider } from './state/salaryPeriod.tsx'
import { ThemeProvider } from './state/theme.tsx'

// Coming back from the sign-in page, the tokens must be stored before the first render,
// so the app starts out already knowing who is signed in.
// The sign-in popup shows only a closing message, never the app.
const inPopup = await completeSignIn()

if (!inPopup) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ThemeProvider>
        <SalaryPeriodProvider>
          <AnnouncerProvider>
            <App />
          </AnnouncerProvider>
        </SalaryPeriodProvider>
      </ThemeProvider>
    </StrictMode>,
  )
}
