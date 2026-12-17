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

  if (!currentPassword || newPassword.length < 6) {
    return NextResponse.json(
      { success: false, message: 'Password lama wajib diisi dan password baru minimal 6 karakter.' },
      { status: 400 }
    );
  }

  const dbUser = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!dbUser || !verifyPassword(currentPassword, dbUser.passwordHash)) {
    return NextResponse.json({ success: false, message: 'Password lama tidak sesuai.' }, { status: 400 });
  }

  await prisma.user.update({
    where: { id: dbUser.id },
    data: { passwordHash: hashPassword(newPassword), mustChangePass: false },
  });

  return NextResponse.json({ success: true, message: 'Password berhasil diperbarui.' });
}
