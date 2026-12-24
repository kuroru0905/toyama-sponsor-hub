import path from 'node:path';
import { startLocalSupabase } from './local-supabase';

export default async function setup() {
  const local = await startLocalSupabase(path.resolve(__dirname, '../../.cache'));
  process.env.NEXT_PUBLIC_SUPABASE_URL = local.url;
  process.env.TEST_LOCAL_DATABASE_URL = local.databaseUrl;
  return local.stop;
}
