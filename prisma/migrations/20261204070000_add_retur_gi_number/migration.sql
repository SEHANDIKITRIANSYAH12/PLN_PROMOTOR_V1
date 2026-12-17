-- Add Good Issue (GI) number for returned materials (TUG-10)
ALTER TABLE "WorkOrder" ADD COLUMN IF NOT EXISTS "returGiNumber" TEXT;
