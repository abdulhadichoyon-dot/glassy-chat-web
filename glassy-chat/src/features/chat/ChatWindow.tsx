import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { ArrowLeft, Check, Download, FileImage, FileText, LoaderCircle, Paperclip, X } from 'lucide-react'
import { getSupabaseClient, isSupabaseConfigured, supabaseConfigurationError } from '../../lib/supabase'
import { createMessageAttachmentDownloadUrl, getMessages, markConversationRead, sendMessage, validateMessageAttachment } from '../../services/chat.service'
import { useAuth } from '../auth/AuthProvider'
import { Avatar } from '../../components/Avatar'
import { formatFileSize, formatTime } from '../../utils/format'
import type { Message, Profile } from '../../types'
import { CallButton } from '../calls/CallOverlay'

type AttachmentCardProps = { path: string | null; fileName: string; mimeType: string; size: number; expired: boolean }

function AttachmentCard({ path, fileName, mimeType, size, expired }: AttachmentCardProps) {
  const [downloading, setDownloading] = useState(false)
  const [downloadUrl, setDownloadUrl] = useState('')
  const [linkExpired, setLinkExpired] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const FileSymbol = mimeType.startsWith('image/') ? FileImage : FileText

  useEffect(() => {
    if (!downloadUrl) return
    const timeout = window.setTimeout(() => {
      setDownloadUrl('')
      setLinkExpired(true)
    }, 4 * 60 * 1000)
    return () => window.clearTimeout(timeout)
  }, [downloadUrl])

  async function download() {
    if (downloading || expired || !path) return
    setDownloading(true)
    setDownloadError('')
    setDownloadUrl('')
    setLinkExpired(false)
    try {
      const url = await createMessageAttachmentDownloadUrl(path, fileName)
      setDownloadUrl(url)
    } catch (cause) {
      setDownloadError(cause instanceof Error ? cause.message : 'Could not download this file.')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="attachment-card">
      <span className="attachment-card-icon" aria-hidden="true"><FileSymbol size={19} /></span>
      <span className="attachment-card-copy">
        <strong title={fileName}>{fileName}</strong>
        <span>{formatFileSize(size)}</span>
        {expired && <span className="attachment-expired-label">File expired after 30 days</span>}
        {downloadUrl && <span className="attachment-download-ready" role="status">Ready — tap the download icon to save.</span>}
        {linkExpired && !downloadUrl && <span className="attachment-download-expired" role="status">Link expired. Prepare a new one.</span>}
        {downloadError && <span className="attachment-download-error" role="alert">{downloadError}</span>}
      </span>
      {!expired && path && (
        downloadUrl ? (
          <a className="attachment-download" href={downloadUrl} target="_blank" rel="noopener noreferrer" aria-label={`Download ${fileName}`} title="Tap to download">
            <Download size={16} />
          </a>
        ) : (
          <button className="attachment-download" type="button" onClick={() => void download()} disabled={downloading} aria-label={`Prepare download of ${fileName}`} title="Prepare download">
            {downloading ? <LoaderCircle size={16} className="attachment-spinner" /> : <Download size={16} />}
          </button>
        )
      )}
    </div>
  )
}

function sameDay(first: string, second: string) {
  return new Date(first).toDateString() === new Date(second).toDateString()
}

export function ChatWindow({ conversationId, peer, onBack }: { conversationId: string; peer: Profile; onBack: () => void }) {
  const { user } = useAuth()
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setMessages([])
    setError('')

    if (!isSupabaseConfigured) {
      setLoading(false)
      setError(supabaseConfigurationError ?? 'Supabase configuration is invalid.')
      return
    }
    const supabase = getSupabaseClient()

    getMessages(conversationId)
      .then((rows) => {
        if (!alive) return
        // Keep Realtime inserts received while the initial history request was in flight.
        setMessages((current) => {
          const merged = new Map<string, Message>(rows.map((message): [string, Message] => [message.id, message]))
          current.forEach((message) => merged.set(message.id, message))
          return [...merged.values()].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        })
      })
      .catch((cause: unknown) => {
        if (alive) setError(cause instanceof Error ? cause.message : 'Could not load messages.')
      })
      .finally(() => { if (alive) setLoading(false) })

    if (user) {
      markConversationRead(conversationId, user.id).catch((cause: unknown) => console.error('Read cursor update failed:', cause))
    }

    const channel = supabase.channel(`chat:${conversationId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      }, (payload) => {
        const incoming = payload.new as Message
        setMessages((current) => {
          if (current.some((message) => message.id === incoming.id)) return current
          // Live events can arrive out of order; keep the thread sorted by time.
          return [...current, incoming].sort((a, b) =>
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || a.id.localeCompare(b.id))
        })
        if (user && incoming.sender_id !== user.id) {
          markConversationRead(conversationId, user.id).catch((cause: unknown) => console.error('Read cursor update failed:', cause))
        }
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Live connection interrupted. Messages may take a moment to sync.')
        }
      })

    return () => {
      alive = false
      void supabase.removeChannel(channel)
    }
  }, [conversationId, user?.id])

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    bottomRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'end' })
  }, [messages.length])

  function resizeComposer(value: string) {
    setDraft(value)
    const field = composerRef.current
    if (field) {
      field.style.height = 'auto'
      field.style.height = `${Math.min(field.scrollHeight, 132)}px`
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  function chooseAttachment(file: File | null) {
    if (!file) return
    try {
      validateMessageAttachment(file)
      setAttachmentFile(file)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This file cannot be shared.')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const content = draft.trim()
    const file = attachmentFile
    if ((!content && !file) || !user || sending) return

    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    if (!file) {
      const optimistic: Message = {
        id,
        conversation_id: conversationId,
        sender_id: user.id,
        content,
        attachment_path: null,
        attachment_name: null,
        attachment_mime_type: null,
        attachment_size: null,
        attachment_expired_at: null,
        created_at: now,
        updated_at: now,
      }
      setMessages((current) => [...current, optimistic])
      setDraft('')
      if (composerRef.current) composerRef.current.style.height = 'auto'
    }
    setSending(true)
    setError('')

    try {
      const saved = await sendMessage(conversationId, content, id, file ?? undefined)
      setMessages((current) => {
        const merged = new Map(current.map((message): [string, Message] => [message.id, message]))
        merged.set(saved.id, saved)
        return [...merged.values()].sort((a, b) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || a.id.localeCompare(b.id))
      })
      setDraft('')
      setAttachmentFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      if (composerRef.current) composerRef.current.style.height = 'auto'
    } catch (cause) {
      if (!file) setMessages((current) => current.filter((message) => message.id !== id))
      setDraft(content)
      setError(cause instanceof Error ? `Message not sent: ${cause.message}` : 'Message not sent. Please try again.')
    } finally {
      setSending(false)
      composerRef.current?.focus()
    }
  }

  const peerName = peer.display_name || peer.username
  const SelectedFileIcon = attachmentFile?.type.startsWith('image/') ? FileImage : FileText

  return (
    <section className="chat-window" aria-label={`Conversation with ${peerName}`}>
      <header className="chat-header">
        <button className="icon-button mobile-back" onClick={onBack} aria-label="Back to conversations" type="button">
          <ArrowLeft size={19} />
        </button>
        <Avatar name={peerName} url={peer.avatar_url} size="lg" />
        <div className="chat-peer">
          <strong>{peerName}</strong>
          <span>@{peer.username}</span>
        </div>
        <CallButton peer={peer} />
        <div className="chat-header-note"><span className="header-seal" aria-hidden="true">✳</span><span>PRIVATE<br />CONVERSATION</span></div>
      </header>

      <div className="message-area" aria-label="Messages">
        <div className="day-divider"><span>YOUR PRIVATE SPACE</span></div>
        {loading ? (
          <div className="message-loading" aria-label="Loading messages">
            <span className="loading-message received" />
            <span className="loading-message sent" />
            <span className="loading-message received short" />
          </div>
        ) : messages.length === 0 ? (
          <div className="empty-chat">
            <img src="/images/conversation-study.svg" alt="" />
            <h3>A fresh conversation.</h3>
            <p>Say hello to {peerName}. This space is just between you two.</p>
          </div>
        ) : (
          <div className="message-list" role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions text">
            {messages.map((message, index) => {
              const mine = message.sender_id === user?.id
              const previous = messages[index - 1]
              const next = messages[index + 1]
              const timeGap = previous ? new Date(message.created_at).getTime() - new Date(previous.created_at).getTime() : Infinity
              const nextGap = next ? new Date(next.created_at).getTime() - new Date(message.created_at).getTime() : Infinity
              const grouped = Boolean(previous && previous.sender_id === message.sender_id && sameDay(previous.created_at, message.created_at) && timeGap <= 5 * 60 * 1000)
              const lastInGroup = !next || next.sender_id !== message.sender_id || !sameDay(message.created_at, next.created_at) || nextGap > 5 * 60 * 1000
              const showTime = !grouped
              return (
                <div key={message.id} className={`message-row ${mine ? 'mine' : 'theirs'} ${grouped ? 'grouped' : ''}`}>
                  {showTime && <span className="message-time">{formatTime(message.created_at)}</span>}
                  <div className={`message-bubble ${mine ? 'mine' : 'theirs'}`}>
                    {(message.attachment_path || message.attachment_expired_at) && message.attachment_name && (
                      <AttachmentCard
                        path={message.attachment_path}
                        fileName={message.attachment_name}
                        mimeType={message.attachment_mime_type ?? 'application/octet-stream'}
                        size={message.attachment_size ?? 0}
                        expired={Boolean(message.attachment_expired_at)}
                      />
                    )}
                    {message.content && (message.attachment_path ? <p className="message-caption">{message.content}</p> : message.content)}
                  </div>
                  {mine && lastInGroup && <span className="message-status" title="Sent"><Check size={12} /><span>SENT</span></span>}
                </div>
              )
            })}
            <div ref={bottomRef} />
          </div>
        )}
        {error && <div className="inline-error" role="alert">{error}</div>}
      </div>

      {attachmentFile && (
        <div className="composer-file-preview" aria-label="File attached to your message">
          <span className="composer-file-icon" aria-hidden="true"><SelectedFileIcon size={18} /></span>
          <span className="composer-file-copy"><strong title={attachmentFile.name}>{attachmentFile.name}</strong><span>{formatFileSize(attachmentFile.size)}</span></span>
          <button className="composer-file-remove" type="button" onClick={() => { setAttachmentFile(null); setError('') }} disabled={sending} aria-label={`Remove ${attachmentFile.name}`}>
            <X size={16} />
          </button>
        </div>
      )}
      <form className="composer" onSubmit={submit}>
        <input
          ref={fileInputRef}
          className="composer-file-input"
          type="file"
          aria-label="Choose a file to share"
          onChange={(event) => {
            chooseAttachment(event.currentTarget.files?.[0] ?? null)
            event.currentTarget.value = ''
          }}
        />
        <button className="attach-button" type="button" onClick={() => fileInputRef.current?.click()} disabled={sending} aria-label="Attach a file">
          <Paperclip size={18} />
        </button>
        <textarea
          ref={composerRef}
          value={draft}
          onChange={(event) => resizeComposer(event.target.value)}
          onKeyDown={handleComposerKeyDown}
          placeholder={attachmentFile ? 'Add a caption…' : 'Write a message…'}
          maxLength={4000}
          rows={1}
          aria-label="Message or file caption"
        />
        <span className="composer-count" aria-live="polite">{draft.length > 3500 ? `${draft.length}/4000` : ''}</span>
        <button className="send-button" type="submit" disabled={(!draft.trim() && !attachmentFile) || sending} aria-label={sending && attachmentFile ? 'Uploading file' : 'Send message'}>
          {sending && attachmentFile ? <LoaderCircle size={20} className="attachment-spinner" /> : <img src="/iconsax/iconsax-ai-send-message-a1ddfc1352c0-.svg" alt="" />}
        </button>
      </form>
      <div className="composer-footnote" role="status">
        {sending && attachmentFile ? 'Uploading file…' : <>Enter to send <span>·</span> Shift + Enter for a new line <span>·</span> Files up to 10 MiB</>}
      </div>
    </section>
  )
}
