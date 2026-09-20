<template>
  <video
    ref="streamingElement"
    autoplay
    disablePictureInPicture
    playsinline
    muted
    :style="cameraStyle"
    :crossorigin="crossorigin"
    @play="updateStatus('connected')"
    @error="updateStatus('error')"
  />
</template>

<script lang="ts">
import { consola } from 'consola'
import { markRaw } from 'vue'
import { Component, Ref, Mixins } from 'vue-property-decorator'
import CameraMixin from '@/mixins/camera'
import type { RTCConfigurationWithSdpSemantics } from '@/types'

/**
 * Creality's own WebRTC service, as shipped on the K1 series 2025 firmware.
 *
 * The printer serves a viewer page on port 8000 that signals through
 * `POST /call/webrtc_local`. Both the offer and the answer are a base64 encoded
 * `{ type, sdp }` JSON object, and there is no trickle ICE - the offer is only
 * sent once gathering completes.
 *
 * That page renders the 1080p track at its natural size with no responsive
 * styling, so embedding it through the `iframe` service produces a cropped,
 * scrollable view. Playing the track ourselves keeps it inside the card and
 * makes the flip, rotate and fullscreen controls work.
 */
@Component({})
export default class WebrtcCrealityCamera extends Mixins(CameraMixin) {
  @Ref('streamingElement')
  readonly cameraVideo!: HTMLVideoElement

  get isPlaybackSupported() {
    return typeof RTCPeerConnection !== 'undefined'
  }

  pc: RTCPeerConnection | null = null

  get signalingUrl(): string {
    const baseUrl = this.buildAbsoluteUrl(this.camera.stream_url || '')

    if (!baseUrl.pathname.endsWith('/')) {
      baseUrl.pathname += '/'
    }

    return new URL('call/webrtc_local', baseUrl).toString()
  }

  async loadStream(signal: AbortSignal) {
    this.closeStream()

    this.updateStatus('connecting')

    const url = this.signalingUrl

    this.updateRawCameraUrl(url)

    const config: RTCConfigurationWithSdpSemantics = {
      iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }],
      sdpSemantics: 'unified-plan'
    }

    const pc = (this.pc = markRaw(new RTCPeerConnection(config)))

    pc.ontrack = (event: RTCTrackEvent) => {
      if (this.pc === pc && event.track.kind === 'video') {
        this.cameraVideo.srcObject = event.streams[0]
      }
    }

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return

      switch (pc.connectionState) {
        case 'failed':
        case 'disconnected':
          consola.warn(`[WebrtcCrealityCamera] peer connection ${pc.connectionState}`)

          this.onError()
      }
    }

    pc.addTransceiver('video', { direction: 'recvonly' })

    try {
      await pc.setLocalDescription(await pc.createOffer())

      await this.waitForIceGathering(pc, signal)

      if (!pc.localDescription) {
        throw new Error('No local description to offer')
      }

      const answer = await this.sendOfferRequest(url, pc.localDescription, signal)

      // stopped or restarted while negotiating
      if (this.pc !== pc) {
        return
      }

      await pc.setRemoteDescription(answer)
    } catch (e) {
      // a stop or restart closes `pc` or aborts `signal`, which rejects any pending call
      if (this.pc === pc && !signal.aborted) {
        consola.error(`[WebrtcCrealityCamera] failed to start playback "${this.camera.name}"`, e)

        this.onError()
      }
    }
  }

  /**
   * The printer expects a single offer carrying every candidate, so hold until
   * gathering finishes. `icegatheringstatechange` does not fire reliably in
   * every browser, so fall back to a null candidate and a timeout.
   */
  waitForIceGathering(pc: RTCPeerConnection, signal: AbortSignal): Promise<void> {
    if (pc.iceGatheringState === 'complete') {
      return Promise.resolve()
    }

    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(done, 5000)

      function cleanup() {
        clearTimeout(timeout)
        pc.removeEventListener('icecandidate', onIceCandidate)
        pc.removeEventListener('icegatheringstatechange', onStateChange)
        signal.removeEventListener('abort', onAbort)
      }

      function done() {
        cleanup()
        resolve()
      }

      function onIceCandidate(event: RTCPeerConnectionIceEvent) {
        if (event.candidate === null) done()
      }

      function onStateChange() {
        if (pc.iceGatheringState === 'complete') done()
      }

      function onAbort() {
        cleanup()
        reject(signal.reason ?? new Error('AbortError'))
      }

      pc.addEventListener('icecandidate', onIceCandidate)
      pc.addEventListener('icegatheringstatechange', onStateChange)
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }

  async sendOfferRequest(
    url: string,
    offer: RTCSessionDescription,
    signal: AbortSignal
  ): Promise<RTCSessionDescriptionInit> {
    const response = await fetch(url, {
      body: btoa(
        JSON.stringify({
          type: offer.type,
          sdp: offer.sdp
        })
      ),
      method: 'POST',
      signal
    })

    if (!response.ok) {
      throw new Error(`Invalid response! Status: ${response.status}`)
    }

    const answer: unknown = JSON.parse(atob(await response.text()))

    if (
      answer == null ||
      typeof answer !== 'object' ||
      !('type' in answer) ||
      answer.type !== 'answer' ||
      !('sdp' in answer) ||
      typeof answer.sdp !== 'string'
    ) {
      throw new Error('Invalid answer payload')
    }

    return { type: 'answer', sdp: answer.sdp }
  }

  closeStream() {
    this.pc?.close()
    this.pc = null
  }

  clearStreamingElement() {
    this.cameraVideo.srcObject = null
  }
}
</script>
