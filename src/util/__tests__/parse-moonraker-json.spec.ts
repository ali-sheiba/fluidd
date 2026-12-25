import parseMoonrakerJson from '../parse-moonraker-json'

describe('parseMoonrakerJson', () => {
  it('parses valid JSON', () => {
    expect(parseMoonrakerJson('{"id":1,"result":{}}')).toEqual({ id: 1, result: {} })
  })

  it('drops one extra closing brace', () => {
    expect(parseMoonrakerJson('{"id": 21,"result": {"trusted" : true}}}')).toEqual({
      id: 21,
      result: { trusted: true }
    })
  })

  it.each(['{"id":1', '{"id":1}}}', 'nope'])('throws on %s', data => {
    expect(() => parseMoonrakerJson(data)).toThrow(SyntaxError)
  })
})
