export type CallStatus = 'initiating' | 'ringing' | 'accepted' | 'connecting' | 'connected' | 'reconnecting' | 'declined' | 'busy' | 'missed' | 'cancelled' | 'ended' | 'failed'

export type VoiceCall = {
  id: string
  caller_id: string
  receiver_id: string
  status: CallStatus
  created_at: string
  answered_at: string | null
  connected_at: string | null
  ended_at: string | null
  duration_seconds: number
  end_reason: string | null
}

export type SignalMessage =
  | { type: 'offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice-candidate'; candidate: RTCIceCandidateInit }
  | { type: 'hangup' }
  | { type: 'ready' }
