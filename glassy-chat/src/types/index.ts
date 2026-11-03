export type { Profile, Conversation, ConversationMember, Message } from './database'
export interface ChatPreview { conversation: import('./database').Conversation; peer: import('./database').Profile; lastMessage: import('./database').Message | null; unread: number }
