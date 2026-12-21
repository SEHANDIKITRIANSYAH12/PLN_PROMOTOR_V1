# PROMOTOR PLN

Aplikasi untuk alur survey lapangan, Daftung, Work Order, reservasi dan pengambilan material, progres konstruksi, serta sweeping. Aplikasi memakai Next.js 16, React 19, PostgreSQL, Prisma, dan IndexedDB untuk antrean offline.

## Persiapan lokal

1. Pasang Node.js 20 atau lebih baru dan PostgreSQL.
2. Salin `.env.example` menjadi `.env`, lalu sesuaikan `DATABASE_URL` dan `AUTH_SECRET`.
3. Jalankan perintah berikut:

```bash
npm ci
npx prisma generate
npx prisma migrate deploy
npm run dev
```

Buka `http://localhost:3000`. Untuk akun role simulasi lokal, set `ENABLE_DEV_ROLE_SWITCH=true`; fitur ini hanya aktif jika request berasal dari localhost. Akun seed development menggunakan password lokal yang diketahui pengembang dan tidak untuk production.

## Production

Gunakan PostgreSQL terpisah, HTTPS, `AUTH_SECRET` acak minimal 32 karakter, `SEED_DEFAULT_PASSWORD` acak minimal 16 karakter, dan direktori `UPLOAD_DIR` permanen. Pada bootstrap database kosong, aplikasi hanya membuat akun `superadmin`; akun itu wajib mengganti password sebelum memakai aplikasi. Buat akun lain melalui menu Pengaturan setelah Super Admin selesai bootstrap.

Seed contoh dan reset data dinonaktifkan di production. Lihat [panduan deployment VPS](docs/DEPLOYMENT_VPS.md) dan [catatan keamanan dan operasi](docs/SECURITY_AND_OPERATIONS.md).

## Alur operasional

Survey → Pra-Daftung / verifikasi AP2T → penerbitan WO → persetujuan Asman → reservasi dan pengambilan material → pelaksanaan → verifikasi Pengawas dan Gudang → closeout dan pemantauan.

## Perintah

- `npm run dev` — server pengembangan
- `npm run lint` — pemeriksaan ESLint
- `npm run build` — build production
- `npm start` — menjalankan build production
