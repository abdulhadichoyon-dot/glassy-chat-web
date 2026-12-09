import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Command, MessageCircle, Search, Settings2, Wifi, WifiOff } from 'lucide-react'
import { Avatar } from '../../components/Avatar'
import { useAuth } from '../auth/AuthProvider'
import { listChats, markConversationRead, startPrivateConversation } from '../../services/chat.service'
import { ChatWindow } from './ChatWindow'
import { UserSearch } from '../discovery/UserSearch'
import { SettingsPanel } from '../profile/SettingsPanel'
import { formatListTime } from '../../utils/format'
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase'
import type { ChatPreview, Profile } from '../../types'

const BRAND_ICON = '/iconsax/iconsax-ai-commentary-4a1ec5ec3987-.svg'

export function ChatDashboard() {
  const { user, profile } = useAuth()
  const [chats, setChats] = useState<ChatPreview[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [connected, setConnected] = useState(false)
  const [starting, setStarting] = useState(false)
  const refreshSequence = useRef(0)

  const refresh = useCallback(async () => {
    if (!user) return
    const sequence = ++refreshSequence.current
    try {
      const rows = await listChats(user.id)
      if (sequence !== refreshSequence.current) return
      setChats(rows)
      setError('')
    } catch (cause) {
      if (sequence !== refreshSequence.current) return
      setError(cause instanceof Error ? cause.message : 'Could not load conversations.')
    } finally {
      if (sequence === refreshSequence.current) setLoading(false)
    }
  }, [user?.id])

  useEffect(() => { void refresh() }, [refresh])

  useEffect(() => {
    if (!isSupabaseConfigured) return
    const supabase = getSupabaseClient()
    const channel = supabase.channel('glassy-presence').subscribe((status) => {
      setConnected(status === 'SUBSCRIBED')
    })
    return () => { void supabase.removeChannel(channel) }
  }, [])

  useEffect(() => {
    if (!user || !isSupabaseConfigured) return
    const supabase = getSupabaseClient()
    const channel = supabase.channel(`inbox:${user.id}`)
      // `conversations` is not in the supabase_realtime publication, so subscribing
      // to it never delivers events; message inserts keep the inbox current.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => void refresh())
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [user?.id, refresh])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearchOpen(true)
      }
      if (event.key === 'Escape') {
        setSearchOpen(false)
        setSettingsOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const active = chats.find((chat) => chat.conversation.id === activeId)

  async function openProfile(peer: Profile) {
    if (starting) return
    setStarting(true)
    setError('')
    try {
      const id = await startPrivateConversation(peer.id)
      await refresh()
      setActiveId(id)
      setSearchOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start conversation.')
    } finally {
      setStarting(false)
    }
  }

  function selectChat(chat: ChatPreview) {
    setActiveId(chat.conversation.id)
    setChats((current) => current.map((item) => item.conversation.id === chat.conversation.id ? { ...item, unread: 0 } : item))
    if (user) {
      markConversationRead(chat.conversation.id, user.id).catch((cause: unknown) => {
        console.error('Read receipt failed', cause)
      })
    }
  }

  const ownName = profile?.display_name || profile?.username || 'Your profile'

  return (
    <main className="app-shell">
      <aside className={`sidebar ${activeId ? 'sidebar-hidden-mobile' : ''}`}>
        <div className="sidebar-top">
          <a className="brand-lockup" href="/" aria-label="Glassy Chat home">
            <span className="brand-mark"><img src={BRAND_ICON} alt="" /></span>
            <span className="brand-word">glassy<span className="brand-light">chat</span></span>
          </a>
          <button className="new-chat-button pill-action" onClick={() => setSearchOpen(true)} aria-label="Start a new conversation" type="button">
            <span className="pill-action-content"><img src="/iconsax/iconsax-ai-add-3c533e560660-.svg" alt="" /><span>New chat</span></span>
          </button>
        </div>

        <div className="sidebar-welcome">
          <span className="eyebrow">YOUR PRIVATE INBOX</span>
          <h1>Stay close<span>.</span></h1>
          <p>The good conversations deserve a place of their own.</p>
        </div>

        <button className="inbox-search" onClick={() => setSearchOpen(true)} type="button">
          <Search size={17} />
          <span>Find people or start a chat</span>
          <kbd><Command size={10} /> K</kbd>
        </button>

        <div className="section-heading">
          <span>RECENT CONVERSATIONS</span>
          <span className="chat-total">{chats.length.toString().padStart(2, '0')}</span>
        </div>

        <div className="conversation-list" aria-label="Your conversations">
          {loading ? (
            <div className="conversation-skeletons" aria-label="Loading conversations">
              {[0, 1, 2].map((item) => <div className="conversation-skeleton" key={item}><i /><span><b /><em /></span></div>)}
            </div>
          ) : chats.length ? chats.map((chat) => {
            const peerName = chat.peer.display_name || chat.peer.username
            return (
              <button
                key={chat.conversation.id}
                className={`conversation-item ${activeId === chat.conversation.id ? 'selected' : ''}`}
                onClick={() => selectChat(chat)}
                type="button"
                aria-current={activeId === chat.conversation.id ? 'true' : undefined}
              >
                <span className="conversation-avatar-wrap"><Avatar name={peerName} url={chat.peer.avatar_url} /></span>
                <span className="conversation-copy">
                  <span className="conversation-line">
                    <strong>{peerName}</strong>
                    <time>{chat.lastMessage ? formatListTime(chat.lastMessage.created_at) : ''}</time>
                  </span>
                  <span className="conversation-line">
                    <span className="last-message">{chat.lastMessage ? (chat.lastMessage.content || (chat.lastMessage.attachment_name ? `${chat.lastMessage.attachment_expired_at ? 'Expired file' : 'File'}: ${chat.lastMessage.attachment_name}` : 'Message')) : 'Start a conversation'}</span>
                    {chat.unread > 0 && <i className="unread-count" aria-label={`${chat.unread} unread messages`}>{chat.unread > 9 ? '9+' : chat.unread}</i>}
                  </span>
                </span>
                <span className="conversation-arrow" aria-hidden="true"><ArrowUpRight size={14} /></span>
              </button>
            )
          }) : (
            <div className="empty-inbox">
              <span className="empty-inbox-icon"><MessageCircle size={23} /></span>
              <strong>Room for a first hello.</strong>
              <span>Find someone you know and start a private conversation.</span>
              <button onClick={() => setSearchOpen(true)} type="button">Find someone <ArrowUpRight size={14} /></button>
            </div>
          )}
        </div>

        <div className="sidebar-bottom">
          <div className="connection-state" role="status">
            <span className={`connection-dot ${connected ? 'online' : ''}`} />
            <span>{connected ? 'Connected and syncing' : 'Establishing connection'}</span>
            {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
          </div>
          <button className="account-button" onClick={() => setSettingsOpen(true)} type="button" aria-label={`Open settings for ${ownName}`}>
            <Avatar name={ownName} url={profile?.avatar_url} size="lg" />
            <span><strong>{ownName}</strong><small>@{profile?.username}</small></span>
            <Settings2 size={17} />
          </button>
          <div className="sidebar-legal"><span>GLASSY CHAT</span><span>MADE FOR YOUR PEOPLE</span></div>
        </div>
      </aside>

      <section className={`main-panel ${activeId ? 'main-panel-active' : ''}`}>
        {active ? (
          <ChatWindow key={active.conversation.id} conversationId={active.conversation.id} peer={active.peer} onBack={() => setActiveId(null)} />
        ) : (
          <div className="welcome-panel">
            <div className="welcome-composition" aria-hidden="true">
              <div className="welcome-orbit welcome-orbit-a" />
              <div className="welcome-orbit welcome-orbit-b" />
              <div className="welcome-emblem"><img src="/iconsax/iconsax-ai-homepage-13fbca2a4aa2-.svg" alt="" /></div>
              <span className="welcome-star welcome-star-one">✳</span>
              <span className="welcome-star welcome-star-two">✦</span>
            </div>
            <span className="eyebrow">A LITTLE SPACE FOR A LOT THAT MATTERS</span>
            <h2>Good things<br />are <em>said here.</em></h2>
            <p>Choose a conversation from your inbox, or make room for a new one. The next good exchange can start with a simple hello.</p>
            <button className="primary-button pill-action welcome-cta" onClick={() => setSearchOpen(true)} type="button">
              <span className="pill-action-content"><span>Start a conversation</span><ArrowUpRight size={17} /></span>
            </button>
            <div className="welcome-foot"><span className="welcome-foot-rule" /> PRIVATE BY NATURE <span className="welcome-foot-dot">·</span> PERSONAL BY DESIGN <span className="welcome-foot-rule" /></div>
          </div>
        )}
        {error && (
          <div className="toast-error" role="alert">
            <span>{error}</span>
            <button onClick={() => setError('')} aria-label="Dismiss error" type="button">×</button>
          </div>
        )}
      </section>

      {searchOpen && <UserSearch onClose={() => setSearchOpen(false)} onStart={openProfile} />}
      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
    </main>
  )
}
