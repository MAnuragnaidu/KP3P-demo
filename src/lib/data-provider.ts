export type DataProvider = 'prisma' | 'supabase';

export function getDataProvider(): DataProvider {
  const raw = (process.env.DATA_PROVIDER ?? 'prisma').trim().toLowerCase();
  return raw === 'supabase' ? 'supabase' : 'prisma';
}
