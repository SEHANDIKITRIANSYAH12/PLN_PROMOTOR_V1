import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser, hashPassword, verifyPassword } from '@/lib/auth';

export async function POST(req: Request) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ success: false, message: 'Silakan login terlebih dahulu.' }, { status: 401 });
  }

  let body: { currentPassword?: unknown; newPassword?: unknown };
  try {
    body = (await req.json()) as { currentPassword?: unknown; newPassword?: unknown };
  } catch {
    return NextResponse.json({ success: false, message: 'Format request tidak valid.' }, { status: 400 });
  }

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if ((!currentPassword && !sessionUser.mustChangePass) || newPassword.length < 12) {
    return NextResponse.json(
      { success: false, message: 'Password baru minimal 12 karakter; password lama wajib diisi kecuali untuk akun bootstrap.' },
      { status: 400 }
    );
  }

  const dbUser = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!dbUser || (!sessionUser.mustChangePass && !verifyPassword(currentPassword, dbUser.passwordHash))) {
    return NextResponse.json({ success: false, message: 'Password lama tidak sesuai.' }, { status: 400 });
  }

  await prisma.user.update({
    where: { id: dbUser.id },
    data: { passwordHash: hashPassword(newPassword), mustChangePass: false },
  });

  return NextResponse.json({ success: true, message: 'Password berhasil diperbarui.', user: { ...sessionUser, mustChangePass: false } });
}
