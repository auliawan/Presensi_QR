export function formatAuthError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes('invalid login credentials')) {
    return 'Email atau password salah.';
  }
  if (normalized.includes('email not confirmed')) {
    return 'Email belum dikonfirmasi. Buka kotak masuk email Anda terlebih dahulu.';
  }
  if (normalized.includes('user already registered')) {
    return 'Email sudah terdaftar. Silakan masuk.';
  }
  if (normalized.includes('password should be at least')) {
    return 'Password minimal 6 karakter.';
  }
  if (normalized.includes('rate limit')) {
    return 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.';
  }
  return message;
}
