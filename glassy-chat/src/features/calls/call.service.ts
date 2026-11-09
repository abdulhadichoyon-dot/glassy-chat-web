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

function waitForSubscription(channel: RealtimeChannel, onStatus?: (status: string) => void) {
  return new Promise<void>((resolve, reject) => {
    let settled = false
    channel.subscribe((status) => {
      onStatus?.(status)
      if (status === 'SUBSCRIBED' && !settled) {
        settled = true
        resolve()
      } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') && !settled) {
        settled = true
        reject(new Error(`Call channel subscription failed (${status}).`))
      }
    })
  })
}

export async function createSignalChannel(
  callId: string,
  onSignal: (message: SignalMessage) => void,
  onStatus: (status: string) => void,
): Promise<RealtimeChannel> {
  const supabase = getSupabaseClient()
  const channel = supabase
    .channel(`call:${callId}`, { config: { private: true } })
    .on('broadcast', { event: 'signal' }, ({ payload }) => onSignal(payload as SignalMessage))
  try {
    await waitForSubscription(channel, onStatus)
    return channel
  } catch (error) {
    await supabase.removeChannel(channel)
    throw error
  }
}

export async function sendIncomingCall(receiverId: string, payload: { call_id: string; caller_id: string; receiver_id: string }) {
  const supabase = getSupabaseClient()
  const channel = supabase.channel(`calls:${receiverId}`, { config: { private: true } })
  try {
    await waitForSubscription(channel)
    const result = await channel.send({ type: 'broadcast', event: 'incoming-call', payload })
    if (result !== 'ok') throw new Error(`Could not notify the recipient (${result}).`)
  } finally {
    await supabase.removeChannel(channel)
  }
}

export async function sendSignal(channel: RealtimeChannel, message: SignalMessage) {
  const result = await channel.send({ type: 'broadcast', event: 'signal', payload: message })
  if (result !== 'ok') throw new Error(`Could not send call signal (${result}).`)
}
