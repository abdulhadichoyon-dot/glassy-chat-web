import { useCallback, useEffect, useMemo, useState } from 'react'
import { MessageCircle, Plus, Search, Settings2, Sparkles, Wifi, WifiOff } from 'lucide-react'
import { Avatar } from '../../components/Avatar'
import { useAuth } from '../auth/AuthProvider'
import { listChats, markConversationRead, startPrivateConversation } from '../../services/chat.service'
import { ChatWindow } from './ChatWindow'
import { UserSearch } from '../discovery/UserSearch'
import { SettingsPanel } from '../profile/SettingsPanel'
import { formatListTime } from '../../utils/format'
import { supabase } from '../../lib/supabase'
import type { ChatPreview, Profile } from '../../types'

export function ChatDashboard(){
  const {user,profile}=useAuth()
  const [chats,setChats]=useState<ChatPreview[]>([])
  const [activeId,setActiveId]=useState<string|null>(null)
  const [searchOpen,setSearchOpen]=useState(false)
  const [settingsOpen,setSettingsOpen]=useState(false)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [query,setQuery]=useState('')
  const [online,setOnline]=useState(false)
  const [starting,setStarting]=useState(false)
  const refresh=useCallback(async()=>{if(!user)return;try{const rows=await listChats(user.id);setChats(rows);setError('')}catch(e){setError(e instanceof Error?e.message:'Could not load conversations.')}finally{setLoading(false)}},[user?.id])
  useEffect(()=>{void refresh()},[refresh])
  useEffect(()=>{const channel=supabase.channel('glassy-presence').subscribe(status=>setOnline(status==='SUBSCRIBED'));return()=>{void supabase.removeChannel(channel)}},[])
  useEffect(()=>{if(!user)return;const channel=supabase.channel(`inbox:${user.id}`).on('postgres_changes',{event:'*',schema:'public',table:'messages'},()=>void refresh()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'conversations'},()=>void refresh()).subscribe();return()=>{void supabase.removeChannel(channel)}},[user?.id,refresh])
  const filtered=useMemo(()=>chats.filter(c=>`${c.peer.display_name} ${c.peer.username} ${c.lastMessage?.content??''}`.toLowerCase().includes(query.toLowerCase())),[chats,query])
  const active=chats.find(c=>c.conversation.id===activeId)
  async function openProfile(peer:Profile){if(starting)return;setStarting(true);setError('');try{const id=await startPrivateConversation(peer.id);await refresh();setActiveId(id);setSearchOpen(false)}catch(e){setError(e instanceof Error?e.message:'Could not start conversation.')}finally{setStarting(false)}}
  function selectChat(chat:ChatPreview){setActiveId(chat.conversation.id);if(user)markConversationRead(chat.conversation.id,user.id).catch(e=>console.error('Read receipt failed',e))}
  return <main className="app-shell"><aside className={`sidebar ${activeId?'sidebar-hidden-mobile':''}`}><div className="sidebar-top"><div className="brand-lockup"><div className="brand-mark"><MessageCircle size={19}/></div><span>glassy<span className="brand-light">chat</span></span></div><button className="icon-button new-chat-button" onClick={()=>setSearchOpen(true)} aria-label="New conversation"><Plus size={19}/></button></div><div className="sidebar-welcome"><span className="eyebrow">YOUR MESSAGES</span><h1>Stay close.</h1><p>Good conversations live here.</p></div><button className="inbox-search" onClick={()=>setSearchOpen(true)}><Search size={16}/><span>Find people or messages</span><kbd>⌘ K</kbd></button><div className="section-heading"><span>RECENT</span><span className="chat-total">{chats.length.toString().padStart(2,'0')}</span></div><div className="conversation-list">{loading?<div className="list-loading">Gathering your conversations…</div>:filtered.length?filtered.map(chat=><button key={chat.conversation.id} className={`conversation-item ${activeId===chat.conversation.id?'selected':''}`} onClick={()=>selectChat(chat)}><Avatar name={chat.peer.display_name||chat.peer.username} url={chat.peer.avatar_url}/><span className="conversation-copy"><span className="conversation-line"><strong>{chat.peer.display_name||chat.peer.username}</strong><time>{chat.lastMessage?formatListTime(chat.lastMessage.created_at):''}</time></span><span className="conversation-line"><span className="last-message">{chat.lastMessage?.content??'Start a conversation'}</span>{chat.unread>0&&<i className="unread-count">{chat.unread>9?'9+':chat.unread}</i>}</span></span></button>):<div className="empty-inbox"><div className="empty-inbox-icon"><MessageCircle size={21}/></div><strong>{query?'No matches':'A little quiet here.'}</strong><span>{query?'Try a different search.':'Start a conversation with someone you know.'}</span><button onClick={()=>setSearchOpen(true)}>Find someone <span>↗</span></button></div>}</div><div className="sidebar-bottom"><div className="connection-state">{online?<Wifi size={14}/>:<WifiOff size={14}/>}<span>{online?'Connected':'Connecting'}</span><i className={online?'connection-dot online':'connection-dot'}/></div><button className="account-button" onClick={()=>setSettingsOpen(true)}><Avatar name={profile?.display_name||profile?.username||'You'} url={profile?.avatar_url}/><span><strong>{profile?.display_name||profile?.username}</strong><small>@{profile?.username}</small></span><Settings2 size={17}/></button></div></aside><section className={`main-panel ${activeId?'main-panel-active':''}`}>{active?<ChatWindow key={active.conversation.id} conversationId={active.conversation.id} peer={active.peer} onBack={()=>setActiveId(null)}/>:<div className="welcome-panel"><div className="welcome-decoration"><div className="welcome-ring ring-a"/><div className="welcome-ring ring-b"/><div className="welcome-symbol"><MessageCircle size={37}/><span/></div></div><span className="eyebrow">A SPACE THAT'S YOURS</span><h2>Every connection<br/>starts <em>somewhere.</em></h2><p>Pick up where you left off, or find someone new to talk to. Your conversations are waiting.</p><button className="primary-button welcome-cta" onClick={()=>setSearchOpen(true)}><Plus size={17}/> Start a conversation</button><div className="welcome-foot"><Sparkles size={14}/> Thoughtful conversations. No noise.</div></div>}{error&&<div className="toast-error">{error}<button onClick={()=>setError('')}>×</button></div>}</section>{searchOpen&&<UserSearch onClose={()=>setSearchOpen(false)} onStart={openProfile}/ >}{settingsOpen&&<SettingsPanel onClose={()=>setSettingsOpen(false)}/ >}</main>
}
