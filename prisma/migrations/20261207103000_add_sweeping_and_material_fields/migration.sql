-- AlterTable
ALTER TABLE "WoMaterial" ADD COLUMN "replacementReason" TEXT;

-- AlterTable
ALTER TABLE "Sweeping" ADD COLUMN "ttdVendorSignature" TEXT;

-- AlterTable
ALTER TABLE "SweepingItem" ADD COLUMN "sjNumber" TEXT;
