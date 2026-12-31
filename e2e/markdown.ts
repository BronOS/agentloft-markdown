// The plugin in a real window, on throwaway data: what each spec of it starts from.

import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PLUGIN } from '../testkit/agentloft.mjs'
import type { Daemon, FileInfo, FrameLocator, Page, PluginInfo } from './agentloft.ts'
import { ctrlKeysEverywhere, expect, freshProject, linkAndApprove, paneOf, shown, signIn, startDaemon, text } from './agentloft.ts'

/** One daemon for a spec file, with the plugin linked to it. */
export class Loft {
  #plugin: PluginInfo | null = null
  #projects = 0
  readonly daemon: Daemon
  private constructor(daemon: Daemon) {
    this.daemon = daemon
  }

  /** None of the plugins that agentloft brings: nobody else opens a file, or stands beside it. The app's keys are Ctrl's. */
  static async start(): Promise<Loft> {
    const daemon = await startDaemon({ plugins: {} })
    ctrlKeysEverywhere(daemon)
    return new Loft(daemon)
  }
  stop = () => this.daemon.stop()

  /** A project of its own with these files, the plugin on in it, and the window signed in. */
  async project(page: Page, files: Record<string, string | Uint8Array>) {
    const { daemon } = this
    const owner = await daemon.owner()
    const name = `harbor-${++this.#projects}`
    const { project: id } = await freshProject(daemon, owner, name, 1)
    const folder = join(daemon.home, name)
    for (const [path, what] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true })
      writeFileSync(join(folder, path), what)
    }
    if (this.#plugin) await owner.call('plugin.enable', { plugin: this.#plugin.id, project: id, on: true })
    else {
      // A copy: what a daemon runs is never this folder itself.
      const dir = join(daemon.home, 'plugins/bronos.markdown')
      for (const part of ['plugin.json', 'backend', 'view']) cpSync(join(PLUGIN, part), join(dir, part), { recursive: true })
      this.#plugin = await linkAndApprove(daemon, dir, [id])
    }
    await signIn(page, daemon)
    return {
      id,
      owner,
      folder,
      /** What is on the disk. */
      disk: (path: string) => readFileSync(join(folder, path), 'utf8'),
      /** As an agent does. */
      write: (path: string, text: string) => writeFileSync(join(folder, path), text),
      /** Opens a file in this window and waits for its text. `keep: false` is the preview tab, which the next one takes over. */
      open: async (path: string, more: { keep?: boolean; place?: 'tab' | 'overlay' } = {}): Promise<FileInfo> => {
        const file = paneOf(await owner.call('files.open', { project: id, path, keep: true, ...more }))
        // The next file of a preview tab has the address of the one before it: loaded anew, the window would show no more than that.
        const at = `${daemon.url}/p/${id}/f/${file.id}`
        if (more.place !== 'overlay' && page.url() !== at) await page.goto(at)
        await expect(text(page)).toHaveAccessibleName(`${path.split('/').at(-1)}: text`)
        return file
      },
    }
  }
}

/** A button of the plugin's page in front. */
export const button = (page: Page, name: string) => shown(page).getByRole('button', { name, exact: true })

export const alone = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** A click on a link as a hand makes it, by the mouse alone and as long as a hand's: WebKit tells the window of no shorter one, which then asks. */
export async function click(page: Page, words: string, where: FrameLocator = shown(page)) {
  const at = where.locator('.md-link', { hasText: words }).first()
  await expect(at).toBeVisible()
  const box = (await at.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await alone(70)
  await page.mouse.up()
  // Who looks into the page right after makes one more act of it.
  await alone(300)
}
