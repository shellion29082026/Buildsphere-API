const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Set ${k}. See .env.example.`);
  return v;
};
export const config = {
  get databaseUrl() {
    return need('DATABASE_URL');
  },
  get jwtSecret() {
    const s = need('JWT_SECRET');
    if (s.length < 32) throw new Error('JWT_SECRET must have at least 32 characters');
    return s;
  },
  origins: (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  port: Number(process.env.PORT ?? 4000),
  production: process.env.NODE_ENV === 'production',
  showCodes: process.env.SHOW_CODES === 'true' && process.env.NODE_ENV !== 'production',
  trustProxy: process.env.TRUST_PROXY === 'true',
  accessMinutes: 15,
  refreshDays: 30,
  maxFileBytes: 4 * 1024 * 1024, // Vercel refuses larger request bodies
};
