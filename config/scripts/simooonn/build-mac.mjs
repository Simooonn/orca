#!/usr/bin/env node
// Orca-Ace one-shot local macOS build. Packaging config lives in
// config/simooonn-electron-builder.config.cjs; this script only prepares the
// environment and runs the upstream build pipeline with the wrapper config.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const REQUIRED_NODE_MAJOR = 24

const HELP = `Usage: node config/scripts/simooonn/build-mac.mjs [options]

Options:
  --dir             Pack the unpacked .app only (fastest smoke build)
  --with-typecheck  Run the full typecheck (build:desktop) instead of assets only
  --no-reuse        Do not reuse cached Swift helpers / prepared native runtime
  --arch=<arm64|x64>  Target architecture (default: host ${process.arch})
  --include-zip     Emit a .zip next to the .dmg
  --dry-run         Print commands and key environment without building
  --help            Show this message
`

function parseArgs(argv) {
  const options = {
    arch: process.arch,
    dir: false,
    dryRun: false,
    help: false,
    includeZip: false,
    noReuse: false,
    withTypecheck: false
  }
  for (const arg of argv) {
    if (arg === '--dir') {
      options.dir = true
    } else if (arg === '--with-typecheck') {
      options.withTypecheck = true
    } else if (arg === '--no-reuse') {
      options.noReuse = true
    } else if (arg === '--include-zip') {
      options.includeZip = true
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--help' || arg === '-h') {
      options.help = true
    } else if (arg.startsWith('--arch=')) {
      options.arch = arg.slice('--arch='.length)
    } else {
      console.error(`[orca-ace] Unknown argument: ${arg}`)
      process.exit(2)
    }
  }
  if (!['arm64', 'x64'].includes(options.arch)) {
    console.error(`[orca-ace] Unsupported --arch=${options.arch}; use arm64 or x64.`)
    process.exit(2)
  }
  return options
}

function gitShortSha() {
  return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8'
  }).trim()
}

function buildSteps(pnpm, options) {
  return [
    [pnpm, ['run', options.withTypecheck ? 'build:desktop' : 'build:desktop:assets']],
    [pnpm, ['run', 'build:native']],
    [pnpm, ['run', 'ensure:electron-runtime']],
    [
      pnpm,
      [
        'exec',
        'electron-builder',
        '--config',
        'config/simooonn-electron-builder.config.cjs',
        '--mac',
        `--${options.arch}`,
        ...(options.dir ? ['--dir'] : [])
      ]
    ]
  ]
}

const options = parseArgs(process.argv.slice(2))
if (options.help) {
  console.log(HELP)
  process.exit(0)
}

const nodeMajor = Number(process.versions.node.split('.')[0])
if (nodeMajor !== REQUIRED_NODE_MAJOR) {
  console.warn(
    `[orca-ace] warning: Node ${process.versions.node} detected, this repo pins Node ${REQUIRED_NODE_MAJOR} (package.json engines). Run \`nvm use ${REQUIRED_NODE_MAJOR}\` first.`
  )
  if (!options.dryRun) {
    process.exit(1)
  }
}

if (!options.dryRun) {
  const missingInstalls = []
  if (!existsSync(path.join(repoRoot, 'node_modules'))) {
    missingInstalls.push('pnpm install --frozen-lockfile')
  }
  if (!existsSync(path.join(repoRoot, 'mobile', 'node_modules'))) {
    missingInstalls.push('(cd mobile && pnpm install --frozen-lockfile)')
  }
  if (missingInstalls.length > 0) {
    console.error('[orca-ace] Dependencies are missing. Run:')
    for (const command of missingInstalls) {
      console.error(`  ${command}`)
    }
    if (options.arch !== process.arch) {
      console.error(
        `  pnpm run install:release   # cross-arch (${options.arch}) packaging needs both architectures' optionalDeps`
      )
    }
    process.exit(1)
  }
}

const packageVersion = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version
const shortSha = gitShortSha()
const env = {
  ...process.env,
  ORCA_LOCAL_BUILD_VERSION: `${packageVersion}-ace.${Date.now()}.${shortSha}`,
  ORCA_BUILD_COMMIT: shortSha,
  ORCA_ACE_ARCH: options.arch
}
// Never let a polluted shell flip the wrapper build into an upstream release channel or Bun AOT bundle.
for (const key of [
  'ORCA_MAC_RELEASE',
  'ORCA_MAC_HOURLY',
  'ORCA_MAC_ADHOC',
  'ORCA_WIN_RELEASE',
  'ORCA_WIN_HOURLY',
  'ORCA_WIN_ADHOC',
  'ORCA_LINUX_RELEASE',
  'ORCA_LINUX_HOURLY',
  'ORCA_LINUX_ADHOC',
  'ORCA_BUNDLED_BUN_AOT_RUNTIME',
  'ORCA_REQUIRE_BUNDLED_BUN_AOT_RUNTIME',
  'ORCA_REQUIRE_ORCAD_TEMPLATE',
  'ORCA_HOURLY_MAC_DAEMON_RUNTIME',
  'ORCA_HOURLY_MAC_DAEMON_OUT',
  'ORCA_SIDEBAR_INPUTS',
  'ORCA_CHAT_APP_PLUGINS'
]) {
  delete env[key]
}
if (options.includeZip) {
  env.ORCA_ACE_INCLUDE_ZIP = '1'
} else {
  delete env.ORCA_ACE_INCLUDE_ZIP
}
if (!options.noReuse) {
  env.ORCA_REUSE_MACOS_NATIVE_HELPERS = '1'
  if (options.arch === process.arch) {
    env.ORCA_REUSE_PREPARED_NATIVE_RUNTIME = '1'
  }
}

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const steps = buildSteps(pnpm, options)
const exportedKeys = Object.keys(env).filter((key) => key.startsWith('ORCA_'))

if (options.dryRun) {
  console.log('[orca-ace] dry run — environment:')
  for (const key of exportedKeys) {
    console.log(`  ${key}=${env[key]}`)
  }
  console.log('[orca-ace] dry run — commands:')
  for (const [command, args] of steps) {
    console.log(`  ${command} ${args.join(' ')}`)
  }
  process.exit(0)
}

for (const [command, args] of steps) {
  console.log(`[orca-ace] $ ${command} ${args.join(' ')}`)
  const result = spawnSync(command, args, { cwd: repoRoot, env, stdio: 'inherit' })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

const appOutName = options.arch === 'x64' ? 'mac' : `mac-${options.arch}`
console.log(`[orca-ace] app: dist/${appOutName}/Orca-Ace.app`)
if (!options.dir) {
  console.log(`[orca-ace] dmg: dist/orca-ace-macos-${options.arch}.dmg`)
  if (options.includeZip) {
    console.log(`[orca-ace] zip: dist/orca-ace-macos-${options.arch}.zip`)
  }
}
console.log(
  '[orca-ace] ad-hoc signed: run `xattr -cr "/Applications/Orca-Ace.app"` before first launch.'
)
