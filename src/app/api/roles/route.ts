import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManageUsers, getSessionUser } from '@/lib/auth';
import { BUILT_IN_ROLES, normalizeModulePermissions } from '@/lib/rbac';

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManageUsers(user.role)) return NextResponse.json({ success: false, message: 'Akses manajemen role ditolak.' }, { status: 403 });
  const roles = await prisma.accessRole.findMany({ orderBy: { name: 'asc' } });
  return NextResponse.json({ success: true, roles: roles.map((role) => ({ name: role.name, modulePermissions: normalizeModulePermissions(role.modulePermissions) })) });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManageUsers(user.role)) return NextResponse.json({ success: false, message: 'Akses manajemen role ditolak.' }, { status: 403 });
  let body: { name?: unknown; modulePermissions?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ success: false, message: 'Format JSON tidak valid.' }, { status: 400 }); }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2 || name.length > 50 || BUILT_IN_ROLES.some((role) => role.toLowerCase() === name.toLowerCase())) {
    return NextResponse.json({ success: false, message: 'Nama role harus 2–50 karakter. Nama Super Admin dicadangkan.' }, { status: 400 });
  }
  try {
    const role = await prisma.accessRole.create({ data: { name, modulePermissions: normalizeModulePermissions(body.modulePermissions) } });
    return NextResponse.json({ success: true, role: { name: role.name, modulePermissions: normalizeModulePermissions(role.modulePermissions) } }, { status: 201 });
  } catch {
    return NextResponse.json({ success: false, message: 'Nama role sudah digunakan atau role gagal disimpan.' }, { status: 409 });
  }
}
