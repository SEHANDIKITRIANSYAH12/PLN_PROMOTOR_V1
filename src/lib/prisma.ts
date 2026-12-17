import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

// Segarkan instance global di dev jika skema baru saja di-generate (mis. setelah tambah model User / SliceMeta)
if (process.env.NODE_ENV !== 'production' && globalForPrisma.prisma) {
  const cached = globalForPrisma.prisma as unknown as Record<string, unknown>;
  if (!('user' in cached) || !('sliceMeta' in cached)) {
    void globalForPrisma.prisma.$disconnect().catch(() => {});
    globalForPrisma.prisma = undefined;
  }
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
