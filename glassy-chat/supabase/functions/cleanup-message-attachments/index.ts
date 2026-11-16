import { createClient } from 'npm:@supabase/supabase-js@2.81.1'

const BUCKET = 'message-attachments'
const RETENTION_DAYS = 30
const PAGE_SIZE = 100
const MAX_SCANNED_PER_RUN = 1000
const VALID_ATTACHMENT_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type ExpiredCandidate = { id: string; attachment_path: string }
type StorageErrorLike = { statusCode?: number | string; message?: string }

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function isMissingObject(error: StorageErrorLike) {
  return String(error.statusCode ?? '') === '404' || /not found|does not exist/i.test(error.message ?? '')
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const token = request.headers.get('x-attachment-cleanup-token')
  if (!token || token.length > 200) return json({ error: 'Unauthorized' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) return json({ error: 'Cleanup service is not configured' }, 500)

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: authorized, error: authorizationError } = await supabase.rpc(
    'authorize_message_attachment_cleanup',
    { p_token: token },
  )
  if (authorizationError || authorized !== true) return json({ error: 'Unauthorized' }, 401)

  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString()
  let cursorId: string | null = null
  let scanned = 0
  let expired = 0
  let failed = 0

  while (scanned < MAX_SCANNED_PER_RUN) {
    const limit = Math.min(PAGE_SIZE, MAX_SCANNED_PER_RUN - scanned)
    let query = supabase
      .from('messages')
      .select('id, attachment_path')
      .not('attachment_path', 'is', null)
      .lte('created_at', cutoff)
      .order('id', { ascending: true })
      .limit(limit)
    if (cursorId) query = query.gt('id', cursorId)

    const { data: candidates, error: queryError } = await query
    if (queryError) {
      console.error('Attachment cleanup query failed:', queryError.message)
      return json({ error: 'Could not load expired attachments', scanned, expired, failed }, 500)
    }
    if (!candidates?.length) break

    const rows = candidates as ExpiredCandidate[]
    scanned += rows.length
    cursorId = rows[rows.length - 1].id

    const safeRows = rows.filter((row) => VALID_ATTACHMENT_PATH.test(row.attachment_path))
    failed += rows.length - safeRows.length
    if (!safeRows.length) continue

    const paths = safeRows.map((row) => row.attachment_path)
    const { error: removeError } = await supabase.storage.from(BUCKET).remove(paths)
    if (!removeError) {
      const { error: updateError } = await supabase
        .from('messages')
        .update({ attachment_path: null, attachment_expired_at: new Date().toISOString() })
        .in('id', safeRows.map((row) => row.id))
        .in('attachment_path', paths)

      if (updateError) {
        console.error('Attachment metadata update failed after Storage deletion:', updateError.message)
        failed += safeRows.length
      } else {
        expired += safeRows.length
      }
      continue
    }

    // If a batch contains a bad object, retry one by one so successful deletions
    // are still recorded and failed files can be retried by the next scheduled run.
    console.error('Attachment batch deletion failed; retrying individually:', removeError.message)
    for (const row of safeRows) {
      const { error: singleRemoveError } = await supabase.storage.from(BUCKET).remove([row.attachment_path])
      if (singleRemoveError && !isMissingObject(singleRemoveError as StorageErrorLike)) {
        failed += 1
        continue
      }

      const { error: updateError } = await supabase
        .from('messages')
        .update({ attachment_path: null, attachment_expired_at: new Date().toISOString() })
        .eq('id', row.id)
        .eq('attachment_path', row.attachment_path)

      if (updateError) {
        console.error('Attachment metadata update failed:', updateError.message)
        failed += 1
      } else {
        expired += 1
      }
    }
  }

  return json({
    scanned,
    expired,
    failed,
    morePending: scanned >= MAX_SCANNED_PER_RUN,
    retentionDays: RETENTION_DAYS,
  })
})
