import { formatCrealityError, getCrealitySocketUrl, parseUnfinishedPrint } from '../creality'

describe('getCrealitySocketUrl', () => {
  it('uses the Moonraker host', () => {
    expect(getCrealitySocketUrl('http://192.168.1.2:7125')).toBe('ws://192.168.1.2:9999/')
  })

  it('returns null for an invalid url', () => {
    expect(getCrealitySocketUrl('')).toBeNull()
  })
})

describe('formatCrealityError', () => {
  const error = '{"code": "CB5510", "msg": "Heater out of range", "values": []}'

  it.each([
    [error, 'CB5510: Heater out of range'],
    [`!! ${error}`, '!! CB5510: Heater out of range'],
    ['// just text', '// just text'],
    ['!! {"code": "CB55', '!! {"code": "CB55'],
    ['{"code": 400}', '{"code": 400}']
  ])('formats %s', (message, expected) => {
    expect(formatCrealityError(message)).toBe(expected)
  })
})

describe('parseUnfinishedPrint', () => {
  it.each([
    ['PrintJob-Incomplete:None', null],
    ['PrintJob-Incomplete:sub dir/my part.gcode', 'sub dir/my part.gcode'],
    ['// ok', undefined]
  ])('parses %s', (message, expected) => {
    expect(parseUnfinishedPrint(message)).toBe(expected)
  })
})
