-- AlterTable
ALTER TABLE "WoMaterial"
  ADD COLUMN IF NOT EXISTS "qtyReturnedAccepted" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "returConditionNote" TEXT;

-- AlterTable
ALTER TABLE "Sweeping"
  ADD COLUMN IF NOT EXISTS "ttdPengawasSignature" TEXT,
  ADD COLUMN IF NOT EXISTS "ttdGudangSignature" TEXT,
  ADD COLUMN IF NOT EXISTS "ttdAsmanName" TEXT,
  ADD COLUMN IF NOT EXISTS "ttdAsmanSignature" TEXT,
  ADD COLUMN IF NOT EXISTS "verifiedAt" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedAt" TEXT,
  ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT,
  ADD COLUMN IF NOT EXISTS "rejectedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "rejectedAt" TEXT;
