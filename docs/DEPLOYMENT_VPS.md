# Panduan Deployment VPS — PROMOTOR PLN

Panduan ini disiapkan untuk men-deploy aplikasi **PROMOTOR PLN** ke VPS Linux (Ubuntu 22.04/24.04) dengan **PostgreSQL**, **Next.js (`next start`)**, **PM2**, dan **Nginx + HTTPS (Certbot)**.

---

## 1. Prasyarat VPS

Pastikan VPS sudah terpasang:
- **Node.js 20 LTS** atau lebih baru
- **PostgreSQL 15+**
- **Nginx** dan **Certbot** (`certbot python3-certbot-nginx`)
- **PM2** (`npm install -g pm2`) atau `systemd`

Contoh instalasi cepat di **Ubuntu 24.04 / 22.04 LTS**:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git postgresql postgresql-contrib nginx certbot python3-certbot-nginx ufw

# Pasang Node.js 20 LTS & PM2
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2

# Buka firewall dasar (SSH, HTTP, HTTPS)
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw --force enable
```

---

## 2. Siapkan Database PostgreSQL & Direktori Storage

Masuk ke shell PostgreSQL sebagai `postgres`:

```bash
sudo -u postgres psql
```

Buat user dan database khusus aplikasi:

```sql
CREATE USER promotor_user WITH PASSWORD 'GANTI_PASSWORD_KUAT';
CREATE DATABASE promotor_db OWNER promotor_user;
GRANT ALL PRIVILEGES ON DATABASE promotor_db TO promotor_user;
\q
```

Buat direktori permanen untuk upload foto & tanda tangan (agar aman saat deploy ulang / pull kode baru):

```bash
sudo mkdir -p /var/lib/promotor/uploads
sudo chown -R $USER:$USER /var/lib/promotor
chmod -R 750 /var/lib/promotor
```

> Catatan: jika tidak mengatur `UPLOAD_DIR`, default penyimpanan mengarah ke `./storage/uploads` di dalam folder aplikasi. Untuk VPS production sangat disarankan memakai folder permanen terpisah seperti `/var/lib/promotor/uploads`.

---

## 3. Clone Repo & Konfigurasi `.env`

Clone repository ke VPS (jika belum ada), lalu masuk ke folder `PLN_PROMOTOR_V1` dan buat `.env` berdasarkan `.env.example`:

```bash
git clone https://github.com/SEHANDIKITRIANSYAH12/PLN_PROMOTOR_V1.git
cd PLN_PROMOTOR_V1
cp .env.example .env
```

Generate `AUTH_SECRET` acak minimal 32 byte:

```bash
openssl rand -base64 32
```

Isi `.env`:

```env
DATABASE_URL="postgresql://promotor_user:GANTI_PASSWORD_KUAT@127.0.0.1:5432/promotor_db?schema=public"
AUTH_SECRET="HASIL_OPENSSL_RAND_BASE64_32"
SEED_DEFAULT_PASSWORD="PASSWORD_BOOTSTRAP_ACAK_MINIMAL_16_KARAKTER"
UPLOAD_DIR="/var/lib/promotor/uploads"
NODE_ENV="production"
```

---

## 4. Install, Migrasi Database & Build Production

Jalankan perintah berikut di dalam folder `PLN_PROMOTOR_V1`:

```bash
npm ci
npx prisma generate
npx prisma migrate deploy
npm run build
```

Penjelasan:
- `npx prisma migrate deploy` menerapkan seluruh migrasi Prisma (termasuk tabel `User`, `SliceMeta`, `WorkOrder`, dll.) secara aman tanpa reset data.
- `npm run build` menjalankan `next build --webpack` sesuai konfigurasi `package.json`.

---

## 5. Jalankan Aplikasi dengan PM2

Jalankan server Next.js production pada port `3000`:

```bash
pm2 start npm --name "promotor-pln" -- start
pm2 save
pm2 startup
```

Cek log dan status proses:

```bash
pm2 status
pm2 logs promotor-pln --lines 50
```

---

## 6. Reverse Proxy Nginx & HTTPS (Certbot)

Buat konfigurasi Nginx `/etc/nginx/sites-available/promotor`:

```nginx
server {
    listen 80;
    server_name domain-anda.com;

    # Izinkan upload foto terkompresi & tanda tangan (API membatasi 5 MB/file)
    client_max_body_size 15M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Aktifkan konfigurasi dan pasang SSL Let's Encrypt:

```bash
sudo ln -s /etc/nginx/sites-available/promotor /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d domain-anda.com
```

> HTTPS wajib aktif di production karena cookie sesi login memakai flag `Secure` saat `NODE_ENV=production`.

---

## 7. Healthcheck & Backup Otomatis

### Endpoint Healthcheck
Monitor VPS / UptimeRobot dapat memanggil:

```bash
curl -sS https://domain-anda.com/api/health
```

Jika aplikasi dan PostgreSQL sehat, respons HTTP `200`:

```json
{
  "status": "ok",
  "database": "connected",
  "timestamp": "..."
}
```

### Backup Harian Database & Upload (`cron`)
Proyek sudah menyediakan script siap pakai di [`scripts/backup-promotor.sh`](../scripts/backup-promotor.sh) dan [`scripts/restore-promotor.sh`](../scripts/restore-promotor.sh) yang otomatis membaca `DATABASE_URL` dan `UPLOAD_DIR` dari `.env` serta membersihkan arsip lebih lama dari 14 hari (`RETENTION_DAYS`).

Tambahkan ke `crontab -e` agar jalan tiap pukul `02:00`:

```cron
0 2 * * * /path/to/PLN_PROMOTOR_V1/scripts/backup-promotor.sh >> /var/log/promotor-backup.log 2>&1
```

Untuk simulasi/pemulihan darurat:

```bash
./scripts/restore-promotor.sh /var/backups/promotor/db/promotor-db-YYYYMMDD-HHMMSS.dump /var/backups/promotor/uploads/promotor-uploads-YYYYMMDD-HHMMSS.tar.gz
```

---

## 8. Checklist Verifikasi Pasca-Deploy

1. `curl -sS http://127.0.0.1:3000/api/health` mengembalikan `200` (`database: connected`).
2. `curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/api/state/versions` mengembalikan `401` (endpoint terlindungi auth).
3. Buka `https://domain-anda.com` dan login sebagai `superadmin` memakai `SEED_DEFAULT_PASSWORD`; aplikasi meminta password baru minimal 12 karakter. Akun seed role lain tidak dibuat otomatis di production.
4. Uji coba upload foto (Survey / TUG-9 / Progres) dan tanda tangan: pastikan tersimpan ke `UPLOAD_DIR` dan dapat dimuat kembali via `/api/files/...`.
5. Pastikan dropdown **Simulasi Role (Dev)** tidak muncul di `NODE_ENV=production` (hanya mode akun login resmi yang aktif).
6. Tambahkan akun staf dan vendor dari menu Pengaturan setelah password Super Admin diganti.

Seed data contoh dan endpoint reset database sengaja ditolak di production. Isi master data operasional sesuai data resmi sebelum menerbitkan WO.
