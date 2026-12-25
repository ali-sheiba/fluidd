/**
 * Creality's nexusp ends some replies (`access.info`, `access.get_user`) with
 * an extra closing brace, which would otherwise leave the request pending.
 */
const parseMoonrakerJson = (data: string): unknown => {
  try {
    return JSON.parse(data)
  } catch (error) {
    const text = data.trimEnd()

    if (!text.endsWith('}}')) {
      throw error
    }

    try {
      return JSON.parse(text.slice(0, -1))
    } catch {
      throw error
    }
  }
}

export default parseMoonrakerJson
