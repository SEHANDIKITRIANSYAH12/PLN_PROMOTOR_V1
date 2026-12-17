'use client';

import React, { useState } from 'react';
import { Lock, User as UserIcon, Eye, EyeOff, LogIn, ShieldCheck, AlertCircle, Zap } from 'lucide-react';
import type { UserProfile } from '@/types';

interface LoginViewProps {
  isDevMode: boolean;
  devUsers: UserProfile[];
  dbOffline?: boolean;
  onLoginSuccess: (user: UserProfile) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  isDevMode,
  devUsers,
  dbOffline = false,
  onLoginSuccess,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!username.trim() || !password) {
      setErrorMsg('Username dan password wajib diisi.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const json = (await res.json()) as { success?: boolean; user?: UserProfile; message?: string };
      if (!res.ok || !json.success || !json.user) {
        setErrorMsg(json.message || 'Gagal login. Periksa kembali username dan password.');
        setLoading(false);
        return;
      }
      onLoginSuccess(json.user);
    } catch {
      setErrorMsg('Tidak dapat menghubungi server autentikasi.');
      setLoading(false);
    }
  };

  const handleDevQuickLogin = async (u: UserProfile) => {
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/dev-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: u.id }),
      });
      const json = (await res.json()) as { success?: boolean; user?: UserProfile; message?: string };
      if (!res.ok || !json.success || !json.user) {
        setErrorMsg(json.message || 'Gagal melakukan login cepat mode dev.');
        setLoading(false);
        return;
      }
      onLoginSuccess(json.user);
    } catch {
      setErrorMsg('Tidak dapat menghubungi server saat login mode dev.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
          {/* Header PLN */}
          <div className="px-6 py-5 bg-gradient-to-r from-blue-900 to-indigo-900 text-white flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-sm">
              <img src="/Logo_PLN.png" alt="Logo PLN" className="w-full h-full object-contain" />
            </div>
            <div>
              <div className="text-xs font-bold tracking-wider text-blue-200 uppercase">
                PT PLN (Persero) UP3 Banten Selatan
              </div>
              <h1 className="text-lg font-black tracking-tight">PROMOTOR V1</h1>
              <p className="text-[11px] text-blue-200/90">
                Monitoring Konstruksi, TUG-9, TUG-10 &amp; Sweeping Material
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
            {dbOffline && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>
                  Database PostgreSQL sedang tidak terjangkau. Pastikan layanan PostgreSQL aktif sebelum login.
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-medium flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-700 mb-1.5">Username</label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Contoh: superadmin atau vendor.hilman"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-slate-900 font-medium"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPass ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password akun"
                  className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((p) => !p)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Tampilkan password"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{loading ? 'Memverifikasi...' : 'Masuk ke Aplikasi'}</span>
            </button>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Autentikasi sesi terenkripsi • Hak akses berbasis Role</span>
            </div>
          </form>
        </div>

        {/* Panel Dev Mode: hanya dirender saat NODE_ENV !== 'production' */}
        {isDevMode && devUsers.length > 0 && (
          <div className="bg-slate-800/90 backdrop-blur-xs rounded-2xl border border-slate-700 p-4 text-slate-200 text-xs shadow-xl">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                <Zap className="w-3.5 h-3.5" />
                <span>Mode Development (Localhost): Login Cepat</span>
              </div>
              <span className="text-[10px] font-mono text-slate-400">Pass awal: PlnPromotor2026!</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
              {devUsers.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  disabled={loading}
                  onClick={() => void handleDevQuickLogin(u)}
                  className="text-left p-2 rounded-lg bg-slate-900/80 hover:bg-blue-900/60 border border-slate-700 hover:border-blue-500 transition cursor-pointer disabled:opacity-50"
                >
                  <div className="font-bold text-white text-[11px] truncate">{u.name}</div>
                  <div className="text-[10px] text-blue-300 font-semibold truncate">{u.role}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
