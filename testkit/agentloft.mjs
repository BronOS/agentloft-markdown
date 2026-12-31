// The one place that says where agentloft is. The tests need a checkout of it: its test daemon and the helpers of its own tests, Playwright
// and the pinned Deno. It is `../agentloft`, or the folder AGENTLOFT names.
//
// Nothing of it is linked into this folder: agentloft takes no plugin that holds a link out of its own folder.

import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** This repository. */
export const PLUGIN = fileURLToPath(new URL('..', import.meta.url))
export const AGENTLOFT = resolve(PLUGIN, process.env.AGENTLOFT || '../agentloft')

if (!existsSync(join(AGENTLOFT, 'client/e2e/fixture.ts'))) {
  console.error(`No agentloft checkout at ${AGENTLOFT}. The tests need one: put it there, or name its folder in AGENTLOFT.`)
  process.exit(1)
}

/** The SDK as the daemon serves it at `/sdk/1/`: the newest release, or the one that is being made. */
const { versions } = JSON.parse(readFileSync(join(AGENTLOFT, 'sdk/releases/versions.json'), 'utf8'))
const newest = versions
  .map((v) => v.version ?? v)
  .filter((v) => /^1\.\d+\.\d+$/.test(v))
  .toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  .at(-1)
export const SDK = join(AGENTLOFT, 'sdk/releases', newest ?? '1.0.0-dev')

/** A module of agentloft's, by its path there. @param {string} path @returns {Promise<any>} */
export const load = (path) => {
  const file = join(AGENTLOFT, path)
  if (!existsSync(file)) {
    console.error(`${file} is missing. If it is in node_modules, run pnpm install in ${AGENTLOFT}.`)
    process.exit(1)
  }
  return import(pathToFileURL(file).href)
}
