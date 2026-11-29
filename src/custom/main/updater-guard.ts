import { sendToTrustedUIRenderer } from '../../main/ipc/ui'
import type { UpdateStatus } from '../../shared/updater/update-status-types'
import { isUpstreamUpdaterDisabled } from './runtime-identity'

export function notifyCustomForkUpdaterUnavailable(): boolean {
  if (!isUpstreamUpdaterDisabled()) {
    return false
  }
  const status: UpdateStatus = { state: 'not-available', userInitiated: true }
  try {
    sendToTrustedUIRenderer('updater:status', status)
  } catch {
    // Ignore window teardown races when publishing updater status.
  }
  return true
}
