import type { BrowserWindow } from 'electron'
import type {
  LinuxPackageInstallInstructions,
  UpdateCheckOptions,
  UpdateStatus
} from '../../shared/updater/update-status-types'
import type {
  RemoteServerUpdateInstallResult,
  RemoteServerUpdaterSnapshot,
  RemoteServerUpdateSupport
} from '../../shared/remote-runtime/host-catalog/remote-server-update'
import type { ReleaseBuild, ReleaseChannel } from '../../shared/updater/release-channel'
import type { ReleaseBuildListOptions } from './releases/updater-release-build-cache'
import { UpdaterSetup, type UpdaterSetupOptions } from './lifecycle/updater-setup'
import type { UpdateInstallMode } from './lifecycle/updater-state'
import { setDesktopReportUpdateStatus } from '../orca-profiles/cloud-auth/desktop-client-report'
import { registerUpdaterService } from './updater-service-slot'
import { isUpstreamUpdaterDisabled } from '../../custom/main/runtime-identity'
import { notifyCustomForkUpdaterUnavailable } from '../../custom/main/updater-guard'

const updater = new UpdaterSetup()
setDesktopReportUpdateStatus(() => updater.getUpdateStatus())
registerUpdaterService({
  getUpdateStatus: () => updater.getUpdateStatus(),
  isQuittingForUpdate: () => updater.isQuittingForUpdate(),
  isNativeUpdateInstallUnderWay: () => updater.isNativeUpdateInstallUnderWay(),
  applyTeamPolicyBeforeQuit: () => updater.applyTeamPolicyBeforeQuit(),
  applyAutomaticUpdatesSetting: (enabled) => {
    // [custom] Skip automatic update downloads in custom forks.
    if (enabled === true && !isUpstreamUpdaterDisabled()) {
      updater.applyAutomaticUpdatesSetting()
    }
  }
})

export function resolveUpdateInstallMode(isServeMode: boolean): UpdateInstallMode {
  return updater.resolveUpdateInstallMode(isServeMode)
}

export function getUpdateStatus(): UpdateStatus {
  return updater.getUpdateStatus()
}

export function getRemoteServerUpdateSupport(): RemoteServerUpdateSupport {
  return updater.getRemoteServerUpdateSupport()
}

export function getRemoteServerUpdaterSnapshot(runtimeId: string): RemoteServerUpdaterSnapshot {
  return updater.getRemoteServerUpdaterSnapshot(runtimeId)
}

export function checkForRemoteServerUpdate(
  runtimeId: string,
  options?: UpdateCheckOptions
): RemoteServerUpdaterSnapshot {
  return updater.checkForRemoteServerUpdate(runtimeId, options)
}

export function downloadRemoteServerUpdate(runtimeId: string): RemoteServerUpdaterSnapshot {
  return updater.downloadRemoteServerUpdate(runtimeId)
}

export function installRemoteServerUpdate(runtimeId: string): RemoteServerUpdateInstallResult {
  return updater.installRemoteServerUpdate(runtimeId)
}

export function checkForUpdates(): void {
  // [custom] Disable upstream release checks in custom forks.
  if (isUpstreamUpdaterDisabled()) {
    return
  }
  updater.checkForUpdates()
}

export function checkForUpdatesFromMenu(options?: UpdateCheckOptions): void {
  // [custom] Report not-available immediately for manual checks in custom forks.
  if (notifyCustomForkUpdaterUnavailable()) {
    return
  }
  updater.checkForUpdatesFromMenu(options)
}

export function applyAutomaticUpdatesSetting(enabled: boolean | undefined): void {
  // [custom] Skip automatic update downloads in custom forks.
  if (isUpstreamUpdaterDisabled()) {
    return
  }
  if (enabled === true) {
    updater.applyAutomaticUpdatesSetting()
  }
}

export function downloadUpdate(): void {
  // [custom] Disable upstream update downloads in custom forks.
  if (isUpstreamUpdaterDisabled()) {
    return
  }
  updater.downloadUpdate()
}

export function quitAndInstall(): void {
  // [custom] Disable upstream quit-and-install in custom forks.
  if (isUpstreamUpdaterDisabled()) {
    return
  }
  updater.quitAndInstall('manual')
}

export function snoozeRequiredUpdate(): Promise<void> {
  return updater.snoozeRequiredUpdate()
}

export function isQuittingForUpdate(): boolean {
  return updater.isQuittingForUpdate()
}

export function isNativeUpdateInstallUnderWay(): boolean {
  return updater.isNativeUpdateInstallUnderWay()
}

export function applyTeamPolicyBeforeQuit(): void {
  updater.applyTeamPolicyBeforeQuit()
}

export async function getLinuxPackageInstallInstructions(): Promise<LinuxPackageInstallInstructions> {
  return updater.getLinuxPackageInstallInstructions()
}

export async function showLinuxPackage(): Promise<void> {
  return updater.showLinuxPackage()
}

export async function listAvailableReleaseBuilds(
  channel: ReleaseChannel,
  options?: ReleaseBuildListOptions
): Promise<ReleaseBuild[]> {
  // [custom] Skip querying upstream GitHub releases in custom forks.
  if (isUpstreamUpdaterDisabled()) {
    return []
  }
  return updater.listAvailableReleaseBuilds(channel, options)
}

export function dismissNudge(): void {
  updater.dismissNudge()
}

export function dismissAvailableUpdate(): void {
  updater.dismissAvailableUpdate()
}

export function setupAutoUpdater(
  mainWindow: BrowserWindow | null,
  opts?: UpdaterSetupOptions
): void {
  // [custom] Skip upstream auto-updater setup in custom forks.
  if (isUpstreamUpdaterDisabled()) {
    return
  }
  updater.setupAutoUpdater(mainWindow, opts)
}
