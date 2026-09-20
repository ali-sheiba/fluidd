import generateUid from '../generate-uid'

describe('generateUid', () => {
  it('returns a 32 character hex string', () => {
    expect(generateUid()).toMatch(/^[0-9a-f]{32}$/)
  })

  it('does not repeat itself', () => {
    const uids = new Set(Array.from({ length: 100 }, generateUid))

    expect(uids.size).toBe(100)
  })
})
