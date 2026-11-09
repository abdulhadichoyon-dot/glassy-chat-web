import type { SignalMessage } from './call.types'

export type WebRtcCallbacks = {
  onSignal: (message: SignalMessage) => void
  onRemoteStream: (stream: MediaStream) => void
  onConnectionState: (state: RTCPeerConnectionState) => void
}

const defaultIceServers: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302'] }]
const maxAudioBitrate = 64_000
const microphoneConstraints: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48_000 },
}

export class VoiceRtcEngine {
  private peer: RTCPeerConnection | null = null
  private localStream: MediaStream | null = null
  private pendingCandidates: RTCIceCandidateInit[] = []
  private remoteDescriptionSet = false
  private initiator = false
  private remoteReady = false
  private offerSent = false
  private callbacks: WebRtcCallbacks

  constructor(callbacks: WebRtcCallbacks) { this.callbacks = callbacks }

  async start(initiator: boolean, iceServers = defaultIceServers) {
    if (this.peer) return
    this.initiator = initiator
    this.localStream = await navigator.mediaDevices.getUserMedia({ audio: microphoneConstraints, video: false })
    this.peer = new RTCPeerConnection({ iceServers })
    for (const track of this.localStream.getAudioTracks()) {
      const sender = this.peer?.addTrack(track, this.localStream!)
      if (sender) await this.configureAudioSender(sender)
    }
    this.peer.onicecandidate = (event) => { if (event.candidate) this.callbacks.onSignal({ type: 'ice-candidate', candidate: event.candidate.toJSON() }) }
    this.peer.ontrack = (event) => { if (event.streams[0]) this.callbacks.onRemoteStream(event.streams[0]) }
    this.peer.onconnectionstatechange = () => {
      const state = this.peer?.connectionState ?? 'closed'
      this.callbacks.onConnectionState(state)
      if (state === 'failed') void this.restartIce()
    }

    if (initiator) {
      if (this.remoteReady) await this.createOffer()
    } else {
      this.callbacks.onSignal({ type: 'ready' })
    }
  }

  async handleSignal(message: SignalMessage) {
    if (message.type === 'ready') {
      this.remoteReady = true
      if (this.peer && this.initiator) await this.createOffer()
      return
    }
    if (message.type === 'ice-candidate') {
      if (this.peer && this.remoteDescriptionSet) await this.peer.addIceCandidate(message.candidate)
      else this.pendingCandidates.push(message.candidate)
      return
    }
    if (!this.peer && message.type !== 'offer') return
    if (message.type === 'offer') {
      if (!this.peer) await this.start(false)
      await this.peer!.setRemoteDescription(message.sdp)
      this.remoteDescriptionSet = true
      await this.flushCandidates()
      const answer = await this.peer!.createAnswer()
      await this.peer!.setLocalDescription(answer)
      this.callbacks.onSignal({ type: 'answer', sdp: answer })
    } else if (message.type === 'answer') {
      await this.peer!.setRemoteDescription(message.sdp)
      this.remoteDescriptionSet = true
      await this.flushCandidates()
    }
  }

  private async createOffer() {
    if (!this.peer || !this.initiator || this.offerSent) return
    const offer = await this.peer.createOffer({ offerToReceiveAudio: true })
    await this.peer.setLocalDescription(offer)
    this.offerSent = true
    this.callbacks.onSignal({ type: 'offer', sdp: offer })
  }

  private async flushCandidates() {
    for (const candidate of this.pendingCandidates) await this.peer?.addIceCandidate(candidate)
    this.pendingCandidates = []
  }

  private async configureAudioSender(sender: RTCRtpSender) {
    try {
      const parameters = sender.getParameters()
      if (parameters.encodings.length === 0) return
      for (const encoding of parameters.encodings) encoding.maxBitrate = maxAudioBitrate
      await sender.setParameters(parameters)
    } catch (error) {
      // Keep the call working on browsers that do not support sender tuning.
      console.debug('Could not apply preferred voice bitrate', error)
    }
  }

  async restartIce() {
    if (!this.peer) return
    const offer = await this.peer.createOffer({ iceRestart: true })
    await this.peer.setLocalDescription(offer)
    this.callbacks.onSignal({ type: 'offer', sdp: offer })
  }

  toggleMute(muted: boolean) { this.localStream?.getAudioTracks().forEach((track) => { track.enabled = !muted }) }
  get muted() { return !(this.localStream?.getAudioTracks()[0]?.enabled ?? true) }
  stop() { this.localStream?.getTracks().forEach((track) => track.stop()); this.peer?.close(); this.localStream = null; this.peer = null; this.pendingCandidates = []; this.remoteDescriptionSet = false }
}
