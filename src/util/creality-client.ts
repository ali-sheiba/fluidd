import { consola } from 'consola'

const RECONNECT_DELAY = 5000

export interface CrealityStatus {
  lightSw?: number
  err?: {
    errcode: number
    key: number
  }
}

export interface CrealityClientOptions {
  onStatus: (status: CrealityStatus) => void
  onConnected: (connected: boolean) => void
}

/**
 * Client for the WebSocket service behind Creality's own apps. It sends the full
 * status when asked, then only what changed.
 */
export class CrealityClient {
  private connection: WebSocket | null = null
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly url: string,
    private readonly options: CrealityClientOptions
  ) {}

  connect() {
    this.close()

    let connection: WebSocket

    try {
      connection = new WebSocket(this.url)
    } catch (error) {
      // an https page cannot open a `ws:` socket, so there is no point in retrying
      consola.warn('[CrealityClient] cannot open socket', error)

      return
    }

    this.connection = connection

    connection.onopen = () => {
      this.options.onConnected(true)
      this.send('get', { ReqPrinterPara: 1 })
    }

    connection.onmessage = event => {
      try {
        const status: unknown = JSON.parse(event.data)

        if (status != null && typeof status === 'object') {
          this.options.onStatus(status)
        }
      } catch {
        consola.debug('[CrealityClient] ignored message', event.data)
      }
    }

    connection.onclose = () => {
      this.connection = null
      this.options.onConnected(false)
      this.reconnectTimeout = setTimeout(() => this.connect(), RECONNECT_DELAY)
    }
  }

  setLight(on: boolean) {
    this.send('set', { lightSw: on ? 1 : 0 })
  }

  close() {
    if (this.reconnectTimeout !== null) {
      clearTimeout(this.reconnectTimeout)
      this.reconnectTimeout = null
    }

    if (this.connection) {
      // detach first, so the late `close` event does not schedule a reconnect
      this.connection.onopen = null
      this.connection.onmessage = null
      this.connection.onclose = null
      this.connection.close()
      this.connection = null
    }
  }

  private send(method: 'get' | 'set', params: Record<string, number>) {
    if (this.connection?.readyState === WebSocket.OPEN) {
      this.connection.send(JSON.stringify({ method, params }))
    }
  }
}
