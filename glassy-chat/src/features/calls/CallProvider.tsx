import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import type { Profile } from '../../types'
import type { CallStatus, SignalMessage, VoiceCall } from './call.types'
import { createSignalChannel, sendSignal, startVoiceCall, transitionVoiceCall } from './call.service'
import { VoiceRtcEngine } from './webrtc'

type CallContextValue = { activeCall: VoiceCall | null; peer: Profile | null; status: CallStatus | null; muted: boolean; startCall: (peer: Profile) => Promise<void>; acceptCall: () => Promise<void>; declineCall: () => Promise<void>; endCall: () => Promise<void>; toggleMute: () => void }
const CallContext = createContext<CallContextValue | null>(null)
export function useCall() { const value = useContext(CallContext); if (!value) throw new Error('useCall must be used inside CallProvider'); return value }

export function CallProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [activeCall, setActiveCall] = useState<VoiceCall | null>(null)
  const [peer, setPeer] = useState<Profile | null>(null)
  const [status, setStatus] = useState<CallStatus | null>(null)
  const [muted, setMuted] = useState(false)
  const engineRef = useRef<VoiceRtcEngine | null>(null)
  const channelRef = useRef<ReturnType<typeof createSignalChannel> | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const cleanup = useCallback(async (nextStatus?: CallStatus) => {
    const call = activeCall
    if (call && nextStatus) { try { await transitionVoiceCall(call.id, nextStatus) } catch (error) { console.error('Call transition failed', error) } }
    engineRef.current?.stop(); engineRef.current = null
    if (channelRef.current) { void getSupabaseClient().removeChannel(channelRef.current); channelRef.current = null }
    if (audioRef.current) { audioRef.current.srcObject = null; audioRef.current.remove(); audioRef.current = null }
    setActiveCall(null); setPeer(null); setStatus(null); setMuted(false)
  }, [activeCall])

  const wireCall = useCallback(async (call: VoiceCall, callPeer: Profile, initiator: boolean, prepareOnly = false) => {
    setActiveCall(call); setPeer(callPeer); setStatus(initiator ? 'ringing' : prepareOnly ? 'accepted' : 'connecting')
    if (prepareOnly) return
    const channel = createSignalChannel(call.id, (message: SignalMessage) => { if (message.type === 'hangup') void cleanup('ended'); else void engineRef.current?.handleSignal(message) }, (next) => { if (next === 'CHANNEL_ERROR' || next === 'TIMED_OUT') void cleanup('failed') })
    channelRef.current = channel
    const engine = new VoiceRtcEngine({
      onSignal: (message) => { void sendSignal(channel, message) },
      onRemoteStream: (stream) => { let audio = audioRef.current; if (!audio) { audio = document.createElement('audio'); audio.autoplay = true; audio.setAttribute('aria-hidden', 'true'); document.body.appendChild(audio); audioRef.current = audio } audio.srcObject = stream; void audio.play().catch(() => undefined) },
      onConnectionState: (state) => { if (state === 'connected') { setStatus('connected'); void transitionVoiceCall(call.id, 'connected') } else if (state === 'disconnected' || state === 'failed') setStatus('reconnecting') },
    })
    engineRef.current = engine
    try { await engine.start(initiator); if (!initiator) await transitionVoiceCall(call.id, 'connecting') } catch (error) { console.error('Microphone/WebRTC start failed', error); await cleanup('failed') }
  }, [cleanup])

  const startCall = useCallback(async (callPeer: Profile) => {
    if (!user || activeCall || !isSupabaseConfigured) return
    const call = await startVoiceCall(callPeer.id)
    const notify = getSupabaseClient().channel(`calls:${callPeer.id}`, { config: { private: true } })
    notify.subscribe((channelStatus) => { if (channelStatus === 'SUBSCRIBED') { void notify.send({ type: 'broadcast', event: 'incoming-call', payload: { call_id: call.id, caller_id: user.id, receiver_id: callPeer.id } }).finally(() => { void getSupabaseClient().removeChannel(notify) }) } })
    await wireCall(call, callPeer, true)
  }, [user, activeCall, wireCall])

  const acceptCall = useCallback(async () => { if (!activeCall || !peer || !user) return; await transitionVoiceCall(activeCall.id, 'accepted'); setStatus('connecting'); await wireCall(activeCall, peer, false) }, [activeCall, peer, user, wireCall])
  const declineCall = useCallback(async () => { await cleanup('declined') }, [cleanup])
  const endCall = useCallback(async () => { if (channelRef.current) void sendSignal(channelRef.current, { type: 'hangup' }); await cleanup('ended') }, [cleanup])
  const toggleMute = useCallback(() => { const next = !muted; engineRef.current?.toggleMute(next); setMuted(next) }, [muted])

  useEffect(() => {
    if (!user || !isSupabaseConfigured) return
    const supabase = getSupabaseClient()
    const channel = supabase.channel(`calls:${user.id}`, { config: { private: true } }).on('broadcast', { event: 'incoming-call' }, async ({ payload }) => {
      if (activeCall || payload.receiver_id !== user.id) return
      const { data } = await supabase.from('voice_calls').select('*').eq('id', payload.call_id).maybeSingle()
      const { data: caller } = await supabase.from('profiles').select('*').eq('id', payload.caller_id).maybeSingle()
      if (data && caller) await wireCall(data as VoiceCall, caller as Profile, false, true)
    }).subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [user?.id, activeCall, wireCall])

  useEffect(() => () => { engineRef.current?.stop(); if (channelRef.current) void getSupabaseClient().removeChannel(channelRef.current) }, [])
  return <CallContext.Provider value={{ activeCall, peer, status, muted, startCall, acceptCall, declineCall, endCall, toggleMute }}>{children}</CallContext.Provider>
}
