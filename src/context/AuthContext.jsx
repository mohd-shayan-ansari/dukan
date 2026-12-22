import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, todayLocalYMD, currentLocalMonth } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState({
    shop_name: 'Ansari POP',
    site_name: 'Sister Firm (Site)',
    currency: '₹',
  });
  const [today, setToday] = useState(todayLocalYMD());
  const [currentMonth, setCurrentMonth] = useState(currentLocalMonth());
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    try {
      const data = await api('/api/auth/me');
      setUser(data.user);
      setSettings(data.settings);
      if (data.today) setToday(data.today);
      if (data.currentMonth) setCurrentMonth(data.currentMonth);
    } catch {
      setUser(null);
      try {
        const pub = await api('/api/public/info');
        setSettings(pub);
      } catch {
        // fallback defaults
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const login = async (username, password) => {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: { username, password },
    });
    setUser(data.user);
    setSettings(data.settings);
    if (data.today) setToday(data.today);
    if (data.currentMonth) setCurrentMonth(data.currentMonth);
    return data.user;
  };

  const logout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
    }
  };

  const refreshSettings = async () => {
    const s = await api('/api/settings');
    setSettings(s);
    return s;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        today,
        currentMonth,
        loading,
        isAdmin: user?.role === 'admin',
        login,
        logout,
        setSettings,
        refreshSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
