// The page does all that is seen (`view/`). Here is the one thing that it cannot keep itself: whether the properties at the top of a file
// are folded. It is one answer for every Markdown file, until the person folds or unfolds them again.
import { definePlugin } from 'agentloft:plugin'

/** Where it is kept. */
const FOLDED = 'properties.folded'

export default definePlugin({
  activate(ctx) {
    ctx.views.onMessage('doc', async (message, at) => {
      const { folded } = (message ?? {}) as { folded?: unknown }
      // A guest looks at the person's window and sets nothing in it.
      if (typeof folded === 'boolean' && at.from.principal.kind === 'owner') await ctx.storage.app.set(FOLDED, folded)
      return { folded: (await ctx.storage.app.get(FOLDED))?.value === true }
    })
  },
})
