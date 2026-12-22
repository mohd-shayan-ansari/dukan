import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Store, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login, settings } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await login(username, password);
      navigate(user.role === 'admin' ? '/' : '/entry', { replace: true });
    } catch (err) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-5 bg-surface border border-line rounded-3xl shadow-sm overflow-hidden">
        {/* Left brand panel */}
        <div className="md:col-span-2 bg-[#133A2E] text-white p-7 md:p-9 flex flex-col items-center justify-center text-center">
          <div className="w-14 h-14 rounded-2xl bg-white/12 border border-white/15 flex items-center justify-center mb-5">
            <Store className="w-7 h-7 text-[#7CE4C0]" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight leading-snug">
            {settings.shop_name}
          </h1>
        </div>

        {/* Right login form */}
        <div className="md:col-span-3 p-7 md:p-10 flex flex-col justify-center">
          <div>
            <h2 className="font-display text-2xl font-bold text-ink">Sign in</h2>
            <p className="text-sm text-ink-soft mt-1">Enter your shop account credentials to continue.</p>
          </div>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1.5">Username</label>
              <input
                type="text"
                autoComplete="username"
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                placeholder="Enter username"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1.5">Password</label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 pr-10 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                  placeholder="Enter password"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-soft hover:text-ink cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-danger-soft border border-danger/20 px-3.5 py-2.5 text-sm text-danger font-medium">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold text-sm px-4 py-3 transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
