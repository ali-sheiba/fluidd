/**
 * Generates a 32 character hex identifier, matching the format Moonraker uses
 * for webcam uids (python's `uuid.uuid4().hex`).
 *
 * `crypto.randomUUID` is unavailable here - it requires a secure context, and
 * Fluidd is commonly served over plain HTTP on a LAN address.
 */
const generateUid = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(16))

  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

export default generateUid
