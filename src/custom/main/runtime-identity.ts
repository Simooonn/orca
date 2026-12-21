import { createRequire } from 'node:module'
import path from 'node:path'

type ElectronApp = {
  isPackaged?: boolean
  getAppPath?: () => string
  getName?: () => string
}

export type CustomForkMetadata = {
  id?: string
  appName?: string
  appUserModelId?: string
  updaterMode?: 'disabled' | 'upstream'
}

export type PackagedRuntimeIdentity = {
  name: string
  appName: string
  appUserModelId: string
  isCustomFork: boolean
  updaterMode: 'disabled' | 'upstream'
}

const DEFAULT_APP_NAME = 'Orca'
const DEFAULT_APP_USER_MODEL_ID = 'com.stablyai.orca'
const DEFAULT_FORK_APP_USER_MODEL_ID = 'com.simooonn.orca'

const DEFAULT_PACKAGED_IDENTITY: PackagedRuntimeIdentity = {
  name: DEFAULT_APP_NAME,
  appName: DEFAULT_APP_NAME,
  appUserModelId: DEFAULT_APP_USER_MODEL_ID,
  isCustomFork: false,
  updaterMode: 'upstream'
}

const requireFromHere = createRequire(import.meta.url)
let cachedIdentity: PackagedRuntimeIdentity | null = null

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function readUpdaterMode(value: unknown): 'disabled' | 'upstream' | undefined {
  return value === 'disabled' || value === 'upstream' ? value : undefined
}

function parseCustomForkMetadata(value: unknown): CustomForkMetadata | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const metadata: CustomForkMetadata = {}
  if ('id' in value) {
    metadata.id = readNonEmptyString(value.id)
  }
  if ('appName' in value) {
    metadata.appName = readNonEmptyString(value.appName)
  }
  if ('appUserModelId' in value) {
    metadata.appUserModelId = readNonEmptyString(value.appUserModelId)
  }
  if ('updaterMode' in value) {
    metadata.updaterMode = readUpdaterMode(value.updaterMode)
  }
  return metadata
}

function readPackagedForkMetadata(appPath: string): CustomForkMetadata | null {
  try {
    const manifest: unknown = requireFromHere(path.join(appPath, 'package.json'))
    if (typeof manifest !== 'object' || manifest === null || !('orcaFork' in manifest)) {
      return null
    }
    return parseCustomForkMetadata(manifest.orcaFork)
  } catch {
    return null
  }
}

function isElectronApp(value: unknown): value is ElectronApp {
  return (
    typeof value === 'object' &&
    value !== null &&
    (!('isPackaged' in value) || typeof value.isPackaged === 'boolean') &&
    (!('getAppPath' in value) || typeof value.getAppPath === 'function') &&
    (!('getName' in value) || typeof value.getName === 'function')
  )
}

function getElectronApp(): ElectronApp | null {
  if (!process.versions.electron) {
    return null
  }
  try {
    const electronModule: unknown = requireFromHere('electron')
    if (
      typeof electronModule === 'object' &&
      electronModule !== null &&
      'app' in electronModule &&
      isElectronApp(electronModule.app)
    ) {
      return electronModule.app
    }
    return null
  } catch {
    return null
  }
}

export function getPackagedRuntimeIdentity(): PackagedRuntimeIdentity {
  if (cachedIdentity) {
    return cachedIdentity
  }
  try {
    const app = getElectronApp()
    if (!app || typeof app.isPackaged !== 'boolean' || !app.isPackaged) {
      return DEFAULT_PACKAGED_IDENTITY
    }
    const forkMetadata =
      typeof app.getAppPath === 'function' ? readPackagedForkMetadata(app.getAppPath()) : null
    const initialName =
      typeof app.getName === 'function' ? readNonEmptyString(app.getName()) : undefined
    const isCustomFork =
      forkMetadata !== null ||
      (initialName !== undefined && initialName.toLowerCase() !== DEFAULT_APP_NAME.toLowerCase())
    if (!isCustomFork) {
      cachedIdentity = DEFAULT_PACKAGED_IDENTITY
      return cachedIdentity
    }
    const appName = forkMetadata?.appName ?? initialName ?? DEFAULT_APP_NAME
    const appUserModelId = forkMetadata?.appUserModelId ?? DEFAULT_FORK_APP_USER_MODEL_ID
    const updaterMode = forkMetadata?.updaterMode ?? 'disabled'
    cachedIdentity = {
      name: appName,
      appName,
      appUserModelId,
      isCustomFork: true,
      updaterMode
    }
    return cachedIdentity
  } catch {
    return DEFAULT_PACKAGED_IDENTITY
  }
}

export function isUpstreamUpdaterDisabled(): boolean {
  const identity = getPackagedRuntimeIdentity()
  return identity.isCustomFork && identity.updaterMode === 'disabled'
}
