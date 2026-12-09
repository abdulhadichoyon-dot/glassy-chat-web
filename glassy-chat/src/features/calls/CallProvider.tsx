import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { getSupabaseClient, isSupabaseConfigured, supabaseConfigurationError } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import type { Profile } from '../../types'
import type { CallStatus, SignalMessage, VoiceCall } from './call.types'
import { createSignalChannel, sendSignal, startVoiceCall, transitionVoiceCall } from './call.service'
import { VoiceRtcEngine } from './webrtc'

type CallContextValue = {
  activeCall: VoiceCall | null
  peer: Profile | null
  status: CallStatus | null
  muted: boolean
  isStarting: boolean
  callError: string | null
  startCall: (peer: Profile) => Promise<void>
  acceptCall: () => Promise<void>
  declineCall: () => Promise<void>
  endCall: () => Promise<void>
  toggleMute: () => void
}

const CallContext = createContext<CallContextValue | null>(null)

export function useCall() {
  const value = useContext(CallContext)
  if (!value) throw new Error('useCall must be used inside CallProvider')
  return value
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }
  return fallback
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [activeCall, setActiveCall] = useState<VoiceCall | null>(null)
  const [peer, setPeer] = useState<Profile | null>(null)
  const [status, setStatus] = useState<CallStatus | null>(null)
  const [muted, setMuted] = useState(false)
  const [isStarting, setIsStarting] = useState(false)
  const [callError, setCallError] = useState<string | null>(null)
  const engineRef = useRef<VoiceRtcEngine | null>(null)
  const channelRef = useRef<RealtimeChannel | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const startingRef = useRef(false)
  const lastIncomingCallIdRef = useRef<string | null>(null)

  const cleanup = useCallback(async (nextStatus?: CallStatus, callOverride?: VoiceCall) => {
    const call = callOverride ?? activeCall
    if (call && nextStatus) {
      try {
        await transitionVoiceCall(call.id, nextStatus)
      } catch (error) {
        console.error('Call transition failed', error)
      }
    }
    engineRef.current?.stop()
    engineRef.current = null
    if (channelRef.current) {
      const channel = channelRef.current
      channelRef.current = null
      void getSupabaseClient().removeChannel(channel)
    }
    if (audioRef.current) {
      audioRef.current.srcObject = null
      audioRef.current.remove()
      audioRef.current = null
    }
    setActiveCall(null)
    setPeer(null)
    setStatus(null)
    setMuted(false)
  }, [activeCall])

  const wireCall = useCallback(async (call: VoiceCall, callPeer: Profile, initiator: boolean, prepareOnly = false) => {
    setActiveCall(call)
    setPeer(callPeer)
    setStatus(initiator ? 'ringing' : prepareOnly ? 'accepted' : 'connecting')
    if (prepareOnly) return true

    let channelSubscribed = false
    try {
      const channel = await createSignalChannel(
        call.id,
        (message: SignalMessage) => {
          if (message.type === 'hangup') {
            void cleanup('ended', call)
            return
          }
          const engine = engineRef.current
          if (engine) {
            void engine.handleSignal(message).catch((error: unknown) => {
              console.error('Call signal handling failed', error)
              setCallError(errorMessage(error, 'The call connection failed. Please try again.'))
              void cleanup('failed', call)
            })
          }
        },
        (next) => {
          if (next === 'SUBSCRIBED') {
            channelSubscribed = true
          } else if ((next === 'CHANNEL_ERROR' || next === 'TIMED_OUT') && channelSubscribed) {
            setCallError('The call connection was interrupted. Please try again.')
            void cleanup('failed', call)
          }
        },
      )
      channelRef.current = channel

      const engine = new VoiceRtcEngine({
        onSignal: (message) => {
          void sendSignal(channel, message).catch((error: unknown) => {
            console.error('Call signal send failed', error)
            setCallError(errorMessage(error, 'The call connection failed. Please try again.'))
            void cleanup('failed', call)
          })
        },
        onRemoteStream: (stream) => {
          let audio = audioRef.current
          if (!audio) {
            audio = document.createElement('audio')
            audio.autoplay = true
            audio.setAttribute('aria-hidden', 'true')
            document.body.appendChild(audio)
            audioRef.current = audio
          }
          audio.srcObject = stream
          void audio.play().catch(() => undefined)
        },
        onConnectionState: (next) => {
          if (next === 'connected') {
            setStatus('connected')
            void transitionVoiceCall(call.id, 'connected').catch((error: unknown) => {
              console.error('Call status update failed', error)
              setCallError(errorMessage(error, 'The call status could not be updated.'))
            })
          } else if (next === 'disconnected' || next === 'failed') {
            setStatus('reconnecting')
          }
        },
      })
      engineRef.current = engine
      await engine.start(initiator)
      if (!initiator) await transitionVoiceCall(call.id, 'connecting')
      return true
    } catch (error) {
      console.error('Microphone/WebRTC start failed', error)
      setCallError(errorMessage(error, 'Could not start the call. Please check microphone access and try again.'))
      await cleanup('failed', call)
      return false
    }
  }, [cleanup])

  const startCall = useCallback(async (callPeer: Profile) => {
    if (startingRef.current || activeCall) return
    setCallError(null)
    if (!user) {
      setCallError('Sign in before starting a call.')
      return
    }
    if (!isSupabaseConfigured) {
      setCallError(supabaseConfigurationError ?? 'Voice calling is not configured.')
      return
    }

    startingRef.current = true
    setIsStarting(true)
    let call: VoiceCall | null = null
    try {
      call = await startVoiceCall(callPeer.id)
      // Join the participant-scoped call topic before the callee discovers the
      // ringing row, so their readiness signal cannot arrive before we listen.
      const ready = await wireCall(call, callPeer, true)
      if (!ready) return
    } catch (error) {
      console.error('Call initiation failed', error)
      setCallError(errorMessage(error, 'Could not start this call. Please try again.'))
      if (call) await cleanup('failed', call)
    } finally {
      startingRef.current = false
      setIsStarting(false)
    }
  }, [user, activeCall, wireCall, cleanup])

  const acceptCall = useCallback(async () => {
    if (!activeCall || !peer || !user) return
    setCallError(null)
    try {
      await transitionVoiceCall(activeCall.id, 'accepted')
      await wireCall(activeCall, peer, false)
    } catch (error) {
      console.error('Accepting call failed', error)
      setCallError(errorMessage(error, 'Could not accept this call. Please try again.'))
      await cleanup('failed', activeCall)
    }
  }, [activeCall, peer, user, wireCall, cleanup])

  const declineCall = useCallback(async () => {
    await cleanup('declined')
  }, [cleanup])

  const endCall = useCallback(async () => {
    if (channelRef.current) {
      try {
        await sendSignal(channelRef.current, { type: 'hangup' })
      } catch (error) {
        console.error('Call hangup signal failed', error)
      }
    }
    await cleanup('ended')
  }, [cleanup])

  const toggleMute = useCallback(() => {
    const next = !muted
    engineRef.current?.toggleMute(next)
    setMuted(next)
  }, [muted])

  useEffect(() => {
    if (!user || activeCall || !isSupabaseConfigured) return
    const supabase = getSupabaseClient()
    let alive = true
    let checking = false

    const checkForIncomingCall = async () => {
      if (checking) return
      checking = true
      try {
        const { data: call, error: callQueryError } = await supabase
          .from('voice_calls')
          .select('*')
          .eq('receiver_id', user.id)
          .eq('status', 'ringing')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (callQueryError) throw callQueryError
        if (!alive || !call || lastIncomingCallIdRef.current === call.id) return

        const { data: caller, error: callerQueryError } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', call.caller_id)
          .maybeSingle()
        if (callerQueryError) throw callerQueryError
        if (!alive || !caller) return

        lastIncomingCallIdRef.current = call.id
        await wireCall(call as VoiceCall, caller as Profile, false, true)
      } catch (error) {
        console.error('Incoming call lookup failed', error)
        if (alive) setCallError(errorMessage(error, 'Could not load the incoming call.'))
      } finally {
        checking = false
      }
    }

    void checkForIncomingCall()
    const pollTimer = window.setInterval(() => {
      void checkForIncomingCall()
    }, 2500)
    return () => {
      alive = false
      window.clearInterval(pollTimer)
    }
  }, [user?.id, activeCall, wireCall])

  useEffect(() => {
    if (!user && activeCall) void cleanup('ended', activeCall)
  }, [user, activeCall, cleanup])

  useEffect(() => () => {
    engineRef.current?.stop()
    if (channelRef.current) void getSupabaseClient().removeChannel(channelRef.current)
  }, [])

  return (
    <CallContext.Provider value={{
      activeCall,
      peer,
      status,
      muted,
      isStarting,
      callError,
      startCall,
      acceptCall,
      declineCall,
      endCall,
      toggleMute,
    }}>
      {children}
    </CallContext.Provider>
  )
}
