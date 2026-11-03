export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Profile = {
  id: string
  username: string
  display_name: string
  avatar_url: string | null
  bio: string
  created_at: string
  updated_at: string
}

export type Conversation = {
  id: string
  type: 'private'
  user_low: string
  user_high: string
  created_at: string
  updated_at: string
}

export type ConversationMember = {
  id: string
  conversation_id: string
  user_id: string
  joined_at: string
  last_read_at: string | null
}

export type Message = {
  id: string
  conversation_id: string
  sender_id: string
  content: string
  created_at: string
  updated_at: string
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: Profile
        Insert: Pick<Profile, 'id' | 'username' | 'display_name'> & Partial<Profile>
        Update: Partial<Omit<Profile, 'id' | 'created_at'>>
        Relationships: []
      }
      conversations: {
        Row: Conversation
        Insert: Partial<Conversation>
        Update: Partial<Conversation>
        Relationships: []
      }
      conversation_members: {
        Row: ConversationMember
        Insert: Partial<ConversationMember>
        Update: Partial<ConversationMember>
        Relationships: []
      }
      messages: {
        Row: Message
        Insert: Pick<Message, 'conversation_id' | 'content'> & Partial<Pick<Message, 'id' | 'sender_id' | 'created_at' | 'updated_at'>>
        Update: Partial<Pick<Message, 'content' | 'updated_at'>>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      create_private_conversation: {
        Args: { p_target_user_id: string }
        Returns: string
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
