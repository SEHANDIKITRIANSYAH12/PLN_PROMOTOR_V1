-- CreateTable (idempotent untuk database lokal yang sebelumnya memakai db push)
CREATE TABLE IF NOT EXISTS "Penyulang" (
    "id" TEXT NOT NULL,
    "kode" TEXT,
    "name" TEXT NOT NULL,
    "garduInduk" TEXT,
    "ulp" TEXT,
    "status" TEXT NOT NULL,
    "sysIdx" INTEGER NOT NULL DEFAULT 0,
    "sysCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sysUpdatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Penyulang_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Ulp" (
    "id" TEXT NOT NULL,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "manager" TEXT,
    "status" TEXT NOT NULL,
    "sysIdx" INTEGER NOT NULL DEFAULT 0,
    "sysCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sysUpdatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ulp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "vendorId" TEXT,
    "vendorName" TEXT,
    "supervisorId" TEXT,
    "supervisorName" TEXT,
    "nip" TEXT,
    "unit" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AKTIF',
    "mustChangePass" BOOLEAN NOT NULL DEFAULT false,
    "sysCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sysUpdatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");
