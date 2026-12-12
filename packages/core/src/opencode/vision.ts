/**
 * Whether the OpenCode model a picture is about to go to can see it (reported: "i tried to paste an image for a model
 * which dont understand image, and it is not utilizing vision model setup, in fire opencode web interface").
 *
 * Our own profiles know (capabilities, and the per-model Images box). OpenCode's catalogue knows for the models it
 * publishes, and its "no" counts for any; but it assumes "yes" for every model written in a settings file, so for those
 * our model table is asked instead. `undefined` when nobody knows: the picture then goes as OpenCode sends it.
 */
export interface OpenCodeVisionInput {
  /** The model name the web page shows; it may not be the session's model yet. */
  shown?: string
  current?: { providerID: string; modelID: string }
  models: readonly { providerID: string; modelID: string; name: string; images?: boolean; listed: boolean }[]
  ours: (providerID: string, modelID: string) => boolean | undefined
  table: (modelID: string) => boolean | undefined
}

export function openCodeModelSees(input: OpenCodeVisionInput): boolean | undefined {
  const shown = input.shown?.trim()
  const named = shown === undefined || shown.length === 0 ? [] : input.models.filter((m) => m.name === shown || m.modelID === shown)
  const isCurrent = (m: { providerID: string; modelID: string }): boolean => m.providerID === input.current?.providerID && m.modelID === input.current.modelID
  // One name in two providers: the session's own if it is one of them, else all of them, and a "no" from any decides.
  const candidates =
    named.length > 0
      ? named.some(isCurrent)
        ? named.filter(isCurrent)
        : named
      : input.current !== undefined
        ? [input.models.find(isCurrent) ?? { ...input.current, listed: false }]
        : []
  const answers = candidates.map((m: { providerID: string; modelID: string; images?: boolean; listed: boolean }): boolean | undefined => {
    const own = input.ours(m.providerID, m.modelID)
    if (own !== undefined) return own
    if (m.images === false) return false
    return m.listed ? m.images : input.table(m.modelID)
  })
  return answers.includes(false) ? false : answers.includes(true) ? true : undefined
}
