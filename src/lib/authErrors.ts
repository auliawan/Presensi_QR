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
  if (normalized.includes('password should be at least') || normalized.includes('weak password')) {
    return 'Password terlalu lemah. Gunakan minimal 6 karakter dengan kombinasi yang lebih kuat.';
  }
  if (normalized.includes('new password should be different')) {
    return 'Password baru harus berbeda dari password saat ini.';
  }
  if (normalized.includes('expired') || normalized.includes('invalid') && normalized.includes('token')) {
    return 'Tautan reset password tidak valid atau sudah kedaluwarsa.';
  }
  if (normalized.includes('rate limit')) {
    return 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.';
  }
  return message;
}
