-- Reset role setup: custom roles will be recreated manually by Super Admin.
-- Keep user records for audit/history, but deactivate accounts with legacy roles.
DELETE FROM "AccessRole";
UPDATE "User"
SET "status" = 'NONAKTIF', "sysUpdatedAt" = CURRENT_TIMESTAMP
WHERE "role" <> 'Super Admin';
