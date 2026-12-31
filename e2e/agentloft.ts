// What the specs take from the agentloft checkout (testkit/agentloft.mjs finds it).

import { load } from '../testkit/agentloft.mjs'

type Fixture = typeof import('agentloft/client/e2e/fixture.ts')
type Pages = typeof import('agentloft/client/e2e/pages.ts')
type Goals = typeof import('agentloft/client/e2e/goals/helpers.ts') &
  typeof import('agentloft/client/e2e/goals/layout-helpers.ts') &
  typeof import('agentloft/client/e2e/goals/files-helpers.ts') &
  typeof import('agentloft/client/e2e/goals/plugin-helpers.ts')

export type { Daemon } from 'agentloft/client/e2e/fixture.ts'
export type { FileInfo, PluginInfo, ProjectId } from 'agentloft/sdk/src/protocol.gen.ts'
export type { Client } from 'agentloft/sdk/src/client.ts'
export type { BrowserContext, FrameLocator, Locator, Page, WebSocketRoute } from '@playwright/test'

const goals = (name: string) => load(`client/e2e/goals/${name}.ts`) as Promise<Goals>

export const { default: AxeBuilder }: typeof import('@axe-core/playwright') =
  await load('client/node_modules/@axe-core/playwright/dist/index.mjs')
export const { startDaemon }: Fixture = await load('client/e2e/fixture.ts')
export const { ctrlKeysEverywhere, ownSettings, paneOf, signIn }: Pages = await load('client/e2e/pages.ts')
export const { expect, test } = await goals('helpers')
export const { freshProject, mark, open, topTab } = await goals('layout-helpers')
export const { said, shown, text } = await goals('files-helpers')
export const { linkAndApprove } = await goals('plugin-helpers')
