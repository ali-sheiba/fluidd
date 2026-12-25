<template>
  <collapsable-card
    :title="$t('app.creality.title.creality')"
    icon="$printer3d"
    draggable
    layout-path="dashboard.creality-card"
  >
    <v-alert
      v-if="error"
      dense
      text
      tile
      type="error"
      class="mb-0"
    >
      {{ $t('app.creality.msg.printer_error', { key: error.key, code: error.errcode }) }}
    </v-alert>

    <v-card-text>
      <app-named-switch
        :label="$t('app.creality.label.light')"
        :value="light === true"
        :disabled="light === null"
        :loading="lightPending"
        @input="handleLight"
      />

      <template v-if="motorSound != null">
        <v-divider class="my-2" />

        <app-named-switch
          :label="$t('app.creality.label.motor_sound')"
          :value="motorSound"
          :disabled="!klippyReady || printerBusy"
          :loading="hasWait($waits.onCrealityMotorSound)"
          @input="handleMotorSound"
        />
      </template>
    </v-card-text>

    <v-card-text
      v-if="hasNozzleProbe || hasPowerLossRecovery"
      class="pt-0"
    >
      <app-btn
        v-if="hasNozzleProbe"
        class="mr-2 mb-2"
        :disabled="!klippyReady || printerBusy"
        :loading="hasWait($waits.onCrealityNozzleClear)"
        @click="handleNozzleClear"
      >
        {{ $t('app.creality.btn.wipe_nozzle') }}
      </app-btn>

      <app-btn
        v-if="hasNozzleProbe"
        class="mr-2 mb-2"
        :disabled="!klippyReady || printerBusy"
        :loading="hasWait($waits.onCrealityBedTilt)"
        @click="handleBedTilt"
      >
        {{ $t('app.creality.btn.check_bed_tilt') }}
      </app-btn>

      <app-btn
        v-if="hasPowerLossRecovery"
        class="mb-2"
        :disabled="!klippyReady || printerBusy"
        :loading="hasWait($waits.onCrealityUnfinishedPrint)"
        @click="handleUnfinishedPrint"
      >
        {{ $t('app.creality.btn.unfinished_print') }}
      </app-btn>
    </v-card-text>
  </collapsable-card>
</template>

<script lang="ts">
import { markRaw } from 'vue'
import { Component, Mixins } from 'vue-property-decorator'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import StateMixin from '@/mixins/state'
import { getCrealitySocketUrl, parseUnfinishedPrint } from '@/util/creality'
import { CrealityClient, type CrealityStatus } from '@/util/creality-client'
import { encodeGcodeParamValue } from '@/util/gcode-helpers'

const LIGHT_TIMEOUT = 5000

@Component({})
export default class CrealityCard extends Mixins(StateMixin) {
  client: CrealityClient | null = null
  light: boolean | null = null
  lightPending = false
  lightTimeout: ReturnType<typeof setTimeout> | null = null
  error: CrealityStatus['err'] | null = null

  get motorSound(): boolean | undefined {
    return this.$typedState.printer.printer.motor_music?.status
  }

  get printerSettings(): Klipper.SettingsState {
    return this.$typedGetters['printer/getPrinterSettings']
  }

  get hasNozzleProbe(): boolean {
    return 'prtouch_v3' in this.printerSettings
  }

  get hasPowerLossRecovery(): boolean {
    return 'creality_power_less' in this.printerSettings
  }

  // the probe commands refuse to run before homing
  get homeGcode(): string {
    const homedAxes = this.$typedState.printer.printer.toolhead?.homed_axes ?? ''

    return homedAxes.includes('xyz') ? '' : 'G28\n'
  }

  mounted() {
    const url = getCrealitySocketUrl(this.$typedState.config.apiUrl)

    if (url) {
      this.client = markRaw(
        new CrealityClient(url, {
          onStatus: this.handleStatus,
          onConnected: this.handleConnected
        })
      )
      this.client.connect()
    }
  }

  beforeDestroy() {
    this.clearLightPending()
    this.client?.close()
  }

  handleConnected() {
    // unknown until the next full status
    this.light = null
    this.error = null
    this.clearLightPending()
  }

  handleStatus(status: CrealityStatus) {
    if (status.lightSw != null) {
      this.light = status.lightSw === 1
      this.clearLightPending()
    }

    if (status.err) {
      this.error = status.err.errcode === 0 ? null : status.err
    }
  }

  clearLightPending() {
    this.lightPending = false

    if (this.lightTimeout !== null) {
      clearTimeout(this.lightTimeout)
      this.lightTimeout = null
    }
  }

  // the printer confirms with a new `lightSw`; the switch only moves then
  handleLight(on: boolean) {
    this.clearLightPending()
    this.lightPending = true
    this.lightTimeout = setTimeout(this.clearLightPending, LIGHT_TIMEOUT)
    this.client?.setLight(on)
  }

  handleMotorSound(on: boolean) {
    this.sendGcode(on ? 'SOUND_ON' : 'SOUND_OFF', this.$waits.onCrealityMotorSound)
  }

  async handleNozzleClear() {
    if (await this.$confirm(this.$tc('app.creality.msg.confirm_wipe_nozzle'))) {
      this.sendGcode(
        `${this.homeGcode}NOZZLE_CLEAR\nTURN_OFF_HEATERS`,
        this.$waits.onCrealityNozzleClear
      )
    }
  }

  async handleBedTilt() {
    if (await this.$confirm(this.$tc('app.creality.msg.confirm_bed_tilt'))) {
      this.sendGcode(`${this.homeGcode}GET_BED_TILT`, this.$waits.onCrealityBedTilt)
    }
  }

  async getUnfinishedPrint(): Promise<string | null> {
    const lastEntryId = this.$typedState.console.consoleEntryCount

    await SocketActions.printerGcodeScript('SDCARD_PRINT_CHECK_UNFINISHED', {
      wait: this.$waits.onCrealityUnfinishedPrint
    })

    // the answer is a console response, sent before the command completes
    for (const entry of [...this.$typedState.console.console].reverse()) {
      if (entry.id <= lastEntryId) {
        break
      }

      const filename = parseUnfinishedPrint(entry.message)

      if (filename !== undefined) {
        return filename
      }
    }

    return null
  }

  async handleUnfinishedPrint() {
    let filename: string | null

    try {
      filename = await this.getUnfinishedPrint()
    } catch {
      // already reported by the socket
      return
    }

    if (!filename) {
      EventBus.$emit(this.$tc('app.creality.msg.no_unfinished_print'))

      return
    }

    const action = await this.$confirm<'discard' | 'resume'>({
      title: this.$tc('app.creality.btn.unfinished_print'),
      message: this.$t('app.creality.msg.confirm_resume', { filename }).toString(),
      buttons: [
        { text: this.$tc('app.general.btn.cancel') },
        { text: this.$tc('app.creality.btn.discard'), value: 'discard', color: 'error' },
        { text: this.$tc('app.general.btn.resume'), value: 'resume' }
      ]
    })

    // a print may have started, from here or elsewhere, while the dialog was open
    if (!action || !this.klippyReady || this.printerBusy) {
      return
    }

    this.sendGcode(
      action === 'resume'
        ? `SDCARD_PRINT_FILE FILENAME=${encodeGcodeParamValue(filename)} ISCONTINUEPRINT=1`
        : 'SDCARD_PRINT_CLEAN_UNFINISHED',
      this.$waits.onCrealityUnfinishedPrint
    )
  }
}
</script>
