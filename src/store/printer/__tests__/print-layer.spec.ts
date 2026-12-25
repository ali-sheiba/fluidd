type PrintLayerGetter = (state: unknown, getters: unknown) => number

// A static import fails type-check, as it pulls in the whole store
const { getters } = await vi.importActual<{ getters: { getPrintLayer: PrintLayerGetter } }>(
  '../getters'
)

const getPrintLayer = (current_layer: number | null, layer?: number) =>
  getters.getPrintLayer(
    {
      printer: {
        print_stats: { print_duration: 60, info: { current_layer } },
        virtual_sdcard: { layer },
        gcode_move: { gcode_position: [0, 0, 1, 0] }
      }
    },
    { getPrinterFile: { first_layer_height: 0.2, layer_height: 0.2 } }
  )

describe('getPrintLayer', () => {
  it.each([
    ['the slicer layer first', 3, 7, 3],
    ['the 0-based Creality layer', null, 0, 1],
    ['the height before the first Creality layer', null, -1, 5],
    ['the height without a Creality layer', null, undefined, 5]
  ])('uses %s', (_, currentLayer, layer, expected) => {
    expect(getPrintLayer(currentLayer, layer)).toBe(expected)
  })
})
