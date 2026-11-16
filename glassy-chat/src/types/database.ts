export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]
export type Profile = { id: string; username: string; display_name: string; avatar_url: string | null; bio: string; created_at: string; updated_at: string }
export type Conversation = { id: string; type: 'private'; user_low: string; user_high: string; created_at: string; updated_at: string }
export type ConversationMember = { id: string; conversation_id: string; user_id: string; joined_at: string; last_read_at: string | null }
export type Message = {
  id: string
  conversation_id: string
  sender_id: string
  content: string
  attachment_path: string | null
  attachment_name: string | null
  attachment_mime_type: string | null
  attachment_size: number | null
  attachment_expired_at: string | null
  created_at: string
  updated_at: string
}
export type VoiceCall = { id: string; caller_id: string; receiver_id: string; status: string; created_at: string; answered_at: string | null; connected_at: string | null; ended_at: string | null; duration_seconds: number; end_reason: string | null }

export interface Database {
  public: {
    Tables: {
      profiles: { Row: Profile; Insert: Pick<Profile, 'id' | 'username' | 'display_name'> & Partial<Profile>; Update: Partial<Omit<Profile, 'id' | 'created_at'>>; Relationships: [] }
      conversations: { Row: Conversation; Insert: Partial<Conversation>; Update: Partial<Conversation>; Relationships: [] }
      conversation_members: { Row: ConversationMember; Insert: Partial<ConversationMember>; Update: Partial<ConversationMember>; Relationships: [] }
      messages: {
        Row: Message
        Insert: Pick<Message, 'conversation_id' | 'content'> & Partial<Pick<Message, 'id' | 'sender_id' | 'attachment_path' | 'attachment_name' | 'attachment_mime_type' | 'attachment_size' | 'attachment_expired_at' | 'created_at' | 'updated_at'>>
        Update: Partial<Pick<Message, 'content' | 'updated_at'>>
        Relationships: []
      }
      voice_calls: { Row: VoiceCall; Insert: Partial<VoiceCall>; Update: Partial<VoiceCall>; Relationships: [] }
    }
    Views: Record<string, never>
    Functions: {
      create_private_conversation: { Args: { p_target_user_id: string }; Returns: string }
      start_voice_call: { Args: { p_receiver_id: string }; Returns: VoiceCall }
      transition_voice_call: { Args: { p_call_id: string; p_status: string; p_reason?: string | null }; Returns: VoiceCall }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
