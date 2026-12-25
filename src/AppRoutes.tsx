import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { AuthLayout } from './components/layout/AuthLayout'
import { RequireAuth } from './components/auth/RequireAuth'
import { LoginPage } from './pages/LoginPage'
import { RegisterPage } from './pages/RegisterPage'
import { ForgotPasswordPage } from './pages/ForgotPasswordPage'
import { ResetPasswordPage } from './pages/ResetPasswordPage'
import { MapPage } from './pages/MapPage'
import { DashboardPage } from './pages/DashboardPage'
import { ComparePage } from './pages/ComparePage'
import { DssPage } from './pages/DssPage'
import { DssSubdistrictPage } from './pages/DssSubdistrictPage'
import { DssDistrictPage } from './pages/DssDistrictPage'
import { ReportsPage } from './pages/ReportsPage'
import { ReportPrintPage } from './pages/ReportPrintPage'
import { AccountSettingsPage } from './pages/AccountSettingsPage'

/** Every route of the app (rendered inside App's BrowserRouter; tests use a MemoryRouter). */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/map" replace />} />

      <Route element={<AuthLayout />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
      </Route>

      {/* The A4 report alone (no app shell): rendered to PDF on the server, and the /reports preview. */}
      <Route
        path="/reports/print"
        element={
          <RequireAuth>
            <ReportPrintPage />
          </RequireAuth>
        }
      />

      {/* Every page of the app needs a session; only the sign-in flows above are public. */}
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route path="/map" element={<MapPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/comparison" element={<ComparePage />} />
        <Route path="/compare" element={<Navigate to="/comparison" replace />} />
        <Route path="/dss" element={<DssPage />} />
        <Route path="/dss/subdistrict/:code" element={<DssSubdistrictPage />} />
        <Route path="/dss/district/:code" element={<DssDistrictPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/account" element={<AccountSettingsPage />} />
      </Route>
    </Routes>
  )
}
