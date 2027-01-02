/* Masar Mobile PWA — Supabase Cloud Adapter (v45)
 * Uses pinned @supabase/supabase-js@2.49.4 ESM + Postgres RLS + Atomic RPCs.
 * Exposes ONLY public URL + publishable key via window.MASAR_SUPABASE_CONFIG.
 */

let sbClient = null;

export function getSupabaseConfig() {
  const cfg = (typeof window !== 'undefined' && window.MASAR_SUPABASE_CONFIG) || null;
  if (!cfg || typeof cfg !== 'object') return null;
  const url = String(cfg.url || '').trim().replace(/\/+$/, '');
  const key = String(cfg.publishableKey || cfg.anonKey || '').trim();
  if (!url.startsWith('https://') || !key) return null;
  return { url, publishableKey: key };
}

export async function getSupabaseClient() {
  if (sbClient) return sbClient;
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
  sbClient = createClient(cfg.url, cfg.publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  });
  return sbClient;
}

export function normalizeSupabaseUser(user) {
  if (!user || !user.id) return null;
  return {
    uid: String(user.id),
    email: String(user.email || ''),
    displayName: String(user.user_metadata?.full_name || user.user_metadata?.name || ''),
    provider: 'supabase',
    raw: user,
  };
}

export async function signInWithGoogle() {
  const sb = await getSupabaseClient();
  if (!sb) throw new Error('إعدادات Supabase غير مكتملة');
  const redirectTo = window.location.origin + window.location.pathname;
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error) throw error;
}

export async function signInWithEmailPassword(email, password) {
  const sb = await getSupabaseClient();
  if (!sb) throw new Error('إعدادات Supabase غير مكتملة');
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return normalizeSupabaseUser(data?.user);
}

export async function signOut() {
  const sb = await getSupabaseClient();
  if (!sb) return;
  await sb.auth.signOut().catch(() => {});
}

export async function getAdminStatus() {
  const sb = await getSupabaseClient();
  if (!sb) return { resolved: true, isAdmin: false, isOwner: false };
  try { await sb.rpc('ensure_owner_bootstrap'); } catch {}
  const { data, error } = await sb.rpc('get_my_admin_status');
  if (error) return { resolved: false, isAdmin: false, isOwner: false };
  return {
    resolved: true,
    isAdmin: Boolean(data?.isAdmin),
    isOwner: Boolean(data?.isOwner),
  };
}

export async function claimLegacyMigration() {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, migrated: false };
  const { data, error } = await sb.rpc('claim_legacy_migration');
  if (error) return { ok: false, migrated: false };
  return data || { ok: true, migrated: false };
}

export async function pullClaimPolicy() {
  const sb = await getSupabaseClient();
  if (!sb) return false;
  const { data } = await sb
    .from('app_config')
    .select('value')
    .eq('key', 'claim_policy')
    .maybeSingle();
  return Boolean(data?.value?.requireClaimCode === true);
}

export async function pullPublicCatalog() {
  const sb = await getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb
    .from('public_catalog')
    .select('payload,version,updated_at')
    .eq('id', 1)
    .maybeSingle();
  if (error || !data || !data.payload) return null;
  return data.payload;
}

export async function pullLeaderboard(isAdmin) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const table = isAdmin ? 'admin_leaderboard' : 'public_leaderboard';
  const { data, error } = await sb
    .from(table)
    .select(isAdmin ? 'payload,version,updated_at' : 'payload,peers_hidden,version,updated_at')
    .eq('id', 1)
    .maybeSingle();
  if (error || !data || !data.payload) {
    if (isAdmin) {
      return pullLeaderboard(false);
    }
    return { ok: false, error: 'لم يُنشر الليدربورد بعد — اطلب من الأدمن مزامنة الدرجات.' };
  }
  const peersHidden = Boolean(data.peers_hidden || data.payload.peersHidden);
  return {
    ok: true,
    payload: data.payload,
    peersHidden,
    canTogglePeersHidden: Boolean(isAdmin),
  };
}

export async function getLinkedUniversityId(uid) {
  const sb = await getSupabaseClient();
  if (!sb || !uid) return '';
  const { data } = await sb
    .from('student_grade_links')
    .select('university_id')
    .eq('user_id', uid)
    .maybeSingle();
  return String(data?.university_id || '').trim().toUpperCase();
}

export async function claimAndFetchStudentGrades(universityId, claimCode = '') {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('claim_student_grade', {
    p_university_id: String(universityId || '').trim().toUpperCase(),
    p_claim_code: String(claimCode || '').trim().toUpperCase(),
  });
  if (error) {
    return { ok: false, error: error.message || 'تعذر جلب الدرجات.' };
  }
  return data || { ok: false, error: 'استجابة فارغة من السحابة.' };
}

export async function pullUserState(uid) {
  const sb = await getSupabaseClient();
  if (!sb || !uid) return null;
  const { data, error } = await sb
    .from('user_states')
    .select('payload,updated_at')
    .eq('user_id', uid)
    .maybeSingle();
  if (error || !data) return null;
  return data.payload || null;
}

export async function pushUserState(uid, payload, deviceName = 'Masar Mobile') {
  const sb = await getSupabaseClient();
  if (!sb || !uid) return false;
  const { error } = await sb
    .from('user_states')
    .upsert({
      user_id: uid,
      payload,
      device_name: String(deviceName || 'Masar Mobile').slice(0, 120),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
  return !error;
}

export async function upsertPresence(row) {
  const sb = await getSupabaseClient();
  if (!sb || !row || !row.user_id) return false;
  const { error } = await sb
    .from('user_presence')
    .upsert(row, { onConflict: 'user_id' });
  return !error;
}

export async function downloadUserFile(uid, fileId) {
  const sb = await getSupabaseClient();
  if (!sb || !uid || !fileId) return null;
  const { data: meta } = await sb
    .from('user_files')
    .select('storage_path,name,mime_type')
    .eq('user_id', uid)
    .eq('file_id', fileId)
    .maybeSingle();
  const path = meta?.storage_path || `${uid}/${fileId}`;
  const { data: blob, error } = await sb.storage.from('user-files').download(path);
  if (error || !blob) return null;
  return {
    blob,
    name: meta?.name || fileId,
    mimeType: meta?.mime_type || blob.type || 'application/octet-stream',
  };
}
