// Orca-Ace personal build: wraps the upstream electron-builder config so the
// high-churn upstream file is never edited. Override surface: identity,
// protocol, publish target, single-arch mac targets, and a post-pack patch
// that repoints the bundled CLI launcher at the renamed executable.
const { chmodSync, readFileSync, statSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const base = require('./electron-builder.config.cjs')

const ACE_PRODUCT_NAME = 'Orca-Ace'
const arch = process.env.ORCA_ACE_ARCH || process.arch
const macTargetNames = ['dmg']
if (process.env.ORCA_ACE_INCLUDE_ZIP === '1') {
  macTargetNames.push('zip')
}

const CLI_ELECTRON_LINE = 'ELECTRON="$CONTENTS/MacOS/Orca"'
const CLI_AOT_CANDIDATES_LINE =
  'AOT_CANDIDATES+=("$HOME/Library/Application Support/Orca" "$HOME/Library/Application Support/orca")'

function buildDefaultUserDataBlock(productFilename) {
  return [
    `ELECTRON="$CONTENTS/MacOS/${productFilename}"`,
    'if [ -z "${ORCA_USER_DATA_PATH:-}" ] && [ -n "${HOME:-}" ]; then',
    '\t_orca_ace_has_user_data_flag=0',
    '\tif [ "$#" -gt 0 ]; then',
    '\t\tfor _orca_ace_arg in "$@"; do',
    '\t\t\tcase "$_orca_ace_arg" in',
    '\t\t\t\t--) break ;;',
    '\t\t\t\t--user-data-dir|--user-data-dir=*) _orca_ace_has_user_data_flag=1; break ;;',
    '\t\t\tesac',
    '\t\tdone',
    '\tfi',
    '\tif [ "$_orca_ace_has_user_data_flag" -eq 0 ]; then',
    `\t\texport ORCA_USER_DATA_PATH="$HOME/Library/Application Support/${productFilename}"`,
    '\tfi',
    '\tunset _orca_ace_has_user_data_flag _orca_ace_arg',
    'fi',
    'export ORCA_DISABLE_BUN_AOT_RUNTIME=1'
  ].join('\n')
}

function repointCliLauncher(cliPath, productFilename) {
  const content = readFileSync(cliPath, 'utf8')
  const replacements = [
    [CLI_ELECTRON_LINE, buildDefaultUserDataBlock(productFilename)],
    [
      CLI_AOT_CANDIDATES_LINE,
      `AOT_CANDIDATES+=("$HOME/Library/Application Support/${productFilename}")`
    ]
  ]
  let patched = content
  for (const [target, replacement] of replacements) {
    if (!patched.includes(target)) {
      if (productFilename !== 'Orca') {
        throw new Error(`[orca-ace] CLI launcher patch failed: "${target}" not found in ${cliPath}`)
      }
      continue
    }
    patched = patched.replace(target, replacement)
  }
  if (patched === content) {
    return
  }
  const mode = statSync(cliPath).mode & 0o777
  writeFileSync(cliPath, patched)
  // writeFileSync ignores the mode option for existing files on POSIX; set it explicitly.
  chmodSync(cliPath, mode | 0o755)
}

module.exports = {
  ...base,
  appId: 'com.simooonn.orca',
  productName: ACE_PRODUCT_NAME,
  protocols: [{ name: ACE_PRODUCT_NAME, schemes: ['orca-ace'] }],
  publish: [{ provider: 'github', owner: 'Simooonn', repo: 'orca' }],
  extraMetadata: {
    ...base.extraMetadata,
    // Electron reads productName from the packaged package.json at millisecond
    // zero, before any runtime rename, so app.getName() and the userData
    // directory resolve to Orca-Ace from the very first access on every OS.
    productName: ACE_PRODUCT_NAME,
    orcaFork: {
      id: 'simooonn',
      appName: ACE_PRODUCT_NAME,
      appUserModelId: 'com.simooonn.orca',
      updaterMode: 'disabled'
    }
  },
  mac: {
    ...base.mac,
    // Keep both zip and dmg mac artifacts aligned with build-mac.mjs output names.
    artifactName: 'orca-ace-macos-${arch}.${ext}',
    target: macTargetNames.map((name) => ({ target: name, arch: [arch] }))
  },
  dmg: {
    ...base.dmg,
    artifactName: 'orca-ace-macos-${arch}.${ext}'
  },
  afterPack: async (context) => {
    await base.afterPack?.(context)
    if (context.electronPlatformName !== 'darwin') {
      return
    }
    const productFilename = context.packager.appInfo.productFilename
    repointCliLauncher(
      join(context.appOutDir, `${productFilename}.app`, 'Contents', 'Resources', 'bin', 'orca'),
      productFilename
    )
  }
}
