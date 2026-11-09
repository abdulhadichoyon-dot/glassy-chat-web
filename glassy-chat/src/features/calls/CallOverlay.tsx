import { Phone, PhoneCall, PhoneOff, Mic, MicOff, Wifi, X } from 'lucide-react'
import { Avatar } from '../../components/Avatar'
import { useCall } from './CallProvider'

export function CallOverlay() {
  const { activeCall, peer, status, muted, acceptCall, declineCall, endCall, toggleMute } = useCall()
  if (!activeCall || !peer) return null
  const name = peer.display_name || peer.username
  const incoming = activeCall.receiver_id !== activeCall.caller_id && status === 'accepted'
  const ringing = status === 'ringing'
  const connected = status === 'connected' || status === 'reconnecting'
  return <div className="call-overlay" role="dialog" aria-label={`Voice call with ${name}`}>
    <div className="call-card">
      <button className="call-dismiss" onClick={() => void declineCall()} aria-label="Close call" type="button"><X size={17} /></button>
      <div className={`call-orbit ${connected ? 'connected' : ''}`}><Avatar name={name} url={peer.avatar_url} size="xl" /></div>
      <span className="call-eyebrow"><PhoneCall size={13} /> {incoming ? 'INCOMING VOICE CALL' : connected ? 'VOICE CALL' : 'CALLING'}</span>
      <h2>{name}</h2><span className="call-handle">@{peer.username}</span>
      <span className="call-state">{status === 'reconnecting' ? 'Reconnecting…' : status === 'connected' ? 'Connected' : ringing ? 'Ringing…' : 'Connecting…'}</span>
      <div className="call-actions">
        {incoming ? <><button className="call-action decline" onClick={() => void declineCall()} type="button" aria-label="Decline call"><PhoneOff /></button><button className="call-action accept" onClick={() => void acceptCall()} type="button" aria-label="Accept call"><Phone /></button></> : connected ? <><button className={`call-action secondary ${muted ? 'active' : ''}`} onClick={toggleMute} type="button" aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}>{muted ? <MicOff /> : <Mic />}</button><button className="call-action decline" onClick={() => void endCall()} type="button" aria-label="End call"><PhoneOff /></button></> : <button className="call-action decline" onClick={() => void endCall()} type="button" aria-label="Cancel call"><PhoneOff /></button>}
      </div>
      {connected && <span className="call-quality"><Wifi size={13} /> Secure browser audio</span>}
    </div>
  </div>
}

export function CallButton({ peer }: { peer: Parameters<ReturnType<typeof useCall>['startCall']>[0] }) {
  const { activeCall, isStarting, callError, startCall } = useCall()
  return <div className="call-header-control">
    <button className="call-header-button" onClick={() => void startCall(peer)} disabled={Boolean(activeCall) || isStarting} type="button" aria-label={`Call ${peer.display_name || peer.username}`} aria-busy={isStarting}>
      <Phone size={18} />
    </button>
    {callError && <span className="call-button-error" role="alert">{callError}</span>}
  </div>
}
