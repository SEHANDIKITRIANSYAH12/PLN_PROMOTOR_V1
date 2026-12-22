'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { AlertCircle, AtSign, Eye, EyeOff, LockKeyhole, ShieldCheck, Zap } from 'lucide-react';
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
      setErrorMsg('Username dan kata sandi wajib diisi.');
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
        setErrorMsg(json.message || 'Login gagal. Periksa kembali username dan kata sandi.');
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
        setErrorMsg(json.message || 'Gagal melakukan login cepat mode development.');
        setLoading(false);
        return;
      }
      onLoginSuccess(json.user);
    } catch {
      setErrorMsg('Tidak dapat menghubungi server saat login mode development.');
      setLoading(false);
    }
  };

  return (
    <main className="relative isolate flex min-h-screen items-center overflow-hidden bg-[#064879] px-5 py-10 text-white sm:px-8 lg:px-12">
      <div aria-hidden="true" className="pointer-events-none absolute -left-28 -top-40 -z-10 h-[27rem] w-[27rem] rounded-full bg-[#075993]" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-52 -right-24 -z-10 h-[27rem] w-[27rem] rounded-full bg-[#075993]" />
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1.5 bg-[#ffc600]" />

      <div className="mx-auto grid w-full max-w-5xl items-center gap-10 py-5 md:grid-cols-[1.05fr_0.95fr] md:gap-14 lg:gap-20">
        <section className="mx-auto w-full max-w-lg md:mx-0 md:pl-2">
          <div className="mb-8 flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#ffdc00] p-1 shadow-lg shadow-blue-950/20">
              <Image src="/Logo_PLN.png" width={42} height={42} alt="Logo PLN" className="h-full w-full object-contain" priority />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-bold tracking-wide text-white">PT PLN (PERSERO)</p>
              <p className="mt-1 font-mono text-[11px] font-semibold tracking-wide text-[#ffd000]">UP3 BANTEN SELATAN · UNIT-BSL</p>
            </div>
          </div>

          <h1 className="text-4xl font-black tracking-tight text-white sm:text-5xl">PROMOTOR</h1>
          <p className="mt-4 max-w-lg text-base leading-7 text-blue-100 sm:text-lg">
            Sistem monitoring, pelaporan, dan kendali operasional terpadu untuk wilayah kerja PLN UP3 Banten Selatan.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs font-semibold text-blue-50">
            <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[#ffc600]" />Akses Internal Terproteksi</span>
            <span className="inline-flex items-center gap-2 text-blue-200"><span className="h-2.5 w-2.5 rounded-full bg-sky-400" />PROMOTOR V1</span>
          </div>
        </section>

        <section className="mx-auto w-full max-w-md">
          <div className="rounded-[1.6rem] border border-slate-200 bg-white px-6 py-7 text-slate-900 shadow-[0_24px_70px_rgba(1,28,54,0.24)] sm:px-8 sm:py-8">
            <div className="mb-6 h-1 w-12 rounded-full bg-[#ffc600]" />
            <h2 className="text-2xl font-extrabold tracking-tight">Masuk ke Akun</h2>
            <p className="mt-2 text-sm leading-5 text-slate-600">Gunakan username akun PLN Anda untuk mengakses dasbor PROMOTOR.</p>

            {(dbOffline || errorMsg) && (
              <div role="alert" className="mt-5 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{dbOffline ? 'Database sedang tidak terjangkau. Silakan coba kembali beberapa saat lagi.' : errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="login-username" className="mb-1.5 block text-xs font-bold text-slate-800">Username</label>
                <div className="relative">
                  <AtSign aria-hidden="true" className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Contoh: superadmin"
                    className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#0876b9] focus:bg-white focus:ring-2 focus:ring-sky-100"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="mb-1.5 block text-xs font-bold text-slate-800">Kata Sandi</label>
                <div className="relative">
                  <LockKeyhole aria-hidden="true" className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="login-password"
                    type={showPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50 pl-10 pr-11 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#0876b9] focus:bg-white focus:ring-2 focus:ring-sky-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((value) => !value)}
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center text-slate-500 hover:text-slate-800"
                    aria-label={showPass ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-2 flex h-11 w-full items-center justify-center gap-2 bg-[#064b80] px-4 text-sm font-bold text-white transition hover:bg-[#053d69] focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Zap className="h-4 w-4 fill-[#ffc600] text-[#ffc600]" />
                <span>{loading ? 'Memverifikasi...' : 'Masuk ke PROMOTOR'}</span>
              </button>
            </form>

            <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-200 pt-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-emerald-600" />Kendala masuk?</span>
              <span className="font-semibold text-[#0876b9]">Hubungi Admin UP3</span>
            </div>
          </div>

          {isDevMode && devUsers.length > 0 && (
            <div className="mt-4 rounded-2xl border border-white/15 bg-[#07385d]/90 p-4 text-xs text-blue-50 shadow-lg">
              <div className="mb-3 flex items-center gap-2 font-bold text-amber-300">
                <Zap className="h-3.5 w-3.5" />
                <span>Mode Development · Login Cepat</span>
              </div>
              <div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto">
                {devUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    disabled={loading}
                    onClick={() => void handleDevQuickLogin(u)}
                    className="rounded-lg border border-white/10 bg-white/5 p-2.5 text-left transition hover:border-sky-300/60 hover:bg-white/10 disabled:opacity-50"
                  >
                    <span className="block truncate font-bold text-white">{u.name}</span>
                    <span className="mt-0.5 block truncate text-[10px] text-sky-200">{u.role}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
};
