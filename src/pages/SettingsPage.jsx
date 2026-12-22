import React, { useState, useEffect, useCallback } from 'react';
import { Store, UserPlus, KeyRound, ShieldCheck, UserCheck, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';

export function SettingsPage() {
  const { user, settings, refreshSettings } = useAuth();
  const { notify } = useToast();

  const [shopName, setShopName] = useState(settings.shop_name);
  const [siteName, setSiteName] = useState(settings.site_name);
  const [currency, setCurrency] = useState(settings.currency);
  const [savingSettings, setSavingSettings] = useState(false);

  const [users, setUsers] = useState([]);
  const [newUserOpen, setNewUserOpen] = useState(false);
  const [newUser, setNewUser] = useState({ name: '', username: '', password: '', role: 'staff' });
  const [pwModalUser, setPwModalUser] = useState(null);
  const [newPw, setNewPw] = useState('');

  const loadUsers = useCallback(async () => {
    try {
      const data = await api('/api/users');
      setUsers(data);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [notify]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: { shop_name: shopName, site_name: siteName, currency },
      });
      await refreshSettings();
      notify('Shop settings saved.');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      await api('/api/users', { method: 'POST', body: newUser });
      notify(`Account created for ${newUser.name}.`);
      setNewUserOpen(false);
      setNewUser({ name: '', username: '', password: '', role: 'staff' });
      loadUsers();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleToggleActive = async (u) => {
    try {
      await api(`/api/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } });
      notify(u.active ? `${u.name} deactivated.` : `${u.name} activated.`);
      loadUsers();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleResetPw = async (e) => {
    e.preventDefault();
    if (!pwModalUser) return;
    try {
      await api(`/api/users/${pwModalUser.id}`, {
        method: 'PATCH',
        body: { password: newPw },
      });
      notify(`Password updated for ${pwModalUser.name}.`);
      setPwModalUser(null);
      setNewPw('');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleResetData = async (mode) => {
    const msg =
      mode === 'all'
        ? 'Delete ALL items AND ALL transactions so you can start completely fresh?'
        : 'Delete ALL sample transactions while keeping your item list?';
    if (!window.confirm(msg)) return;
    try {
      await api('/api/admin/reset-data', { method: 'POST', body: { mode } });
      notify(mode === 'all' ? 'All sample items and entries cleared.' : 'All transactions cleared.');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink tracking-tight">Users &amp; Settings</h1>
        <p className="text-sm text-ink-soft mt-0.5">
          Manage your shop profile, sister firm (site) label, and Staff / Admin logins.
        </p>
      </div>

      {/* Shop Profile */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-4"
      >
        <div className="flex items-center gap-2.5 pb-3 border-b border-line">
          <Store className="w-5 h-5 text-brand" />
          <h2 className="font-display text-base font-bold text-ink">Shop Details</h2>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-ink-muted mb-1">Shop Name</label>
            <input
              type="text"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              required
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">Currency Symbol</label>
            <input
              type="text"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              required
              maxLength={4}
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-semibold text-ink-muted mb-1">
              Sister Firm Name (shown as Site transfer label)
            </label>
            <input
              type="text"
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              required
              placeholder="e.g. Sister Firm (Site)"
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold px-4 py-2 cursor-pointer disabled:opacity-60"
          >
            {savingSettings ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* User Accounts */}
      <div className="bg-surface border border-line rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-ink">User Accounts</h2>
            <p className="text-xs text-ink-soft">Control who logs in as Staff vs Admin.</p>
          </div>
          <button
            onClick={() => setNewUserOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-semibold px-3.5 py-2 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Add User
          </button>
        </div>
        <div className="divide-y divide-line">
          {users.map((u) => (
            <div key={u.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center ${
                    u.role === 'admin' ? 'bg-brand-soft text-brand' : 'bg-site-soft text-site'
                  }`}
                >
                  {u.role === 'admin' ? <ShieldCheck className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                </div>
                <div>
                  <div className="text-sm font-semibold text-ink flex items-center gap-2">
                    {u.name}
                    <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-surface-subtle text-ink-muted">
                      {u.role}
                    </span>
                    {!u.active && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-danger-soft text-danger">
                        Disabled
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-ink-soft">Username: {u.username}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setPwModalUser(u);
                    setNewPw('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-subtle cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Reset Password
                </button>
                {u.id !== user?.id && (
                  <button
                    onClick={() => handleToggleActive(u)}
                    className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:bg-surface-subtle cursor-pointer"
                  >
                    {u.active ? 'Disable' : 'Enable'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Start Fresh / Clear Sample Data */}
      <div className="bg-surface border border-danger/25 rounded-2xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-danger">
          <Trash2 className="w-4.5 h-4.5" />
          <h2 className="font-display text-base font-bold">Clear Sample Data</h2>
        </div>
        <p className="text-xs text-ink-muted leading-relaxed">
          Ready to use the app for your real shop? You can clear the pre-loaded demo entries while keeping items, or wipe everything to enter your own real inventory.
        </p>
        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            onClick={() => handleResetData('transactions')}
            className="rounded-xl border border-danger/30 text-danger hover:bg-danger-soft text-xs font-semibold px-3.5 py-2 cursor-pointer"
          >
            Clear All Entries Only
          </button>
          <button
            onClick={() => handleResetData('all')}
            className="rounded-xl bg-danger hover:bg-[#991B1B] text-white text-xs font-semibold px-3.5 py-2 cursor-pointer"
          >
            Clear All Items &amp; Entries
          </button>
        </div>
      </div>

      {/* Add User Modal */}
      <Modal open={newUserOpen} onClose={() => setNewUserOpen(false)} title="Add User Account" maxWidth="max-w-sm">
        <form onSubmit={handleCreateUser} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">Full Name</label>
            <input
              type="text"
              required
              value={newUser.name}
              onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">Username</label>
            <input
              type="text"
              required
              value={newUser.username}
              onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
              placeholder="e.g. raju"
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">Password (min 4 chars)</label>
            <input
              type="password"
              required
              minLength={4}
              value={newUser.password}
              onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">Role</label>
            <select
              value={newUser.role}
              onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm bg-surface outline-none focus:border-brand"
            >
              <option value="staff">Staff (Sales, Site Transfers &amp; Returns)</option>
              <option value="admin">Admin (Full Access + Purchase Prices &amp; Profit)</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewUserOpen(false)}
              className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold cursor-pointer"
            >
              Create Account
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(pwModalUser)}
        onClose={() => setPwModalUser(null)}
        title="Reset Password"
        subtitle={pwModalUser ? `For ${pwModalUser.name} (${pwModalUser.username})` : ''}
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleResetPw} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">New Password</label>
            <input
              type="password"
              required
              minLength={4}
              autoFocus
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPwModalUser(null)}
              className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold cursor-pointer"
            >
              Update Password
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
