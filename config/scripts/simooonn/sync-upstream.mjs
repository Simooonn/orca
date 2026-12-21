#!/usr/bin/env node
// One-shot upstream sync for the Orca-Ace fork: fast-forward local main from
// origin, merge upstream/main (never --ff-only), merge main into the custom
// branch, then disable newly imported upstream workflows.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const disableScript = path.join(repoRoot, 'config/scripts/simooonn/disable-upstream-workflows.mjs')
const UPSTREAM_URL = 'git@github.com:stablyai/orca.git'
const LOCKFILES = ['pnpm-lock.yaml', 'mobile/pnpm-lock.yaml']

const HELP = `Usage: node config/scripts/simooonn/sync-upstream.mjs [options]

Options:
  --dry-run        Print the command sequence and how far behind each branch is
  --no-push        Merge locally; do not push main or the custom branch
  --no-disable     Skip the trailing disable-upstream-workflows.mjs run
  --branch=<name>  Custom branch to update (default: release)
  --help, -h       Show this message
`

function parseArgs(argv) {
  const options = { branch: 'release', dryRun: false, help: false, noDisable: false, noPush: false }
  for (const arg of argv) {
    if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--no-push') {
      options.noPush = true
    } else if (arg === '--no-disable') {
      options.noDisable = true
    } else if (arg === '--help' || arg === '-h') {
      options.help = true
    } else if (arg.startsWith('--branch=')) {
      options.branch = arg.slice('--branch='.length)
    } else {
      console.error(`[orca-ace] Unknown argument: ${arg}`)
      process.exit(2)
    }
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(options.branch)) {
    console.error(`[orca-ace] Invalid --branch=${options.branch}`)
    process.exit(2)
  }
  return options
}

function git(args, { allowFail = false } = {}) {
  try {
    return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch (error) {
    if (allowFail) {
      return null
    }
    console.error(`[orca-ace] git ${args.join(' ')} failed:\n${error.stderr || error.message}`)
    process.exit(1)
  }
}

function run(args) {
  console.log(`[orca-ace] $ git ${args.join(' ')}`)
  execFileSync('git', args, { cwd: repoRoot, stdio: 'inherit' })
}

function refExists(ref) {
  return git(['rev-parse', '--verify', '-q', ref], { allowFail: true }) !== null
}

function plan(options) {
  const behind = (ref) => `rev-list --count ${ref}..upstream/main (now ${countBehind(ref)})`
  const pushMain = options.noPush ? [] : ['push origin main']
  const pushBranch = options.noPush ? [] : [`push origin ${options.branch}`]
  const disable = options.noDisable ? [] : [`${process.execPath} ${disableScript}`]
  return [
    "config remote.upstream.fetch '+refs/heads/main:refs/remotes/upstream/main'",
    'config remote.upstream.tagOpt --no-tags',
    'fetch upstream main --no-tags --prune',
    'fetch origin --prune',
    `behind main: ${behind('main')}`,
    `behind ${options.branch}: ${behind(options.branch)}`,
    'checkout main',
    'pull --ff-only origin main',
    'merge --no-edit upstream/main',
    ...pushMain,
    `checkout ${options.branch}`,
    `pull --ff-only origin ${options.branch}  # when that remote ref exists`,
    'merge --no-edit main',
    ...pushBranch,
    ...disable
  ]
}

function countBehind(ref) {
  if (!refExists('refs/remotes/upstream/main')) {
    return 'unknown (run fetches upstream/main first)'
  }
  return countBetween(ref, 'upstream/main')
}

function countBetween(base, head) {
  return git(['rev-list', '--count', `${base}..${head}`])
}

function conflictedFiles() {
  return git(['diff', '--name-only', '--diff-filter=U']).split('\n').filter(Boolean)
}

function stopForConflicts(where, lines) {
  const files = conflictedFiles()
  if (files.length === 0) {
    console.error(
      `[orca-ace] Merge into ${where} failed without conflict markers (e.g. untracked files would be overwritten). See the git output above.`
    )
    console.error(
      '[orca-ace] 合并失败但未产生冲突标记（如未跟踪文件冲突等），请查看上方 git 输出。'
    )
    process.exit(1)
  }
  console.error(`[orca-ace] Merge into ${where} conflicts; not aborted:`)
  for (const file of files) {
    console.error(`  ${file}`)
  }
  console.error('[orca-ace] Resolve (or hand to an AI), then:')
  for (const line of lines) {
    console.error(`  ${line}`)
  }
  process.exit(2)
}

function assertSafeToWrite() {
  const pending = ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD'].filter(refExists)
  if (pending.length > 0) {
    console.error(`[orca-ace] ${pending.join(', ')} is in progress. Finish or abort it first.`)
    process.exit(1)
  }
  const dirty = git(['status', '--porcelain', '--untracked-files=no'])
  if (dirty) {
    console.error('[orca-ace] Uncommitted tracked changes. Commit or stash first:')
    console.error(dirty)
    process.exit(1)
  }
}

function assertRefs(branch) {
  const remotes = new Set(git(['remote']).split('\n').filter(Boolean))
  if (!remotes.has('upstream')) {
    console.error(
      `[orca-ace] No upstream remote. Add it, then re-run:\n  git remote add upstream ${UPSTREAM_URL}`
    )
    process.exit(1)
  }
  for (const ref of ['main', branch]) {
    if (!refExists(`refs/heads/${ref}`)) {
      console.error(`[orca-ace] Local branch ${ref} does not exist.`)
      process.exit(1)
    }
  }
}

const options = parseArgs(process.argv.slice(2))
if (options.help) {
  console.log(HELP)
  process.exit(0)
}
assertRefs(options.branch)
const oldBranchSha = git(['rev-parse', options.branch])

if (options.dryRun) {
  console.log('[orca-ace] dry run — would run:')
  for (const line of plan(options)) {
    console.log(`  ${line}`)
  }
  process.exit(0)
}

assertSafeToWrite()
run(['config', 'remote.upstream.fetch', '+refs/heads/main:refs/remotes/upstream/main'])
run(['config', 'remote.upstream.tagOpt', '--no-tags'])
run(['fetch', 'upstream', 'main', '--no-tags', '--prune'])
run(['fetch', 'origin', '--prune'])
if (!refExists('refs/remotes/upstream/main')) {
  console.error('[orca-ace] upstream/main missing after fetch. Check the remote URL.')
  process.exit(1)
}
const mainBehind = countBehind('main')
const branchBehind = countBehind(options.branch)
const mainBehindOrigin = countBetween('main', 'origin/main')
const branchBehindMain = countBetween(options.branch, 'main')
const originBranchRef = `refs/remotes/origin/${options.branch}`
const hasOriginBranch = refExists(originBranchRef)
const branchBehindOrigin = hasOriginBranch
  ? countBetween(options.branch, `origin/${options.branch}`)
  : '0'
const mainUnpushed = countBetween('origin/main', 'main')
const branchUnpushed = hasOriginBranch ? countBetween(originBranchRef, options.branch) : null
console.log(
  `[orca-ace] upstream/main leads main by ${mainBehind}, ${options.branch} by ${branchBehind}.`
)
console.log(
  `[orca-ace] origin/main leads main by ${mainBehindOrigin}, origin/${options.branch} leads ${options.branch} by ${hasOriginBranch ? branchBehindOrigin : 'no remote ref'}, main leads ${options.branch} by ${branchBehindMain}; unpushed: main ${mainUnpushed}, ${options.branch} ${branchUnpushed ?? 'no remote ref'}.`
)
const upToDate =
  mainBehind === '0' &&
  branchBehind === '0' &&
  mainBehindOrigin === '0' &&
  branchBehindOrigin === '0' &&
  branchBehindMain === '0' &&
  (options.noPush || (mainUnpushed === '0' && branchUnpushed === '0'))
if (upToDate) {
  console.log('[orca-ace] 已是最新')
  if (!options.noDisable) {
    execFileSync(process.execPath, [disableScript], { stdio: 'inherit' })
  }
  process.exit(0)
}

run(['checkout', 'main'])
run(['pull', '--ff-only', 'origin', 'main'])
try {
  run(['merge', '--no-edit', 'upstream/main'])
} catch {
  stopForConflicts(
    'main',
    'git add . && git commit --no-edit && node config/scripts/simooonn/sync-upstream.mjs'.split(
      ' && '
    )
  )
}
if (!options.noPush) {
  run(['push', 'origin', 'main'])
}

run(['checkout', options.branch])
if (refExists(`refs/remotes/origin/${options.branch}`)) {
  run(['pull', '--ff-only', 'origin', options.branch])
}
try {
  run(['merge', '--no-edit', 'main'])
} catch {
  const finish = `git add . && git commit --no-edit && git push origin ${options.branch} && node config/scripts/simooonn/disable-upstream-workflows.mjs`
  stopForConflicts(options.branch, finish.split(' && '))
}
if (!options.noPush) {
  run(['push', 'origin', options.branch])
}
if (!options.noDisable) {
  execFileSync(process.execPath, [disableScript], { stdio: 'inherit' })
}

const changed = git(['diff', '--name-only', `${oldBranchSha}..HEAD`]).split('\n')
const locks = LOCKFILES.filter((file) => changed.includes(file))
if (locks.length > 0) {
  console.log(`[orca-ace] 依赖锁文件已更新 (${locks.join(', ')})。打包前请运行:`)
  console.log('  pnpm install --frozen-lockfile && pnpm -C mobile install --frozen-lockfile')
}
console.log('[orca-ace] sync complete.')
