import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { RouteErrorBoundary, ProtectedRoute, HomeRoute, MainLayout } from '@/shared'
import LoginPage from '../modules/auth/pages/LoginPage'
import RegisterPage from '../modules/auth/pages/RegisterPage'
import UsersListPage from '../modules/users/pages/UsersListPage'
import MyMembershipPage from '../modules/memberships/pages/MyMembershipPage'
import PaymentResultPage from '../modules/memberships/pages/PaymentResultPage'
import NotFoundPage from '../modules/notfound/pages/NotFoundPage'
import AccessControlPage from '@/modules/access/pages/AccessControlPage'


function App() {
  return (
    <BrowserRouter>
      <RouteErrorBoundary>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<MainLayout />}>
              <Route index element={<HomeRoute />} />
              <Route path="users" element={<UsersListPage />} />
              <Route path="my-membership" element={<MyMembershipPage />} />
              <Route path="access" element={<AccessControlPage />} />
              <Route path="payments/success" element={<PaymentResultPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </RouteErrorBoundary>
    </BrowserRouter>
  )
}

export default App




