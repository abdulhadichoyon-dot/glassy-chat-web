import type { RealtimeChannel } from '@supabase/supabase-js'
import { getSupabaseClient } from '../../lib/supabase'
import type { SignalMessage, VoiceCall } from './call.types'

export async function startVoiceCall(receiverId: string) {
  const { data, error } = await getSupabaseClient().rpc('start_voice_call', { p_receiver_id: receiverId })
  if (error) throw error
  return data as VoiceCall
}

export async function transitionVoiceCall(callId: string, status: VoiceCall['status'], reason?: string) {
  const { data, error } = await getSupabaseClient().rpc('transition_voice_call', { p_call_id: callId, p_status: status, p_reason: reason ?? null })
  if (error) throw error
  return data as VoiceCall
}

export function createSignalChannel(callId: string, onSignal: (message: SignalMessage) => void, onStatus: (status: string) => void): RealtimeChannel {
  const channel = getSupabaseClient().channel(`call:${callId}`, { config: { private: true } })
    .on('broadcast', { event: 'signal' }, ({ payload }) => onSignal(payload as SignalMessage))
  channel.subscribe(onStatus)
  return channel
}

export async function sendSignal(channel: RealtimeChannel, message: SignalMessage) {
  await channel.send({ type: 'broadcast', event: 'signal', payload: message })
}
