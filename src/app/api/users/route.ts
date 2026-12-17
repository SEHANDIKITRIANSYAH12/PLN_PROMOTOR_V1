import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManageUsers, ensureSeedUsersInDb, getSessionUser, hashPassword, toPublicUser } from '@/lib/auth';
import type { Role } from '@/types';

const VALID_ROLES: Role[] = [
  'Super Admin',
  'Admin Survey',
  'Admin Daftung',
  'Admin WO',
  'Pengawas',
  'Vendor',
  'Admin Gudang',
  'Approval',
];

export async function GET() {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  if (!canManageUsers(sessionUser.role)) {
    return NextResponse.json({ success: false, message: 'Akses manajemen user ditolak.' }, { status: 403 });
  }

  await ensureSeedUsersInDb();
  const rows = await prisma.user.findMany({ orderBy: { sysCreatedAt: 'asc' } });
  return NextResponse.json({ success: true, users: rows.map(toPublicUser) });
}

export async function POST(req: Request) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  if (!canManageUsers(sessionUser.role)) {
    return NextResponse.json({ success: false, message: 'Akses manajemen user ditolak.' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, message: 'Format JSON tidak valid.' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const role = typeof body.role === 'string' ? (body.role as Role) : null;

  if (!name || !username || !role || !VALID_ROLES.includes(role)) {
    return NextResponse.json({ success: false, message: 'Nama, username, dan role valid wajib diisi.' }, { status: 400 });
  }
  if (password.length < 6) {
    return NextResponse.json({ success: false, message: 'Password minimal 6 karakter.' }, { status: 400 });
  }
  if (role === 'Super Admin' && sessionUser.role !== 'Super Admin') {
    return NextResponse.json(
      { success: false, message: 'Hanya Super Admin yang dapat membuat akun Super Admin.' },
      { status: 403 }
    );
  }

  const existing = await prisma.user.findUnique({ where: { username } });
  if (existing) {
    return NextResponse.json({ success: false, message: `Username "${username}" sudah digunakan.` }, { status: 409 });
  }

  const id = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const created = await prisma.user.create({
    data: {
      id,
      name,
      username,
      passwordHash: hashPassword(password),
      role,
      vendorId: role === 'Vendor' && typeof body.vendorId === 'string' ? body.vendorId || null : null,
      vendorName: role === 'Vendor' && typeof body.vendorName === 'string' ? body.vendorName || null : null,
      supervisorId: role === 'Pengawas' && typeof body.supervisorId === 'string' ? body.supervisorId || null : null,
      supervisorName: role === 'Pengawas' && typeof body.supervisorName === 'string' ? body.supervisorName || null : null,
      nip: typeof body.nip === 'string' ? body.nip.trim() || null : null,
      unit: typeof body.unit === 'string' ? body.unit.trim() || null : null,
      phone: typeof body.phone === 'string' ? body.phone.trim() || null : null,
      email: typeof body.email === 'string' ? body.email.trim() || null : null,
      status: body.status === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
    },
  });

  return NextResponse.json({ success: true, user: toPublicUser(created) }, { status: 201 });
}
