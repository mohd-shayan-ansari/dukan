import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  PlusCircle,
  Boxes,
  History,
  Settings,
  LogOut,
  Store,
  ShieldCheck,
  UserCheck,
  Truck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Layout({ children }) {
  const { user, settings, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  const navItems = isAdmin
    ? [
        { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
        { to: '/entry', label: 'New Entry', icon: PlusCircle },
        { to: '/inventory', label: 'Inventory & Cost', icon: Boxes },
        { to: '/vehicle', label: 'Pickup Vehicle', icon: Truck },
        { to: '/ledger', label: 'Ledger', icon: History },
        { to: '/settings', label: 'Users & Settings', icon: Settings },
      ]
    : [
        { to: '/entry', label: 'Quick Entry', icon: PlusCircle },
        { to: '/stock', label: 'Live Stock', icon: Boxes },
        { to: '/ledger', label: 'Entries', icon: History },
      ];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-canvas">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 md:fixed md:inset-y-0 bg-surface border-r border-line z-30">
        <div className="px-5 py-5 border-b border-line flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center shadow-sm shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-ink text-base truncate leading-tight">
              {settings.shop_name}
            </div>
            <div className="text-xs text-ink-soft truncate mt-0.5">
              {isAdmin ? 'Admin Console' : 'Staff Counter'}
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-brand-soft text-brand font-semibold'
                      : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-line">
          <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-canvas border border-line/80">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                isAdmin ? 'bg-brand/15 text-brand' : 'bg-site-soft text-site'
              }`}
            >
              {isAdmin ? <ShieldCheck className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-ink truncate leading-tight">{user?.name}</div>
              <div className="text-xs text-ink-soft uppercase tracking-wider font-medium mt-0.5">
                {user?.role}
              </div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="p-1.5 rounded-lg text-ink-soft hover:text-danger hover:bg-danger-soft transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden fixed top-0 inset-x-0 h-14 bg-surface/95 backdrop-blur border-b border-line z-30 px-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-brand text-white flex items-center justify-center shrink-0">
            <Store className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-sm text-ink truncate leading-tight">
              {settings.shop_name}
            </div>
            <div className="text-[11px] text-ink-soft leading-tight">
              {user?.name} · {isAdmin ? 'Admin' : 'Staff'}
            </div>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-muted border border-line hover:bg-surface-subtle cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Logout
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 md:pl-64 pt-14 md:pt-0 pb-20 md:pb-10 min-w-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7">{children}</div>
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 h-16 bg-surface border-t border-line z-30 flex items-stretch justify-around px-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex-1 flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-brand font-semibold' : 'text-ink-soft'
                }`
              }
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-[72px]">{item.label.split(' ')[0]}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
