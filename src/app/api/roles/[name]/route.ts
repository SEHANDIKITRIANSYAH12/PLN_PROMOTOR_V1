import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManageUsers, getSessionUser } from '@/lib/auth';
import { BUILT_IN_ROLES, normalizeModulePermissions } from '@/lib/rbac';

export async function PATCH(req: Request, context: { params: Promise<{ name: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManageUsers(user.role)) return NextResponse.json({ success: false, message: 'Akses manajemen role ditolak.' }, { status: 403 });
  const { name } = await context.params;
  const current = await prisma.accessRole.findUnique({ where: { name } });
  if (!current) return NextResponse.json({ success: false, message: 'Role tidak ditemukan.' }, { status: 404 });
  let body: { name?: unknown; modulePermissions?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ success: false, message: 'Format JSON tidak valid.' }, { status: 400 }); }
  const nextName = typeof body.name === 'string' ? body.name.trim() : name;
  if (nextName.length < 2 || nextName.length > 50 || BUILT_IN_ROLES.some((role) => role.toLowerCase() === nextName.toLowerCase())) return NextResponse.json({ success: false, message: 'Nama role harus 2–50 karakter. Nama Super Admin dicadangkan.' }, { status: 400 });
  try {
    const role = await prisma.$transaction(async (tx) => {
      const updatedRole = await tx.accessRole.update({ where: { name }, data: { name: nextName, modulePermissions: normalizeModulePermissions(body.modulePermissions) } });
      if (nextName !== name) await tx.user.updateMany({ where: { role: name }, data: { role: nextName } });
      return updatedRole;
    });
    return NextResponse.json({ success: true, role: { name: role.name, modulePermissions: normalizeModulePermissions(role.modulePermissions) } });
  } catch {
    return NextResponse.json({ success: false, message: 'Nama role sudah digunakan atau perubahan gagal disimpan.' }, { status: 409 });
  }
}

export async function DELETE(_req: Request, context: { params: Promise<{ name: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!canManageUsers(user.role)) return NextResponse.json({ success: false, message: 'Akses manajemen role ditolak.' }, { status: 403 });
  const { name } = await context.params;
  const assignedUsers = await prisma.user.count({ where: { role: name } });
  if (assignedUsers) return NextResponse.json({ success: false, message: `Role masih dipakai oleh ${assignedUsers} user.` }, { status: 409 });
  const deleted = await prisma.accessRole.deleteMany({ where: { name } });
  if (!deleted.count) return NextResponse.json({ success: false, message: 'Role tidak ditemukan.' }, { status: 404 });
  return NextResponse.json({ success: true });
}
