-- CreateTable
CREATE TABLE IF NOT EXISTS "SliceMeta" (
    "slice" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "recentChanges" JSONB,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SliceMeta_pkey" PRIMARY KEY ("slice")
);
