import type { ActionTree } from 'vuex'
import { SocketActions } from '@/api/socketActions'
import { Globals } from '@/globals'
import generateUid from '@/util/generate-uid'
import setUrlQueryParam from '@/util/set-url-query-param'
import type { RootState } from '../types'
import type {
  WebcamsState,
  LegacyCamerasState,
  LegacyCameraType,
  DatabaseWebcamConfig,
  DatabaseWebcamsRoot
} from './types'

const legacyCameraTypeToWebcamService: Record<LegacyCameraType, Moonraker.Webcam.Service> = {
  mjpgstream: 'mjpegstreamer',
  mjpgadaptive: 'mjpegstreamer-adaptive',
  iframe: 'iframe',
  ipstream: 'html-video'
}

const mjpegstreamerServices = new Set<Moonraker.Webcam.Service>([
  'mjpegstreamer',
  'mjpegstreamer-adaptive'
])

const webcamItemKey = (uid: string) =>
  `${Globals.MOONRAKER_DB.fluidd.ROOTS.webcams.name}.items.${uid}`

export const actions = {
  async reset({ commit }) {
    commit('setReset')
  },

  async init() {
    SocketActions.serverWebcamsList()
  },

  async initWebcams({ commit }, payload: DatabaseWebcamsRoot) {
    commit('setInitWebcams', payload)

    const webcams = Object.values(payload.items ?? {})

    // Seeds the list from our own database root for a Moonraker without the
    // `webcam` component. This root loads before `server.info` reports the
    // components, so a Moonraker that does have it overwrites this with the
    // authoritative `server.webcams.list` response moments later.
    if (webcams.length > 0) {
      commit('setWebcamsList', { webcams })
    }
  },

  async initLegacyCameras(_, payload: LegacyCamerasState) {
    if (payload.cameras) {
      for (const legacyCamera of payload.cameras) {
        const service = legacyCameraTypeToWebcamService[legacyCamera.type]
        const isMjpegStreamer = mjpegstreamerServices.has(service)

        const webcam: DatabaseWebcamConfig = {
          name: legacyCamera.name,
          location: 'printer',
          service,
          icon: 'mdiWebcam',
          enabled: legacyCamera.enabled ?? true,
          targetFps: legacyCamera.fpstarget || 15,
          targetFpsIdle: legacyCamera.fpsidletarget || 5,
          urlStream:
            isMjpegStreamer && legacyCamera.url
              ? setUrlQueryParam(legacyCamera.url, 'action', 'stream')
              : legacyCamera.url,
          urlSnapshot:
            isMjpegStreamer && legacyCamera.url
              ? setUrlQueryParam(legacyCamera.url, 'action', 'snapshot')
              : legacyCamera.url,
          flipX: legacyCamera.flipX ?? false,
          flipY: legacyCamera.flipY ?? false,
          rotation: legacyCamera.rotate ? (+legacyCamera.rotate as Moonraker.Webcam.Rotation) : 0,
          aspectRatio: '4:3',
          extraData: {}
        }

        await SocketActions.serverDatabasePostItem(
          legacyCamera.id,
          webcam,
          Globals.MOONRAKER_DB.webcams.NAMESPACE
        )
      }

      await SocketActions.serverDatabaseDeleteItem(
        Globals.MOONRAKER_DB.fluidd.ROOTS.cameras.name,
        Globals.MOONRAKER_DB.fluidd.NAMESPACE
      )
    }
  },

  async updateWebcam({ commit, rootGetters }, payload: Moonraker.Webcam.Entry) {
    if (rootGetters['server/componentSupport']('webcam')) {
      commit('setUpdateWebcam', payload)

      SocketActions.serverWebcamsWrite(payload)

      return
    }

    // Moonraker builds without the `webcam` component - notably Creality's
    // nexusp - reject `server.webcams.*` with "Method unimplemented", so keep
    // webcams in our own database root instead. Moonraker assigns the uid on
    // write, so we have to mint one here.
    const webcam: Moonraker.Webcam.Entry = {
      ...payload,
      source: 'database',
      uid: payload.uid || generateUid()
    }

    commit('setUpdateWebcam', webcam)

    SocketActions.serverDatabasePostItem(webcamItemKey(webcam.uid), webcam)
  },

  async removeWebcam({ commit, rootGetters }, payload: string) {
    commit('setRemoveWebcam', payload)

    if (rootGetters['server/componentSupport']('webcam')) {
      SocketActions.serverWebcamsDelete(payload)
    } else {
      SocketActions.serverDatabaseDeleteItem(webcamItemKey(payload))
    }
  },

  async updateActiveWebcam({ commit, state }, payload: string) {
    commit('setActiveWebcam', payload)

    SocketActions.serverDatabasePostItem(
      Globals.MOONRAKER_DB.fluidd.ROOTS.webcams.name + '.activeWebcam',
      state.activeWebcam
    )
  },

  async onWebcamsList({ commit }, payload: Moonraker.Webcam.ListResponse) {
    if (payload) {
      commit('setWebcamsList', payload)
    }
  },

  async onWebcamsChanged({ commit }, payload: Moonraker.Webcam.ListResponse) {
    if (payload) {
      commit('setWebcamsList', payload)
    }
  }
} satisfies ActionTree<WebcamsState, RootState>
