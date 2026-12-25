import { CrealityClient } from '../creality-client'

class FakeWebSocket {
  static readonly OPEN = 1
  static instances: FakeWebSocket[] = []

  readyState = FakeWebSocket.OPEN
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  send = vi.fn<(data: string) => void>()
  close = vi.fn<() => void>()

  constructor() {
    FakeWebSocket.instances.push(this)
  }
}

describe('CrealityClient', () => {
  const onStatus = vi.fn<(status: object) => void>()
  const onConnected = vi.fn<(connected: boolean) => void>()

  let client: CrealityClient
  let socket: FakeWebSocket

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', FakeWebSocket)
    vi.clearAllMocks()
    FakeWebSocket.instances = []

    client = new CrealityClient('ws://printer:9999/', { onStatus, onConnected })
    client.connect()
    socket = FakeWebSocket.instances[0]
  })

  afterEach(() => {
    client.close()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('asks for the full status on open', () => {
    socket.onopen?.()

    expect(onConnected).toHaveBeenCalledWith(true)
    expect(socket.send).toHaveBeenCalledWith('{"method":"get","params":{"ReqPrinterPara":1}}')
  })

  it('reports status and ignores anything that is not JSON', () => {
    socket.onmessage?.({ data: 'ok' })
    socket.onmessage?.({ data: '{"lightSw":1}' })

    expect(onStatus.mock.calls).toEqual([[{ lightSw: 1 }]])
  })

  it('switches the light', () => {
    client.setLight(true)
    client.setLight(false)

    expect(socket.send.mock.calls).toEqual([
      ['{"method":"set","params":{"lightSw":1}}'],
      ['{"method":"set","params":{"lightSw":0}}']
    ])
  })

  it('reconnects after a drop', () => {
    socket.onclose?.()
    vi.advanceTimersByTime(5000)

    expect(onConnected).toHaveBeenCalledWith(false)
    expect(FakeWebSocket.instances).toHaveLength(2)
  })

  it('does not reconnect once closed', () => {
    socket.onclose?.()
    client.close()
    vi.advanceTimersByTime(60000)

    expect(FakeWebSocket.instances).toHaveLength(1)
  })
})
