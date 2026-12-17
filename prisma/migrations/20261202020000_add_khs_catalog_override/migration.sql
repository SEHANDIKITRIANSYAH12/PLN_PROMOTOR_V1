-- CreateTable
CREATE TABLE "KhsCatalogOverride" (
    "id" TEXT NOT NULL,
    "paket" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "subSection" TEXT NOT NULL DEFAULT '',
    "no" TEXT NOT NULL DEFAULT '',
    "kode" TEXT NOT NULL DEFAULT '',
    "desc" TEXT NOT NULL,
    "sat" TEXT NOT NULL DEFAULT '',
    "hargaSatuan" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "keterangan" TEXT NOT NULL DEFAULT '',
    "tahunBerlaku" TEXT,
    "isCustom" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT,
    "updatedAt" TEXT,
    "sysIdx" INTEGER NOT NULL DEFAULT 0,
    "sysCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sysUpdatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KhsCatalogOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KhsCatalogOverride_paket_section_idx" ON "KhsCatalogOverride"("paket", "section");

