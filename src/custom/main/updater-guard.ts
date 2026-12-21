import { sendToMainWindow } from '../../main/window/app-window-routing'
import type { UpdateStatus } from '../../shared/updater/update-status-types'
import { isUpstreamUpdaterDisabled } from './runtime-identity'

export function notifyCustomForkUpdaterUnavailable(): boolean {
  if (!isUpstreamUpdaterDisabled()) {
    return false
  }
  const status: UpdateStatus = { state: 'not-available', userInitiated: true }
  sendToMainWindow('updater:status', status)
  return true
}
