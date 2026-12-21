import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManageUsers, getSessionUser, hashPassword, toPublicUserWithPermissions } from '@/lib/auth';
import type { Role } from '@/types';

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  if (!canManageUsers(sessionUser.role)) {
    return NextResponse.json({ success: false, message: 'Akses manajemen user ditolak.' }, { status: 403 });
  }

  const { id } = await context.params;
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) {
    return NextResponse.json({ success: false, message: 'User tidak ditemukan.' }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, message: 'Format JSON tidak valid.' }, { status: 400 });
  }

  const nextRole = typeof body.role === 'string' ? (body.role as Role) : (target.role as Role);
  const customRole = nextRole === 'Super Admin' ? null : await prisma.accessRole.findUnique({ where: { name: nextRole } });
  if (nextRole !== 'Super Admin' && !customRole) {
    return NextResponse.json({ success: false, message: 'Role tidak valid.' }, { status: 400 });
  }
  if ((target.role === 'Super Admin' || nextRole === 'Super Admin') && sessionUser.role !== 'Super Admin') {
    return NextResponse.json(
      { success: false, message: 'Hanya Super Admin yang dapat mengubah akun atau hak akses Super Admin.' },
      { status: 403 }
    );
  }

  const nextUsername =
    typeof body.username === 'string' && body.username.trim()
      ? body.username.trim().toLowerCase()
      : target.username;

  if (nextUsername !== target.username) {
    const dup = await prisma.user.findUnique({ where: { username: nextUsername } });
    if (dup) {
      return NextResponse.json({ success: false, message: `Username "${nextUsername}" sudah digunakan.` }, { status: 409 });
    }
  }

  let nextPasswordHash: string | undefined;
  if (typeof body.password === 'string' && body.password.length > 0) {
    if (body.password.length < 6) {
      return NextResponse.json({ success: false, message: 'Password baru minimal 6 karakter.' }, { status: 400 });
    }
    nextPasswordHash = hashPassword(body.password);
  }

  const nextStatus = body.status === 'NONAKTIF' ? 'NONAKTIF' : body.status === 'AKTIF' ? 'AKTIF' : target.status;
  if (target.username === 'superadmin' && nextStatus !== 'AKTIF') {
    return NextResponse.json({ success: false, message: 'Akun utama superadmin tidak dapat dinonaktifkan.' }, { status: 400 });
  }

  const updated = await prisma.user.update({
    where: { id },
    data: {
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : target.name,
      username: nextUsername,
      role: nextRole,
      vendorId: nextRole === 'Vendor' ? (typeof body.vendorId === 'string' ? body.vendorId || null : target.vendorId) : null,
      vendorName: nextRole === 'Vendor' ? (typeof body.vendorName === 'string' ? body.vendorName || null : target.vendorName) : null,
      supervisorId: nextRole === 'Pengawas' ? (typeof body.supervisorId === 'string' ? body.supervisorId || null : target.supervisorId) : null,
      supervisorName: nextRole === 'Pengawas' ? (typeof body.supervisorName === 'string' ? body.supervisorName || null : target.supervisorName) : null,
      nip: body.nip !== undefined ? (typeof body.nip === 'string' ? body.nip.trim() || null : null) : target.nip,
      unit: body.unit !== undefined ? (typeof body.unit === 'string' ? body.unit.trim() || null : null) : target.unit,
      phone: body.phone !== undefined ? (typeof body.phone === 'string' ? body.phone.trim() || null : null) : target.phone,
      email: body.email !== undefined ? (typeof body.email === 'string' ? body.email.trim() || null : null) : target.email,
      status: nextStatus,
      ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
    },
  });

  return NextResponse.json({ success: true, user: await toPublicUserWithPermissions(updated) });
}

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }
  if (!canManageUsers(sessionUser.role)) {
    return NextResponse.json({ success: false, message: 'Akses manajemen user ditolak.' }, { status: 403 });
  }

  const { id } = await context.params;
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) {
    return NextResponse.json({ success: false, message: 'User tidak ditemukan.' }, { status: 404 });
  }
  if (target.username === 'superadmin' || target.id === sessionUser.id) {
    return NextResponse.json(
      { success: false, message: 'Tidak dapat menghapus akun yang sedang dipakai atau akun utama superadmin.' },
      { status: 400 }
    );
  }
  if (target.role === 'Super Admin' && sessionUser.role !== 'Super Admin') {
    return NextResponse.json(
      { success: false, message: 'Hanya Super Admin yang dapat menghapus akun Super Admin.' },
      { status: 403 }
    );
  }

  await prisma.user.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
