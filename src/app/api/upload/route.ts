import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { detectImageTypeFromBytes, saveUploadedImage } from '@/lib/fileStorage';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB maksimal setelah kompresi client

export async function POST(req: Request) {
  let sessionUser = null;
  try {
    sessionUser = await getSessionUser();
  } catch (error) {
    return NextResponse.json(
      { success: false, message: 'Database belum terjangkau saat memeriksa sesi.', error: String(error) },
      { status: 503 }
    );
  }
  if (!sessionUser) {
    return NextResponse.json({ success: false, message: 'Silakan login terlebih dahulu.' }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ success: false, message: 'Request upload harus berupa multipart/form-data.' }, { status: 400 });
  }

  const file = formData.get('file');
  const category = formData.get('category');

  if (!(file instanceof File)) {
    return NextResponse.json({ success: false, message: 'File gambar wajib disertakan.' }, { status: 400 });
  }

  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { success: false, message: 'Ukuran file tidak valid atau melebihi batas 5 MB.' },
      { status: 400 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (!detectImageTypeFromBytes(buffer)) {
    return NextResponse.json(
      { success: false, message: 'Hanya gambar JPEG, PNG, atau WebP valid yang diperbolehkan.' },
      { status: 400 }
    );
  }

  try {
    const saved = await saveUploadedImage(buffer, category);
    return NextResponse.json({ success: true, ...saved }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: 'Gagal menyimpan file ke server.', error: String(error) },
      { status: 500 }
    );
  }
}
