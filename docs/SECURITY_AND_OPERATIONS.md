# Catatan keamanan dan operasi

## Bootstrap akun

- Database kosong di production hanya membuat akun `superadmin`, menggunakan `SEED_DEFAULT_PASSWORD` dari environment. Nilai harus acak, unik, bukan placeholder, dan minimal 16 karakter.
- Login pertama akun bootstrap hanya membuka layar ganti password. Password baru minimal 12 karakter; setelah itu status `mustChangePass` di database dimatikan.
- Akun lain dibuat dari menu Pengaturan. Akun baru diwajibkan mengganti password saat login pertama.
- Seed berisi data contoh dan endpoint reset tidak tersedia di production.
- Simulasi role hanya tersedia jika `ENABLE_DEV_ROLE_SWITCH=true`, `NODE_ENV` bukan production, dan request berasal dari loopback localhost.

## Lingkup data dan mutasi

- API bootstrap menerapkan scope server untuk Vendor, Pengawas, Admin Survey, Admin Gudang, dan Approval. Jangan menganggap pembatasan menu UI sebagai kontrol akses.
- Vendor dan Pengawas hanya dapat menulis WO yang menjadi tanggung jawabnya; perubahan field identitas, kontrak, alokasi, dan approval dibatasi. Vendor tidak dapat mengubah stok. Pengawas hanya dapat mengubah alokasi/sisa/status stok, bukan saldo fisik.
- Perubahan keputusan role Approval dibatasi pada keputusan dan catatan persetujuan. Penguncian Closeout hanya dapat dilakukan oleh Pengawas yang ditugaskan setelah pengajuan progres, verifikasi jasa, dan Surat Jalan yang relevan memenuhi prasyarat; pembukaan kunci ditolak setelah retur atau Sweeping final disetujui Gudang.
- Keputusan Approval yang mengubah WO dan Daftung disimpan lewat transaksi PostgreSQL yang sama. Jika versi salah satu data sudah berubah, kedua perubahan ditolak bersama agar tidak meninggalkan keputusan separuh tersimpan.
- Transaksi reservasi/pengambilan divalidasi terhadap WO yang dimiliki atau ditugaskan. Vendor tidak dapat mengubah hasil verifikasi pengambilan.
- Log audit hanya append-only bagi role non-Super Admin. Nama pengguna, role, dan waktu ditetapkan di server saat entri diterima. Teks aktivitas tetap berasal dari klien dan perlu diperlakukan sebagai catatan aplikasi, bukan bukti digital tak terbantahkan.

## Login dan perangkat offline

- Login membatasi percobaan gagal dalam jendela 15 menit berdasarkan pasangan alamat IP dan username (10 percobaan) dan alamat IP (40 percobaan). Penyimpanan pembatas ini berada di memori proses; deployment multi-instance perlu menambahkan rate limit terpusat di reverse proxy atau layanan bersama.
- Reverse proxy Nginx harus mengisi `X-Real-IP` dengan alamat klien yang benar. Hindari menerima header itu dari klien langsung jika port aplikasi dapat dijangkau tanpa proxy.
- Profil sesi offline lokal kedaluwarsa setelah 12 jam dan cache sinkronisasi dipisahkan menurut identitas akun. Logout menghapus cache data dan media lokal.
- Jika perubahan lokal berbenturan dengan versi server, server dimuat ulang dan salinan data pada kunci yang berbenturan disimpan di IndexedDB. Pengguna dapat meninjau dan mengunduh salinan itu dari indikator Konflik di navbar, lalu mencatat ulang perubahan yang diperlukan. Salinan dihapus saat logout atau setelah pengguna menghapusnya dari panel.
- IndexedDB/localStorage tidak dienkripsi oleh aplikasi. Gunakan perangkat kerja yang dikendalikan organisasi, kunci layar, dan logout saat perangkat dipindahtangankan. Mode offline secara sengaja mempertahankan data lapangan di perangkat.

## Operasi production

- Pakai HTTPS agar cookie sesi `Secure` aktif. Jangan set `COOKIE_SECURE=false` pada production publik.
- Simpan `.env`, `AUTH_SECRET`, `SEED_DEFAULT_PASSWORD`, PostgreSQL, dan upload di lokasi dengan akses terbatas. Pastikan `UPLOAD_DIR` berada di volume persisten.
- Jalankan backup database dan folder upload secara konsisten; lakukan simulasi pemulihan sebelum penggunaan operasional.
- Setelah deploy, periksa login bootstrap, perubahan password awal, akses data per role, upload foto, sinkronisasi online/offline, dan pemulihan backup.

## Penetapan SLA dan eskalasi

- Aplikasi sudah menyimpan sebagian penanda waktu, misalnya `revisiRequestedAt`, `submittedToAsmanAt`, `appliedAt`, serta waktu verifikasi progres dan material.
- Nilai batas SLA belum ditetapkan dalam kode. Pemilik proses perlu menyepakati target per tahap, kalender kerja atau hari kalender, siapa penerima eskalasi, kapan status dianggap tertahan, dan saluran notifikasi sebelum pengingat otomatis diaktifkan.
- Log aktivitas saat ini tetap disinkronkan sebagai slice terpisah dari transaksi keputusan Approval. Nama pengguna dan waktu ditetapkan server, tetapi teks aktivitas berasal dari klien dan tidak memiliki tanda tangan digital.
