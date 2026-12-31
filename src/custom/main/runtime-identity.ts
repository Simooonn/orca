import { createRequire } from 'node:module'
import path from 'node:path'
import { getAppEnvironment, hasAppEnvironment } from '#shared/app-lifecycle/app-environment'
import { isPlainRecord } from '#shared/validation/plain-record'

type CustomForkMetadata = {
  id?: string
  appName?: string
  appUserModelId?: string
  updaterMode?: 'disabled' | 'upstream'
}

type PackagedRuntimeIdentity = {
  name: string
  appName: string
  appUserModelId: string
  isCustomFork: boolean
  updaterMode: 'disabled' | 'upstream'
}

type PackageManifest = Record<string, unknown>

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
  if (!isPlainRecord(value)) {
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

function readPackagedManifest(packagePath: string): PackageManifest | null {
  try {
    const manifest: unknown = requireFromHere(packagePath)
    return isPlainRecord(manifest) ? manifest : null
  } catch {
    return null
  }
}

function readPackagedForkIdentity(packagePaths: readonly string[]): PackagedRuntimeIdentity {
  const manifest = packagePaths.map(readPackagedManifest).find((candidate) => candidate !== null)
  const metadata = parseCustomForkMetadata(manifest?.orcaFork)
  const initialName =
    readNonEmptyString(manifest?.productName) ?? readNonEmptyString(manifest?.name)
  const isCustomFork =
    metadata !== null ||
    (initialName !== undefined && initialName.toLowerCase() !== DEFAULT_APP_NAME.toLowerCase())
  if (!isCustomFork) {
    return DEFAULT_PACKAGED_IDENTITY
  }
  const appName = metadata?.appName ?? initialName ?? DEFAULT_APP_NAME
  return {
    name: appName,
    appName,
    appUserModelId: metadata?.appUserModelId ?? DEFAULT_FORK_APP_USER_MODEL_ID,
    isCustomFork: true,
    updaterMode: metadata?.updaterMode ?? 'disabled'
  }
}

function readPackagedResourcesPath(): string | undefined {
  const processValue: unknown = process
  if (!isPlainRecord(processValue) || !isPlainRecord(processValue.versions)) {
    return undefined
  }
  const electronVersion = processValue.versions.electron
  const resourcesPath = processValue.resourcesPath
  const isDefaultApp = processValue.defaultApp === true
  const hasElectronVersion = typeof electronVersion === 'string' && electronVersion.length > 0
  if (!hasElectronVersion || isDefaultApp || typeof resourcesPath !== 'string') {
    return undefined
  }
  return resourcesPath
}

function readPreflightIdentity(): PackagedRuntimeIdentity | null {
  const resourcesPath = readPackagedResourcesPath()
  if (!resourcesPath) {
    return null
  }
  return readPackagedForkIdentity([
    path.join(resourcesPath, 'app.asar', 'package.json'),
    path.join(resourcesPath, 'app', 'package.json')
  ])
}

export function getPackagedRuntimeIdentity(): PackagedRuntimeIdentity {
  if (cachedIdentity) {
    return cachedIdentity
  }
  if (hasAppEnvironment()) {
    const environment = getAppEnvironment()
    if (!environment.isPackaged()) {
      cachedIdentity = DEFAULT_PACKAGED_IDENTITY
      return cachedIdentity
    }
    cachedIdentity = readPackagedForkIdentity([path.join(environment.getAppPath(), 'package.json')])
    return cachedIdentity
  }
  const preflightIdentity = readPreflightIdentity()
  if (!preflightIdentity) {
    return DEFAULT_PACKAGED_IDENTITY
  }
  cachedIdentity = preflightIdentity
  return cachedIdentity
}

export function isUpstreamUpdaterDisabled(): boolean {
  const identity = getPackagedRuntimeIdentity()
  return identity.isCustomFork && identity.updaterMode === 'disabled'
}
