import crypto from 'crypto';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { SEED_USERS } from '@/lib/permissions';
import type { Role, UserProfile } from '@/types';
import { normalizeModulePermissions } from '@/lib/rbac';

export const SESSION_COOKIE_NAME = 'promotor_session';
const DEVELOPMENT_SEED_PASSWORD = 'PlnPromotor2026!';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 jam

export interface SessionTokenPayload {
  userId: string;
  username: string;
  role: Role;
  exp: number;
}

function getAuthSecret(): string {
  const envSecret = (process.env.AUTH_SECRET || '').trim();
  if (envSecret && !envSecret.startsWith('ganti-dengan-string-acak')) {
    return envSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET wajib diatur di environment production minimal 32 karakter.');
  }
  return 'promotor-dev-fallback-secret-local-only';
}

export function isDevAuthMode(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEV_ROLE_SWITCH === 'true';
}

export function isLoopbackRequestUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionToken(payload: Omit<SessionTokenPayload, 'exp'>): string {
  const full: SessionTokenPayload = {
    ...payload,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getAuthSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token?: string | null): SessionTokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto.createHmac('sha256', getAuthSecret()).update(encoded).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed?.userId || !parsed?.exp || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function buildSessionCookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  // Di VPS HTTP sementara sebelum SSL/HTTPS aktif, izinkan COOKIE_SECURE=false bila perlu,
  // namun default production tetap true saat HTTPS.
  const secureFlag =
    process.env.COOKIE_SECURE === 'false'
      ? false
      : process.env.COOKIE_SECURE === 'true'
      ? true
      : isProd;

  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: secureFlag,
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

export function toPublicUser(u: {
  id: string;
  name: string;
  username: string;
  role: string;
  vendorId: string | null;
  vendorName: string | null;
  supervisorId: string | null;
  supervisorName: string | null;
  nip: string | null;
  unit: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  mustChangePass?: boolean;
}): UserProfile {
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role as Role,
    vendorId: u.vendorId ?? undefined,
    vendorName: u.vendorName ?? undefined,
    supervisorId: u.supervisorId ?? undefined,
    supervisorName: u.supervisorName ?? undefined,
    nip: u.nip ?? undefined,
    unit: u.unit ?? undefined,
    phone: u.phone ?? undefined,
    email: u.email ?? undefined,
    status: (u.status === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF'),
    mustChangePass: Boolean(u.mustChangePass),
  };
}

export async function toPublicUserWithPermissions(u: Parameters<typeof toPublicUser>[0]): Promise<UserProfile> {
  const user = toPublicUser(u);
  if (user.role === 'Super Admin') return { ...user, modulePermissions: [] };
  const role = await prisma.accessRole.findUnique({ where: { name: user.role } });
  return { ...user, modulePermissions: normalizeModulePermissions(role?.modulePermissions) };
}

let seedUsersPromise: Promise<void> | null = null;

/** Seed lokal untuk development; production hanya membuat akun bootstrap Super Admin. */
export async function ensureSeedUsersInDb(): Promise<void> {
  if (seedUsersPromise) return seedUsersPromise;
  seedUsersPromise = (async () => {
    try {
      const count = await prisma.user.count();
      const production = process.env.NODE_ENV === 'production';
      const configuredPassword = (process.env.SEED_DEFAULT_PASSWORD || '').trim();
      if (count > 0) {
        // Upgrade installations: force rotation for any old seed account still using the published dev password.
        if (production) {
          const seededIds = SEED_USERS.map((user) => user.id);
          const existing = await prisma.user.findMany({ where: { id: { in: seededIds } } });
          for (const user of existing) {
            if (!user.mustChangePass && verifyPassword(DEVELOPMENT_SEED_PASSWORD, user.passwordHash)) {
              await prisma.user.update({ where: { id: user.id }, data: { mustChangePass: true } });
            }
          }
        }
        return;
      }
      if (production && (configuredPassword.length < 16 || configuredPassword === DEVELOPMENT_SEED_PASSWORD || configuredPassword.toLowerCase().startsWith('ganti-'))) {
        throw new Error('SEED_DEFAULT_PASSWORD wajib disetel minimal 16 karakter unik sebelum bootstrap production.');
      }
      const usersToSeed = SEED_USERS.filter((u) => u.role === 'Super Admin');
      const defaultHash = hashPassword(production ? configuredPassword : DEVELOPMENT_SEED_PASSWORD);
      for (const u of usersToSeed) {
        await prisma.user.upsert({
          where: { id: u.id },
          update: {},
          create: {
            id: u.id,
            name: u.name,
            username: u.username.toLowerCase(),
            passwordHash: defaultHash,
            mustChangePass: production,
            role: u.role,
            vendorId: u.vendorId ?? null,
            vendorName: u.vendorName ?? null,
            supervisorId: u.supervisorId ?? null,
            supervisorName: u.supervisorName ?? null,
            nip: u.nip ?? null,
            unit: u.unit ?? null,
            phone: u.phone ?? null,
            email: u.email ?? null,
            status: u.status,
          },
        });
      }
    } catch (error) {
      seedUsersPromise = null;
      throw error;
    }
  })();
  return seedUsersPromise;
}

/** Mengambil profil user aktif saat ini dari session cookie + validasi ke DB. */
export async function getSessionUser(): Promise<UserProfile | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(rawToken);
  if (!payload) return null;

  const dbUser = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!dbUser || dbUser.status !== 'AKTIF') return null;
  if (dbUser.role !== 'Super Admin' && !(await prisma.accessRole.findUnique({ where: { name: dbUser.role }, select: { name: true } }))) return null;
  return toPublicUserWithPermissions(dbUser);
}

/** Mengembalikan null jika authorized, atau pesan error 401/403. */
export function canManageUsers(role: Role): boolean {
  return role === 'Super Admin';
}
