import { getSupabaseClient } from '../lib/supabase'
import type { ChatPreview, Conversation, ConversationMember, Message, Profile } from '../types'

export async function listChats(userId: string): Promise<ChatPreview[]> {
  const supabase = getSupabaseClient()
  const { data: memberships, error: memberError } = await supabase.from('conversation_members').select('*').eq('user_id', userId)
  if (memberError) throw memberError
  const memberRows = (memberships ?? []) as ConversationMember[]
  if (!memberRows.length) return []
  const ids = memberRows.map((m) => m.conversation_id)
  const [{ data: conversations, error: conversationError }, { data: allMembers, error: allMembersError }, { data: messages, error: messagesError }] = await Promise.all([
    supabase.from('conversations').select('*').in('id', ids).order('updated_at', { ascending: false }),
    supabase.from('conversation_members').select('*').in('conversation_id', ids),
    supabase.from('messages').select('*').in('conversation_id', ids).order('created_at', { ascending: false }).limit(300),
  ])
  if (conversationError) throw conversationError
  if (allMembersError) throw allMembersError
  if (messagesError) throw messagesError
  const otherIds = [...new Set(((allMembers ?? []) as ConversationMember[]).filter((m) => m.user_id !== userId).map((m) => m.user_id))]
  const { data: profiles, error: profilesError } = await supabase.from('profiles').select('*').in('id', otherIds)
  if (profilesError) throw profilesError
  const profileMap = new Map(((profiles ?? []) as Profile[]).map((p) => [p.id,p]))
  const messageRows = (messages ?? []) as Message[]
  return ((conversations ?? []) as Conversation[]).flatMap((conversation) => {
    const own = memberRows.find((m) => m.conversation_id === conversation.id)
    const peerMembership = ((allMembers ?? []) as ConversationMember[]).find((m) => m.conversation_id === conversation.id && m.user_id !== userId)
    const peer = peerMembership ? profileMap.get(peerMembership.user_id) : undefined
    if (!own || !peer) return []
    const conversationMessages = messageRows.filter((m) => m.conversation_id === conversation.id)
    const lastMessage = conversationMessages[0] ?? null
    const unread = conversationMessages.filter((m) => m.sender_id !== userId && (!own.last_read_at || new Date(m.created_at) > new Date(own.last_read_at))).length
    return [{ conversation, peer, lastMessage, unread }]
  })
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

export async function sendMessage(conversationId: string, content: string, id: string) {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.from('messages').insert({ id, conversation_id: conversationId, content: content.trim() }).select().single()
  if (error) throw error
  return data as Message
}

export async function markConversationRead(conversationId: string, userId: string) {
  const supabase = getSupabaseClient()
  const { error } = await supabase.from('conversation_members').update({ last_read_at: new Date().toISOString() }).eq('conversation_id', conversationId).eq('user_id', userId)
  if (error) throw error
}
