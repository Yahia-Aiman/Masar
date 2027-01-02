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

export async function getMyBoundGrades() {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('get_my_bound_grades');
  if (error) return { ok: false, error: error.message || 'تعذر التحقق من الربط الحالي.' };
  return data || { ok: false, bound: false, university_id: null, official_name: null, grades: [], payload: null };
}

export async function bindUniversityId(universityId, claimCode = '') {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('bind_university_id', {
    p_university_id: String(universityId || ''),
    p_claim_code: String(claimCode || ''),
  });
  if (error) return { ok: false, error: error.message || 'تعذر ربط الرقم الجامعي.' };
  return data || { ok: false, error: 'استجابة فارغة من السحابة.' };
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

// ---------------------------------------------------------------------------
// Phase 1 — Supabase-Native RPCs & Admin Control Center Helpers
// ---------------------------------------------------------------------------

export async function getPhase1Context() {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('get_my_phase1_context');
  if (error) return { ok: false, error: error.message || 'تعذر جلب سياق Phase 1.' };
  return data || { ok: false, error: 'استجابة فارغة من السحابة.' };
}

export async function bindMyStudentId(programId, universityId) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('bind_my_student_id', {
    p_program_id: String(programId || ''),
    p_university_id: String(universityId || '').trim(),
  });
  if (error) return { ok: false, error: error.message || 'تعذر ربط الرقم الجامعي.' };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

export async function setMyAnonymity(isAnonymous) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('set_my_anonymity', {
    p_is_anonymous: Boolean(isAnonymous),
  });
  if (error) return { ok: false, error: error.message || 'تعذر تحديث الوضع المجهول.' };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

export async function getCourseLeaderboard(offeringId, viewScope = null, sectionFilter = null) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('get_course_leaderboard', {
    p_offering_id: String(offeringId || ''),
    p_view_scope: viewScope || null,
    p_section_filter: sectionFilter || null,
  });
  if (error) return { ok: false, error: error.message || 'تعذر جلب ليدربورد المادة.' };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

export async function getOverallLeaderboard(termId, viewScope = null, sectionFilter = null) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('get_overall_leaderboard', {
    p_term_id: String(termId || ''),
    p_view_scope: viewScope || null,
    p_section_filter: sectionFilter || null,
  });
  if (error) return { ok: false, error: error.message || 'تعذر جلب الليدربورد العام.' };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

export async function adminUpdateCourseGradeConfig(offeringId, config) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data: userRes } = await sb.auth.getUser();
  const payload = {
    course_offering_id: String(offeringId || ''),
    official_coursework_max: Number(config?.official_coursework_max),
    official_final_max: Number(config?.official_final_max),
    bonus_input_mode: config?.bonus_input_mode === 'separate' ? 'separate' : 'merged',
    course_rank_metric: config?.course_rank_metric === 'effective' ? 'effective' : 'raw',
    leaderboard_mode_override: config?.leaderboard_mode_override || null,
    is_default_fallback: Boolean(config?.is_default_fallback),
    coursework_components_json: Array.isArray(config?.coursework_components_json) ? config.coursework_components_json : [],
    updated_by: userRes?.user?.id || null,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await sb
    .from('course_grade_configs')
    .upsert(payload, { onConflict: 'course_offering_id' })
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message || 'تعذر حفظ إعدادات المادة.' };
  return { ok: true, config: data };
}

export async function adminUpdateAppSettings(settingsId, cohortId, updates) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data: userRes } = await sb.auth.getUser();
  const mode = String(updates?.default_leaderboard_mode || 'rank_only');
  const minRaw = updates?.min_courses_for_official_rank;
  const minCourses = (minRaw === null || minRaw === undefined || minRaw === '') ? null : Math.max(1, parseInt(minRaw, 10) || 1);
  const body = {
    default_leaderboard_mode: mode,
    min_courses_for_official_rank: minCourses,
    squads_enabled: updates?.squads_enabled !== false,
    max_squad_members: Math.min(100, Math.max(2, parseInt(updates?.max_squad_members, 10) || 15)),
    max_squads_per_student: Math.min(50, Math.max(1, parseInt(updates?.max_squads_per_student, 10) || 5)),
    max_pending_invites_per_squad: Math.min(100, Math.max(1, parseInt(updates?.max_pending_invites_per_squad, 10) || 20)),
    updated_by: userRes?.user?.id || null,
    updated_at: new Date().toISOString(),
  };
  let q;
  if (settingsId) {
    q = sb.from('app_settings').update(body).eq('id', settingsId).select('*').single();
  } else {
    q = sb.from('app_settings').insert({ ...body, cohort_id: cohortId || null }).select('*').single();
  }
  const { data, error } = await q;
  if (error) return { ok: false, error: error.message || 'تعذر حفظ سياسة الليدربورد.' };
  return { ok: true, app_settings: data };
}

export async function adminFetchUsersAndIdentities() {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const [profRes, idRes] = await Promise.all([
    sb.from('user_profiles').select('user_id,email,display_name,cohort_id,section_group,last_seen_at,created_at').order('last_seen_at', { ascending: false }).limit(200),
    sb.from('student_identities').select('id,university_id,full_name,section_group,cohort_id,bound_user_id,bound_at,is_anonymous').order('university_id', { ascending: true }).limit(1200),
  ]);
  if (profRes.error) return { ok: false, error: profRes.error.message || 'تعذر جلب المستخدمين.' };
  if (idRes.error) return { ok: false, error: idRes.error.message || 'تعذر جلب الهويات.' };
  return { ok: true, profiles: profRes.data || [], identities: idRes.data || [] };
}

export async function adminUnbindStudentIdentity(studentIdentityId, reason = '') {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('admin_unbind_student_identity', {
    p_student_identity_id: String(studentIdentityId || ''),
    p_reason: String(reason || ''),
  });
  if (error) return { ok: false, error: error.message || 'تعذر فك الربط.' };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

export async function adminInspectStudent(targetIdentityId, termId) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('admin_inspect_student', {
    p_target_identity_id: String(targetIdentityId || ''),
    p_term_id: String(termId || ''),
  });
  if (error) return { ok: false, error: error.message || 'تعذر معاينة الطالب.' };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

export async function adminFetchAuditLogs(actionFilter = '', tableFilter = '') {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  let q = sb.from('audit_logs').select('id,actor_user_id,action,target_table,target_id,before_json,after_json,created_at').order('created_at', { ascending: false }).limit(100);
  if (actionFilter) q = q.eq('action', String(actionFilter).trim());
  if (tableFilter) q = q.eq('target_table', String(tableFilter).trim());
  const { data, error } = await q;
  if (error) return { ok: false, error: error.message || 'تعذر جلب سجل التدقيق.' };
  return { ok: true, logs: data || [] };
}

export async function adminExportBackupJson() {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('admin_export_backup_json');
  if (error) return { ok: false, error: error.message || 'تعذر تصدير النسخة الاحتياطية.' };
  return { ok: true, snapshot: data };
}

export async function adminFetchGradeBatches(offeringId = '') {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  let q = sb.from('grade_upload_batches').select('id,course_offering_id,status,uploaded_by,published_by,published_at,anomalies_json,created_at').order('created_at', { ascending: false }).limit(40);
  if (offeringId) q = q.eq('course_offering_id', String(offeringId));
  const { data, error } = await q;
  if (error) return { ok: false, error: error.message || 'تعذر جلب دفعات الرفع.' };
  return { ok: true, batches: data || [] };
}

export async function adminStageGradeBatch(offeringId, rows) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('admin_stage_grade_batch', {
    p_offering_id: String(offeringId || ''),
    p_rows: Array.isArray(rows) ? rows : [],
  });
  if (error) return { ok: false, error: error.message || 'تعذر تجهيز المسودة.' };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

export async function adminPublishGradeBatch(batchId) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('admin_publish_grade_batch', {
    p_batch_id: String(batchId || ''),
  });
  if (error) return { ok: false, error: error.message || 'تعذر نشر الدفعة.' };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

export async function adminRollbackGradeBatch(batchId) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc('admin_rollback_grade_batch', {
    p_batch_id: String(batchId || ''),
  });
  if (error) return { ok: false, error: error.message || 'تعذر التراجع عن الدفعة.' };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

// ---------------------------------------------------------------------------
// Private Friend Squads RPC Wrappers (Dual Invite: Code/Link + Blind ID)
// ---------------------------------------------------------------------------

async function _callSquadRpc(fnName, params, fallbackErr) {
  const sb = await getSupabaseClient();
  if (!sb) return { ok: false, error: 'غير متصل بـ Supabase.' };
  const { data, error } = await sb.rpc(fnName, params || {});
  if (error) return { ok: false, error: error.message || fallbackErr };
  return data || { ok: false, error: 'استجابة فارغة.' };
}

export const createFriendSquad = (name, termId) => _callSquadRpc('create_friend_squad', { p_name: String(name || ''), p_term_id: String(termId || '') }, 'تعذر إنشاء الجروب.');
export const previewFriendSquadByCode = (code) => _callSquadRpc('preview_friend_squad_by_code', { p_invite_code: String(code || '') }, 'تعذر معاينة الجروب.');
export const joinFriendSquad = (code) => _callSquadRpc('join_friend_squad', { p_invite_code: String(code || '') }, 'تعذر الانضمام للجروب.');
export const sendSquadInviteById = (squadId, targetUniversityId) => _callSquadRpc('send_squad_invite_by_id', { p_squad_id: String(squadId || ''), p_target_university_id: String(targetUniversityId || '') }, 'تعذر إرسال الدعوة.');
export const getMySquadInvites = () => _callSquadRpc('get_my_squad_invites', {}, 'تعذر جلب الدعوات الواردة.');
export const respondSquadInvite = (inviteId, action) => _callSquadRpc('respond_squad_invite', { p_invite_id: String(inviteId || ''), p_action: String(action || '') }, 'تعذر الرد على الدعوة.');
export const leaveFriendSquad = (squadId) => _callSquadRpc('leave_friend_squad', { p_squad_id: String(squadId || '') }, 'تعذر مغادرة الجروب.');
export const removeSquadMember = (squadId, targetIdentityId) => _callSquadRpc('remove_squad_member', { p_squad_id: String(squadId || ''), p_target_identity_id: String(targetIdentityId || '') }, 'تعذر إزالة العضو.');
export const regenerateSquadInviteCode = (squadId) => _callSquadRpc('regenerate_squad_invite_code', { p_squad_id: String(squadId || '') }, 'تعذر تجديد كود الدعوة.');
export const toggleSquadInvites = (squadId, enabled) => _callSquadRpc('toggle_squad_invites', { p_squad_id: String(squadId || ''), p_enabled: Boolean(enabled) }, 'تعذر تعديل حالة الدعوات.');
export const deleteFriendSquad = (squadId) => _callSquadRpc('delete_friend_squad', { p_squad_id: String(squadId || '') }, 'تعذر حذف الجروب.');
export const getMyFriendSquads = (termId) => _callSquadRpc('get_my_friend_squads', { p_term_id: String(termId || '') }, 'تعذر جلب جروباتك.');
export const getSquadLeaderboard = (squadId, termId, offeringId = null) => _callSquadRpc('get_squad_leaderboard', { p_squad_id: String(squadId || ''), p_term_id: String(termId || ''), p_offering_id: offeringId || null }, 'تعذر جلب ترتيب الجروب.');
