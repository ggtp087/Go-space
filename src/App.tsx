import { BrowserRouter } from 'react-router-dom'
import { AppRoutes } from './AppRoutes'
import { LanguageProvider } from './i18n/LanguageProvider'
import { YearProvider } from './state/YearProvider'
import { AreaProvider } from './state/AreaProvider'
import { AuthProvider } from './state/AuthProvider'
import { ToastProvider } from './state/ToastProvider'

function App() {
  return (
    <LanguageProvider>
      <YearProvider>
        <AreaProvider>
          <AuthProvider>
            <ToastProvider>
              <BrowserRouter>
                <AppRoutes />
              </BrowserRouter>
            </ToastProvider>
          </AuthProvider>
        </AreaProvider>
      </YearProvider>
    </LanguageProvider>
  )
}

export default App
