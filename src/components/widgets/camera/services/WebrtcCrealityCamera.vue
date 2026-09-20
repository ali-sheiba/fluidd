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
import { Component, Ref, Mixins } from 'vue-property-decorator'
import { markRaw } from 'vue'
import { consola } from 'consola'
import CameraMixin from '@/mixins/camera'
import sleep from '@/util/sleep'

const iceServers = [
  {
    urls: [
      'stun:stun.l.google.com:19302'
    ]
  }
]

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

  pc: RTCPeerConnection | null = null
  playbackAbortController: AbortController | null = null
  sleepAbortController: AbortController | null = null

  get signalingUrl (): string {
    const baseUrl = this.buildAbsoluteUrl(this.camera.stream_url || '')

    if (!baseUrl.pathname.endsWith('/')) {
      baseUrl.pathname += '/'
    }

    return new URL('call/webrtc_local', baseUrl).toString()
  }

  async loadStream () {
    this.pc?.close()

    const abortControllerSignal = this.playbackAbortController?.signal

    if (!abortControllerSignal || abortControllerSignal.aborted) {
      return
    }

    this.updateStatus('connecting')

    const url = this.signalingUrl

    this.updateRawCameraUrl(url)

    try {
      const pc = this.pc = markRaw(new RTCPeerConnection({ iceServers }))

      pc.addTransceiver('video', {
        direction: 'recvonly'
      })

      pc.ontrack = (event: RTCTrackEvent) => {
        if (event.track.kind === 'video') {
          this.cameraVideo.srcObject = event.streams[0]
        }
      }

      await pc.setLocalDescription(await pc.createOffer())

      await this.waitForIceGathering(pc, abortControllerSignal)

      if (!pc.localDescription) {
        throw new Error('No local description to offer')
      }

      const answer = await this.sendOfferRequest(url, pc.localDescription, abortControllerSignal)

      await pc.setRemoteDescription(answer)
    } catch (e) {
      consola.error(`[WebrtcCrealityCamera] failed to start playback "${this.camera.name}"`, e)

      this.onError()
    }
  }

  /**
   * The printer expects a single offer carrying every candidate, so hold until
   * gathering finishes. `icegatheringstatechange` does not fire reliably in
   * every browser, so fall back to a null candidate and a timeout.
   */
  waitForIceGathering (pc: RTCPeerConnection, abortControllerSignal: AbortSignal): Promise<void> {
    if (pc.iceGatheringState === 'complete') {
      return Promise.resolve()
    }

    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(done, 5000)

      function done () {
        clearTimeout(timeout)
        pc.removeEventListener('icecandidate', onIceCandidate)
        pc.removeEventListener('icegatheringstatechange', onStateChange)
        abortControllerSignal.removeEventListener('abort', onAbort)
        resolve()
      }

      function onIceCandidate (event: RTCPeerConnectionIceEvent) {
        if (event.candidate === null) done()
      }

      function onStateChange () {
        if (pc.iceGatheringState === 'complete') done()
      }

      function onAbort () {
        clearTimeout(timeout)
        pc.removeEventListener('icecandidate', onIceCandidate)
        pc.removeEventListener('icegatheringstatechange', onStateChange)
        reject(abortControllerSignal.reason ?? new Error('AbortError'))
      }

      pc.addEventListener('icecandidate', onIceCandidate)
      pc.addEventListener('icegatheringstatechange', onStateChange)
      abortControllerSignal.addEventListener('abort', onAbort, { once: true })
    })
  }

  async sendOfferRequest (url: string, offer: RTCSessionDescription, abortControllerSignal: AbortSignal): Promise<RTCSessionDescriptionInit> {
    const response = await fetch(url, {
      body: btoa(JSON.stringify({
        type: offer.type,
        sdp: offer.sdp
      })),
      method: 'POST',
      signal: abortControllerSignal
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

  async onError () {
    this.updateStatus('error')
    this.pc?.close()
    this.pc = null

    const playbackAbortSignal = this.playbackAbortController?.signal

    if (!playbackAbortSignal || playbackAbortSignal.aborted) {
      return
    }

    this.sleepAbortController?.abort()

    const sleepAbortController = this.sleepAbortController = new AbortController()

    try {
      const signals = [
        playbackAbortSignal,
        sleepAbortController.signal,
      ]

      await sleep(2000, AbortSignal.any(signals))

      this.loadStream()
    } catch {}
  }

  async startPlayback () {
    this.playbackAbortController = new AbortController()

    await this.loadStream()
  }

  stopPlayback () {
    this.updateStatus('disconnected')
    this.playbackAbortController?.abort()
    this.playbackAbortController = null

    this.pc?.close()
    this.pc = null
    this.cameraVideo.src = ''
    this.cameraVideo.srcObject = null
  }
}
</script>
