CREATE TABLE "AccessRole" (
    "name" TEXT NOT NULL,
    "modulePermissions" JSONB NOT NULL DEFAULT '[]',
    "sysCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sysUpdatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AccessRole_pkey" PRIMARY KEY ("name")
);
