import { useCallback, useEffect, useState } from 'react'
import { Plus, Search, Settings2, Wifi, WifiOff } from 'lucide-react'
import { Avatar } from '../../components/Avatar'
import { useAuth } from '../auth/AuthProvider'
import { listChats, markConversationRead, startPrivateConversation } from '../../services/chat.service'
import { ChatWindow } from './ChatWindow'
import { UserSearch } from '../discovery/UserSearch'
import { SettingsPanel } from '../profile/SettingsPanel'
import { formatListTime } from '../../utils/format'
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase'
import type { ChatPreview, Profile } from '../../types'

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

  const refresh = useCallback(async () => {
    if (!user) return
    try {
      const rows = await listChats(user.id)
      setChats(rows)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load conversations.')
    } finally {
      setLoading(false)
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
    if (!user) return
    if (!isSupabaseConfigured) return
    const supabase = getSupabaseClient()
    const channel = supabase.channel(`inbox:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => void refresh())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations' }, () => void refresh())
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
          <div className="brand-lockup">
            <div className="brand-mark"><img src="/iconsax/iconsax-ai-commentary-4a1ec5ec3987-.svg" alt="" /></div>
            <span>glassy<span className="brand-light">chat</span></span>
          </div>
          <button className="icon-button new-chat-button" onClick={() => setSearchOpen(true)} aria-label="Start a new conversation" type="button">
            <Plus size={19} />
          </button>
        </div>

        <div className="sidebar-welcome">
          <span className="eyebrow">YOUR MESSAGES</span>
          <h1>Stay close<span>.</span></h1>
          <p>A quieter place for good conversations.</p>
        </div>

        <button className="inbox-search" onClick={() => setSearchOpen(true)} type="button">
          <Search size={16} />
          <span>Find people</span>
          <kbd>⌘ K</kbd>
        </button>

        <div className="section-heading">
          <span>CONVERSATIONS</span>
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
                <Avatar name={peerName} url={chat.peer.avatar_url} />
                <span className="conversation-copy">
                  <span className="conversation-line">
                    <strong>{peerName}</strong>
                    <time>{chat.lastMessage ? formatListTime(chat.lastMessage.created_at) : ''}</time>
                  </span>
                  <span className="conversation-line">
                    <span className="last-message">{chat.lastMessage?.content ?? 'Start a conversation'}</span>
                    {chat.unread > 0 && <i className="unread-count" aria-label={`${chat.unread} unread messages`}>{chat.unread > 9 ? '9+' : chat.unread}</i>}
                  </span>
                </span>
                <span className="conversation-accent" aria-hidden="true" />
              </button>
            )
          }) : (
            <div className="empty-inbox">
              <img src="/images/conversation-study.svg" alt="" loading="lazy" />
              <strong>A little quiet here.</strong>
              <span>Start a conversation with someone you know.</span>
              <button onClick={() => setSearchOpen(true)} type="button">Find someone <span aria-hidden="true">↗</span></button>
            </div>
          )}
        </div>

        <div className="sidebar-bottom">
          <div className="connection-state" role="status">
            {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
            <span>{connected ? 'Live connection' : 'Connecting'}</span>
            <i className={connected ? 'connection-dot online' : 'connection-dot'} />
          </div>
          <button className="account-button" onClick={() => setSettingsOpen(true)} type="button" aria-label={`Open settings for ${ownName}`}>
            <Avatar name={ownName} url={profile?.avatar_url} />
            <span><strong>{ownName}</strong><small>@{profile?.username}</small></span>
            <Settings2 size={17} />
          </button>
        </div>
      </aside>

      <section className={`main-panel ${activeId ? 'main-panel-active' : ''}`}>
        {active ? (
          <ChatWindow key={active.conversation.id} conversationId={active.conversation.id} peer={active.peer} onBack={() => setActiveId(null)} />
        ) : (
          <div className="welcome-panel">
            <div className="welcome-art-wrap">
              <img src="/images/conversation-study.svg" alt="An illustration representing a thoughtful conversation" />
              <span className="artwork-orbit artwork-orbit-one" />
              <span className="artwork-orbit artwork-orbit-two" />
            </div>
            <span className="eyebrow">A SPACE THAT'S YOURS</span>
            <h2>Every connection<br />starts <em>somewhere.</em></h2>
            <p>Pick up where you left off, or find someone new to talk to. Your conversations are waiting.</p>
            <button className="primary-button welcome-cta" onClick={() => setSearchOpen(true)} type="button">
              <Plus size={17} /> Start a conversation
            </button>
            <div className="welcome-foot"><span className="gold-spark" aria-hidden="true">✳</span> Thoughtful conversations. No noise.</div>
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
