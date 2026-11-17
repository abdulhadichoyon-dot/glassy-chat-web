import { getSupabaseClient } from '../lib/supabase'
import type { ChatPreview, Conversation, ConversationMember, Message, Profile } from '../types'

export const MESSAGE_ATTACHMENT_BUCKET = 'message-attachments'
export const MAX_MESSAGE_ATTACHMENT_SIZE = 10 * 1024 * 1024

export function validateMessageAttachment(file: File) {
  if (file.size < 1) throw new Error('Choose a file that is not empty.')
  if (file.size > MAX_MESSAGE_ATTACHMENT_SIZE) throw new Error('Files must be 10 MiB or smaller.')
  if (!file.name.trim()) throw new Error('This file does not have a name.')
  if (file.name.trim().length > 255) throw new Error('File names must be 255 characters or fewer.')
}

export async function listChats(userId: string): Promise<ChatPreview[]> {
  const supabase = getSupabaseClient()
  const { data: memberships, error: memberError } = await supabase.from('conversation_members').select('*').eq('user_id', userId)
  if (memberError) throw memberError
  const memberRows = (memberships ?? []) as ConversationMember[]
  if (!memberRows.length) return []
  const ids = memberRows.map((m) => m.conversation_id)
  const [{ data: conversations, error: conversationError }, { data: allMembers, error: allMembersError }] = await Promise.all([
    supabase.from('conversations').select('*').in('id', ids).order('updated_at', { ascending: false }),
    supabase.from('conversation_members').select('*').in('conversation_id', ids),
  ])
  if (conversationError) throw conversationError
  if (allMembersError) throw allMembersError

  const ownByConversation = new Map(memberRows.map((m) => [m.conversation_id, m]))
  const peerByConversation = new Map<string, ConversationMember>()
  for (const membership of (allMembers ?? []) as ConversationMember[]) {
    if (membership.user_id !== userId) peerByConversation.set(membership.conversation_id, membership)
  }
  const otherIds = [...new Set([...peerByConversation.values()].map((m) => m.user_id))]
  const { data: profiles, error: profilesError } = await supabase.from('profiles').select('*').in('id', otherIds)
  if (profilesError) throw profilesError
  const profileMap = new Map(((profiles ?? []) as Profile[]).map((p) => [p.id, p]))

  // Per-conversation summary queries keep older threads accurate: a single capped
  // message query would drop conversations outside the window and zero their badges.
  const previews = await Promise.all(((conversations ?? []) as Conversation[]).map(async (conversation): Promise<ChatPreview | null> => {
    const own = ownByConversation.get(conversation.id)
    const peerMembership = peerByConversation.get(conversation.id)
    const peer = peerMembership ? profileMap.get(peerMembership.user_id) : undefined
    if (!own || !peer) return null

    const lastMessageQuery = supabase.from('messages').select('*')
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    let unreadQuery = supabase.from('messages').select('id', { count: 'exact', head: true })
      .eq('conversation_id', conversation.id)
      .neq('sender_id', userId)
    if (own.last_read_at) unreadQuery = unreadQuery.gt('created_at', own.last_read_at)

    const [lastResult, unreadResult] = await Promise.all([lastMessageQuery, unreadQuery])
    if (lastResult.error) throw lastResult.error
    if (unreadResult.error) throw unreadResult.error
    return { conversation, peer, lastMessage: (lastResult.data as Message | null) ?? null, unread: unreadResult.count ?? 0 }
  }))

  return previews.filter((preview): preview is ChatPreview => preview !== null)
}

export async function startPrivateConversation(targetUserId: string) {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('create_private_conversation', { p_target_user_id: targetUserId })
  if (error) throw error
  return data as string
}

export async function getMessages(conversationId: string) {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.from('messages').select('*').eq('conversation_id', conversationId).order('created_at', { ascending: true }).limit(100)
  if (error) throw error
  return (data ?? []) as Message[]
}

export async function sendMessage(conversationId: string, content: string, id: string, file?: File) {
  const supabase = getSupabaseClient()
  const trimmedContent = content.trim()
  if (trimmedContent.length > 4000) throw new Error('Messages must be 4,000 characters or fewer.')
  if (!trimmedContent && !file) throw new Error('Write a message or attach a file.')
  if (file) validateMessageAttachment(file)

  let attachmentPath: string | null = null
  if (file) {
    const { data: userResult, error: userError } = await supabase.auth.getUser()
    if (userError) throw userError
    const userId = userResult.user?.id
    if (!userId) throw new Error('Sign in again before sharing a file.')

    attachmentPath = `${conversationId}/${userId}/${crypto.randomUUID()}`
    const { error: uploadError } = await supabase.storage.from(MESSAGE_ATTACHMENT_BUCKET).upload(attachmentPath, file, {
      cacheControl: '3600',
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    })
    if (uploadError) throw uploadError
  }

  const messageInsert = file ? {
    id,
    conversation_id: conversationId,
    content: trimmedContent,
    attachment_path: attachmentPath,
    attachment_name: file.name.trim(),
    attachment_mime_type: file.type || 'application/octet-stream',
    attachment_size: file.size,
  } : { id, conversation_id: conversationId, content: trimmedContent }
  const { data, error } = await supabase.from('messages').insert(messageInsert).select().single()

  if (error) {
    if (attachmentPath) {
      const { error: cleanupError } = await supabase.storage.from(MESSAGE_ATTACHMENT_BUCKET).remove([attachmentPath])
      if (cleanupError) console.error('Could not remove an unreferenced message upload:', cleanupError.message)
    }
    throw error
  }
  return data as Message
}

export async function downloadMessageAttachment(path: string, fileName: string) {
  // Open the tab synchronously inside the user's click, before network work can
  // consume transient browser activation and cause the eventual download to fail.
  const downloadWindow = window.open('', '_blank')
  if (!downloadWindow) {
    throw new Error('Your browser blocked the download window. Allow pop-ups for this site and try again.')
  }
  downloadWindow.opener = null

  const safeFileName = fileName.replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim() || 'shared-file'
  try {
    const { data, error } = await getSupabaseClient().storage
      .from(MESSAGE_ATTACHMENT_BUCKET)
      .createSignedUrl(path, 60, { download: encodeURIComponent(safeFileName) })
    if (error) throw error
    if (downloadWindow.closed) return
    // Storage authorizes the current user before issuing this short-lived URL;
    // server-side download mode also avoids buffering the file in the browser.
    downloadWindow.location.replace(data.signedUrl)
  } catch (cause) {
    downloadWindow.close()
    throw cause
  }
}

export async function markConversationRead(conversationId: string, userId: string) {
  const supabase = getSupabaseClient()
  const { error } = await supabase.from('conversation_members').update({ last_read_at: new Date().toISOString() }).eq('conversation_id', conversationId).eq('user_id', userId)
  if (error) throw error
}
