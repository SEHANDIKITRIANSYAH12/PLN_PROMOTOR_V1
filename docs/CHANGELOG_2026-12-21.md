# Catatan Perubahan — 21 Desember 2026

Ringkasan perbaikan dan penambahan fitur menjelang go-live aplikasi **PROMOTOR PLN**:

## 1. Perbaikan Tampilan Tabel (Menghilangkan Scroll Horizontal)
Menghapus batas lebar paksa (`min-w-[...]`) pada `<table>` dan `<th>`, memadatkan padding, serta menggabungkan kolom berpasangan agar muat di layar desktop/laptop:
- `src/components/DaftungView.tsx`
- `src/components/WorkOrderView.tsx`
- `src/components/PraDaftungView.tsx`
- `src/components/PersetujuanWoView.tsx`
- `src/components/SurveyView.tsx`
- `src/components/ReservasiMaterialView.tsx`
- `src/components/MutasiMaterialView.tsx`
- `src/components/VendorPengambilanView.tsx`
- `src/components/WarehouseView.tsx`
- `src/components/AnalisisKebutuhanMaterialView.tsx`
- `src/components/VerifikasiPengawasView.tsx`
- `src/components/SweepingMaterialView.tsx`
- `src/components/ContractView.tsx`
- `src/components/MasterMaterialView.tsx`
- `src/components/MasterKhsView.tsx`
- `src/components/StandardConstructionView.tsx`

### Penyederhanaan Khusus `VendorPengambilanView.tsx`
- Menggabungkan `Vendor` + `Pengawas` dan `TUG-9 (SJ SAP)` + `TUG-9 (Non-SAP)`.
- Menghapus badge/kolom material di baris tabel utama (tetap tersedia lewat tombol detail).
- Mempersingkat label status dan tombol aksi, serta mengubah kolom **RESERVASI** dan **TUG-9 (SJ)** menjadi tombol ikon ringkas yang bisa diklik untuk melihat detail.

## 2. Alur IDPEL & Integritas Data (`Survey → Pra-Daftung → WO → Daftung`)
- **`src/components/SurveyView.tsx`**: Menambahkan input opsional **IDPEL** di form Survey (untuk kasus Tambah Daya).
- **`src/components/PraDaftungView.tsx`**: Menambahkan generator **IDPEL otomatis berurutan** (12 digit PLN) di modal Verifikasi AP2T dan menampilkan IDPEL pada tabel Pra-Daftung.
- **`src/store/usePromotorStore.ts`**:
  - `updateSurvey` kini ikut menyinkronkan `idpel` ke `workOrders` dan `daftungs` terkait.
  - `pengawasLockProgressJasa`, `pengawasVerifyRealization`, dan `adminGudangApproveRetur` kini otomatis memperbarui status `workOrders` dan `daftungs` menjadi `'Selesai'` saat syarat `isWoSelesaiOpsiA` terpenuhi (termasuk kasus Nihil Retur dan Closeout di bawah 100%).
  - Menghapus fallback nama pejabat hardcoded di `createWorkOrdersFromDaftung`: `approverName` default kini mengambil dari akun `Approval` yang `AKTIF` di `users`, dan `creatorName` mengambil dari `currentUser?.name`.
- **`src/components/PraDaftungView.tsx` & `src/components/DaftungView.tsx`**: Memperketat pencocokan Survey ↔ Daftung ↔ WO berbasis ID (`surveyId` / `daftungId`) agar tidak tertukar jika ada nama pelanggan yang sama.

## 3. Kesiapan Go-Live & Backup VPS
- **`src/components/ReservasiMaterialView.tsx`**: Mengganti label timestamp stok statis `16/11/2026 08:00` menjadi dinamis berdasarkan `lastUpdatedAt` pada data stok.
- **`scripts/backup-promotor.sh`** & **`scripts/restore-promotor.sh`**: Menambahkan script backup harian (PostgreSQL `pg_dump` + arsip `UPLOAD_DIR` dengan retensi 14 hari) dan script restore.
- **`docs/DEPLOYMENT_VPS.md`**: Memperbarui panduan cron backup & restore agar merujuk ke script tersebut.

## 4. Verifikasi
- `npx tsc --noEmit`: lulus (0 error).
- `npm run lint`: lulus (0 error, 51 warning bawaan).
- `bash -n scripts/backup-promotor.sh` & `bash -n scripts/restore-promotor.sh`: lulus.
