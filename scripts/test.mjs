#!/usr/bin/env node
// The plugin's tests, with the tools of the agentloft checkout (testkit/agentloft.mjs finds it):
//
//   node scripts/test.mjs              node, lint and types
//   node scripts/test.mjs node         one of them; also `lint`, `types`
//   node scripts/test.mjs page …       the page by itself, in Chromium and WebKit at once: test/page/
//   node scripts/test.mjs bytes …      every .md file of agentloft, shown in each mode: not a byte of it changes
//   node scripts/test.mjs e2e …        a real window on a daemon of its own: e2e/
//   node scripts/test.mjs pictures     draws card.png and takes screenshot.png again (e2e/pictures); look at them before a commit
//
// What follows `page`, `bytes` or `e2e` picks: a file's name, an engine (`chromium`, `webkit`), `-g "words of a test's name"`, or any other
// option of Playwright's:
//
//   node scripts/test.mjs e2e modes.spec.ts webkit -g "after a reconnect"

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { AGENTLOFT, PLUGIN, SDK } from '../testkit/agentloft.mjs'

const [what = 'all', ...more] = process.argv.slice(2)
const deno = join(AGENTLOFT, 'target/runtime/deno')
const modules = join(AGENTLOFT, 'client/node_modules')

function needs(file, how) {
  if (existsSync(file)) return
  console.error(`${file} is missing: ${how}, in ${AGENTLOFT}.`)
  process.exit(1)
}

function run(command, args, env = {}) {
  console.log(`> ${[command, ...args].join(' ')}`)
  const { status, error } = spawnSync(command, args, { cwd: PLUGIN, stdio: 'inherit', env: { ...process.env, ...env } })
  if (error) console.error(error.message)
  if (status !== 0) process.exit(status ?? 1)
}

/** A folder that is gone when this ends. */
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'markdown-'))
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function playwright(config, env) {
  const cli = join(modules, '@playwright/test/cli.js')
  needs(cli, 'run pnpm install')
  needs(join(AGENTLOFT, 'client/dist/theme/theme.css'), 'run pnpm -C client build')
  const args = more.map((a) => (a === 'chromium' || a === 'webkit' ? `--project=${a}` : a))
  run(process.execPath, [cli, 'test', '-c', config, ...args], env)
}

/** Checks one tsconfig against the checkout that was found, which need not be the `../agentloft` its file names. */
function types(folder, paths, options = {}) {
  const dir = scratch()
  const own = join(PLUGIN, folder, 'tsconfig.json')
  const include = JSON.parse(readFileSync(own, 'utf8').replace(/^\s*\/\/.*$/gm, '')).include.map((f) => join(PLUGIN, folder, f))
  const file = join(dir, 'tsconfig.json')
  writeFileSync(file, JSON.stringify({ extends: own, compilerOptions: { paths, ...options }, include }))
  run(process.execPath, [join(modules, 'typescript/bin/tsc'), '--noEmit', '-p', file])
}

const suites = {
  node: () => run(process.execPath, ['--import', './testkit/node.mjs', '--test', 'test/*.test.mjs']),
  lint: () => {
    needs(join(modules, 'oxlint'), 'run pnpm install')
    run(process.execPath, [join(modules, 'oxlint/bin/oxlint'), '--deny-warnings', 'view', 'test', 'e2e', 'testkit', 'scripts'])
    needs(deno, 'run scripts/fetch-deno')
    run(deno, ['lint', 'backend'])
  },
  types: () => {
    needs(join(modules, 'typescript'), 'run pnpm install')
    const view = [join(SDK, 'view.d.ts')]
    types('view', { '/sdk/1/view.js': view, '/sdk/1/real-view.js': view, '/sdk/1/editor.js': [join(SDK, 'editor.d.ts')] })
    types('e2e', {
      'agentloft/*': [join(AGENTLOFT, '*')],
      '@playwright/test': [join(modules, '@playwright/test')],
      '@axe-core/playwright': [join(modules, '@axe-core/playwright')],
    }, { typeRoots: [join(modules, '@types')] })
    needs(deno, 'run scripts/fetch-deno')
    const map = join(scratch(), 'import_map.json')
    writeFileSync(map, JSON.stringify({ imports: { 'agentloft:plugin': pathToFileURL(join(AGENTLOFT, 'sdk/src/plugin/index.ts')).href } }))
    run(deno, ['check', '--no-config', '--no-remote', '--no-npm', `--import-map=${map}`, 'backend/main.ts'])
  },
  page: () => playwright('testkit/page/playwright.config.mjs'),
  bytes: () => playwright('testkit/page/playwright.config.mjs', { PAGE_TESTS: 'bytes' }),
  pictures: () => {
    run(process.execPath, [join(AGENTLOFT, 'scripts/render-plugin-cards'), join(PLUGIN, 'e2e/pictures/card.svg'), join(PLUGIN, 'card.png')])
    suites.e2e('e2e/pictures')
  },
  e2e: (config = 'e2e') => {
    const bin = process.env.AGENTLOFT_BIN_DIR ?? join(AGENTLOFT, 'target/debug')
    for (const name of ['agentloft-daemon', 'aloft', 'stand-in-agent']) {
      needs(join(bin, name), 'run pnpm -C client build, then cargo build -p agentloft-daemon -p aloft -p stand-in-agent')
    }
    playwright(config)
  },
}

if (what === 'all') for (const name of ['node', 'lint', 'types']) suites[name]()
else if (suites[what]) suites[what]()
else {
  console.error(`No suite “${what}”: node, lint, types, page, bytes, e2e, pictures.`)
  process.exit(1)
}
