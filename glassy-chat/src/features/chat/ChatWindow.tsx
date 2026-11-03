import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, CheckCheck, Send } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { getMessages, markConversationRead, sendMessage } from '../../services/chat.service'
import { useAuth } from '../auth/AuthProvider'
import { Avatar } from '../../components/Avatar'
import { formatTime } from '../../utils/format'
import type { Message, Profile } from '../../types'

export function ChatWindow({ conversationId, peer, onBack }: { conversationId: string; peer: Profile; onBack: () => void }) {
  const { user } = useAuth()
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    setLoading(true); setMessages([]); setError('')
    getMessages(conversationId).then((rows) => {
      if (!alive) return
      // Preserve any Realtime inserts received while the initial history request was in flight.
      setMessages((current) => {
        const merged = new Map<string, Message>(rows.map((message): [string, Message] => [message.id, message]))
        current.forEach((message) => merged.set(message.id, message))
        return [...merged.values()].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      })
    }).catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : 'Could not load messages.') }).finally(() => { if (alive) setLoading(false) })
    if (user) markConversationRead(conversationId, user.id).catch((e: unknown) => console.error('Read receipt update failed:', e))
    const channel = supabase.channel(`chat:${conversationId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` }, (payload) => {
        const incoming = payload.new as Message
        setMessages((current) => current.some((m) => m.id === incoming.id) ? current : [...current, incoming])
        if (user && incoming.sender_id !== user.id) markConversationRead(conversationId, user.id).catch((e: unknown) => console.error('Read receipt update failed:', e))
      }).subscribe((status) => { if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setError('Live connection interrupted. Messages may take a moment to sync.') })
    return () => { alive = false; void supabase.removeChannel(channel) }
  }, [conversationId, user?.id])

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages.length])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || !user || sending) return
    const id = crypto.randomUUID()
    const optimistic: Message = { id, conversation_id: conversationId, sender_id: user.id, content, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
    setMessages((current) => [...current, optimistic]); setDraft(''); setSending(true); setError('')
    try {
      const saved = await sendMessage(conversationId, content, id)
      setMessages((current) => current.map((m) => m.id === id ? saved : m))
    } catch (e) {
      setMessages((current) => current.filter((m) => m.id !== id)); setDraft(content)
      setError(e instanceof Error ? `Message not sent: ${e.message}` : 'Message not sent. Please try again.')
    } finally { setSending(false) }
  }

  return <section className="chat-window"><header className="chat-header"><button className="icon-button mobile-back" onClick={onBack} aria-label="Back to conversations"><ArrowLeft size={19}/></button><Avatar name={peer.display_name || peer.username} url={peer.avatar_url}/><div className="chat-peer"><strong>{peer.display_name || peer.username}</strong><span>@{peer.username}</span></div></header>
    <div className="message-area"><div className="day-divider"><span>YOUR PRIVATE SPACE</span></div>{loading ? <div className="chat-state">Loading conversation…</div> : messages.length === 0 ? <div className="empty-chat"><div className="empty-chat-icon"><span>✳</span></div><h3>A fresh conversation.</h3><p>Say hello to {peer.display_name || peer.username}. This space is just between you two.</p></div> : <div className="message-list">{messages.map((message,index) => { const mine = message.sender_id === user?.id; const previous = messages[index-1]; const showTime = !previous || new Date(message.created_at).getTime()-new Date(previous.created_at).getTime()>5*60*1000; return <div key={message.id} className={`message-row ${mine?'mine':'theirs'}`}>{showTime && <span className="message-time">{formatTime(message.created_at)}</span>}<div className={`message-bubble ${mine?'mine':'theirs'}`}>{message.content}</div>{mine && <span className="message-status"><CheckCheck size={13}/></span>}</div> })}<div ref={bottomRef}/></div>}{error && <div className="inline-error">{error}</div>}</div>
    <form className="composer" onSubmit={submit}><input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Write a message…" maxLength={4000} aria-label="Message"/><span className="composer-count">{draft.length > 3500 ? `${draft.length}/4000` : ''}</span><button className="send-button" type="submit" disabled={!draft.trim() || sending} aria-label="Send message"><Send size={17}/></button></form><div className="composer-footnote">Messages are private between you and {peer.display_name || peer.username}</div>
  </section>
}
