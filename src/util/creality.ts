const CREALITY_PORT = 9999

const UNFINISHED_PRINT_REGEXP = /PrintJob-Incomplete:(.+)$/

/**
 * Creality's own JSON WebSocket service, on the same host as Moonraker.
 */
export const getCrealitySocketUrl = (apiUrl: string): string | null => {
  try {
    const { hostname } = new URL(apiUrl)

    return `ws://${hostname}:${CREALITY_PORT}/`
  } catch {
    return null
  }
}

/**
 * Creality's Klipper reports errors as `{"code": "CB5510", "msg": "…", "values": […]}`.
 * Returns `CB5510: …`, keeping any prefix (such as `!! `), or the message untouched.
 */
export const formatCrealityError = (message: string): string => {
  const start = message.indexOf('{"code"')

  if (start === -1) {
    return message
  }

  try {
    const error: unknown = JSON.parse(message.slice(start))

    if (
      error != null &&
      typeof error === 'object' &&
      'code' in error &&
      typeof error.code === 'string' &&
      'msg' in error &&
      typeof error.msg === 'string'
    ) {
      return `${message.slice(0, start)}${error.code}: ${error.msg}`
    }
  } catch {
    // not an error of theirs, or a truncated one
  }

  return message
}

/**
 * Parses the reply to `SDCARD_PRINT_CHECK_UNFINISHED`: the filename, `null` when
 * there is nothing to resume, or `undefined` when the message is something else.
 */
export const parseUnfinishedPrint = (message: string): string | null | undefined => {
  const filename = UNFINISHED_PRINT_REGEXP.exec(message)?.[1].trim()

  return filename === 'None' ? null : filename
}
