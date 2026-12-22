import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { AdminDashboard } from './pages/AdminDashboard';
import { EntryPage } from './pages/EntryPage';
import { StockPage } from './pages/StockPage';
import { InventoryPage } from './pages/InventoryPage';
import { LedgerPage } from './pages/LedgerPage';
import { SettingsPage } from './pages/SettingsPage';
import { VehiclePage } from './pages/VehiclePage';

function AppRoutes() {
  const { user, loading, isAdmin } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas text-sm text-ink-soft">
        Loading Ansari POP...
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Layout>
      <Routes>
        <Route
          path="/"
          element={isAdmin ? <AdminDashboard /> : <Navigate to="/entry" replace />}
        />
        <Route path="/entry" element={<EntryPage />} />
        <Route path="/stock" element={<StockPage />} />
        <Route path="/ledger" element={<LedgerPage />} />
        <Route
          path="/inventory"
          element={isAdmin ? <InventoryPage /> : <Navigate to="/stock" replace />}
        />
        <Route
          path="/vehicle"
          element={isAdmin ? <VehiclePage /> : <Navigate to="/entry" replace />}
        />
        <Route
          path="/settings"
          element={isAdmin ? <SettingsPage /> : <Navigate to="/entry" replace />}
        />
        <Route
          path="*"
          element={<Navigate to={isAdmin ? '/' : '/entry'} replace />}
        />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
