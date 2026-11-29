#!/usr/bin/env node
// Idempotently disable upstream GitHub Actions workflows on the personal fork
// so scheduled/dispatch pipelines from the upstream repo cannot fire there.
// Workflows on the keep list (the fork's own files) are left active.
import { execFileSync } from 'node:child_process'

const DEFAULT_REPO = 'Simooonn/orca'
const DEFAULT_KEEP = ['.github/workflows/simooonn-upstream-watch.yml']

const HELP = `Usage: node config/scripts/simooonn/disable-upstream-workflows.mjs [options]

Options:
  --repo=<owner/name>  Target repository (default: ${DEFAULT_REPO})
  --keep=<path>        Workflow path to keep active; repeatable.
                       Always kept: ${DEFAULT_KEEP.join(', ')}
  --dry-run            List what would be disabled without changing anything
  --help               Show this message
`

function parseArgs(argv) {
  const options = { dryRun: false, help: false, keep: [...DEFAULT_KEEP], repo: DEFAULT_REPO }
  for (const arg of argv) {
    if (arg.startsWith('--repo=')) {
      options.repo = arg.slice('--repo='.length)
    } else if (arg.startsWith('--keep=')) {
      options.keep.push(arg.slice('--keep='.length))
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--help' || arg === '-h') {
      options.help = true
    } else {
      console.error(`[orca-ace] Unknown argument: ${arg}`)
      process.exit(2)
    }
  }
  return options
}

function validateRepo(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    console.error(`[orca-ace] Invalid --repo=${repo}; expected the owner/name format.`)
    process.exit(2)
  }
  if (repo.toLowerCase() === 'stablyai/orca') {
    console.error(
      '[orca-ace] Refusing to touch stablyai/orca: this tool must never disable upstream workflows.'
    )
    process.exit(2)
  }
}

function normalizeKeepPaths(keep) {
  return keep.map((entry) => {
    if (entry.includes('/')) {
      return entry
    }
    const completed = `.github/workflows/${entry}`
    console.log(`[orca-ace] --keep "${entry}" has no path separator; assuming ${completed}`)
    return completed
  })
}

function gh(args) {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  } catch (error) {
    if (error.code === 'ENOENT') {
      console.error('[orca-ace] GitHub CLI `gh` not found; install it and run `gh auth login`.')
    } else {
      console.error(`[orca-ace] gh ${args.join(' ')} failed: ${error.message}`)
    }
    process.exit(1)
  }
}

function listActiveWorkflows(repo) {
  const output = gh([
    'api',
    `repos/${repo}/actions/workflows?per_page=100`,
    '--paginate',
    '--jq',
    '.workflows[] | select(.state == "active") | [.id, .path, .name] | @tsv'
  ])
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id, workflowPath, ...nameParts] = line.split('\t')
      return { id, name: nameParts.join('\t'), path: workflowPath }
    })
}

const options = parseArgs(process.argv.slice(2))
if (options.help) {
  console.log(HELP)
  process.exit(0)
}
validateRepo(options.repo)
const keepPaths = normalizeKeepPaths(options.keep)

const active = listActiveWorkflows(options.repo)
const targets = active.filter((workflow) => !keepPaths.includes(workflow.path))
const kept = active.filter((workflow) => keepPaths.includes(workflow.path))

if (kept.length > 0) {
  console.log('[orca-ace] kept active:')
  for (const workflow of kept) {
    console.log(`  ${workflow.path} (${workflow.name})`)
  }
}
if (targets.length === 0) {
  console.log('[orca-ace] nothing to disable; all active workflows are on the keep list.')
  process.exit(0)
}

console.log(
  `[orca-ace] ${options.dryRun ? 'would disable' : 'disabling'} ${targets.length} workflow(s) in ${options.repo}:`
)
for (const workflow of targets) {
  console.log(`  ${workflow.id}\t${workflow.path}\t${workflow.name}`)
}
if (options.dryRun) {
  process.exit(0)
}
const failures = []
for (const workflow of targets) {
  try {
    execFileSync('gh', ['workflow', 'disable', workflow.id, '-R', options.repo], {
      stdio: 'inherit'
    })
  } catch (error) {
    failures.push({ workflow, message: error.message })
  }
}
const succeeded = targets.length - failures.length
console.log(`[orca-ace] disabled ${succeeded}/${targets.length} workflow(s).`)
if (failures.length > 0) {
  console.error('[orca-ace] failed to disable:')
  for (const failure of failures) {
    console.error(`  ${failure.workflow.path} (${failure.workflow.name}): ${failure.message}`)
  }
  process.exit(1)
}
console.log(
  '[orca-ace] done. Re-run any time; already-disabled workflows are skipped automatically.'
)
