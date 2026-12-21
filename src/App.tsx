import { BrowserRouter } from 'react-router-dom'
import { AppRoutes } from './AppRoutes'
import { LanguageProvider } from './i18n/LanguageProvider'
import { AreaProvider } from './state/AreaProvider'
import { AuthProvider } from './state/AuthProvider'
import { ToastProvider } from './state/ToastProvider'

function App() {
  return (
    <LanguageProvider>
      <AreaProvider>
        <AuthProvider>
          <ToastProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </ToastProvider>
        </AuthProvider>
      </AreaProvider>
    </LanguageProvider>
  )
}

export default App
