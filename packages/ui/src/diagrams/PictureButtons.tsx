import { useContext, useState, type ReactElement } from 'react'

import { colors, fs, secondaryButtonStyle } from '../theme.js'
import { svgToPng } from './rasterize.js'
import { SaveFileContext } from './saveFile.js'

type Action = 'copy' | 'copySvg' | 'svg' | 'png'

/** Copy and save, for a picture in the chat: a chart or a diagram. Says it is working, then where the file went or why not. */
export function PictureButtons(props: { picture: { svg: string; width: number; height: number }; name: string }): ReactElement {
  const { svg, width, height } = props.picture
  const saveFile = useContext(SaveFileContext)
  const [busy, setBusy] = useState<Action | undefined>(undefined)
  const [note, setNote] = useState<{ text: string; error: boolean } | undefined>(undefined)

  const run = (action: Action, work: () => Promise<{ text: string; error?: boolean } | undefined>, otherwise: string): void => {
    setBusy(action)
    setNote(undefined)
    void work()
      .then(
        (done) => setNote(done === undefined ? undefined : { text: done.text, error: done.error === true }),
        () => setNote({ text: otherwise, error: true }),
      )
      .finally(() => setBusy(undefined))
  }
  const save = (kind: 'svg' | 'png'): void =>
    run(
      kind,
      async () => {
        const name = `${props.name}.${kind}`
        const outcome = await saveFile(name, kind === 'png' ? await svgToPng(svg, width, height) : new Blob([svg], { type: 'image/svg+xml' }))
        if (outcome.error !== undefined) return { text: outcome.error, error: true }
        if (outcome.path !== undefined) return { text: `Saved to ${outcome.path}` }
        return outcome.downloaded === true ? { text: `Downloaded ${name}` } : undefined
      },
      kind === 'png' ? 'Could not make a PNG here — use Save SVG, or copy it.' : 'Could not save it here — use Copy SVG.',
    )

  const button = (action: Action, label: string, working: string, title: string, onClick: () => void): ReactElement => (
    <button
      type="button"
      style={{ ...secondaryButtonStyle(), fontSize: fs(10), padding: '1px 6px' }}
      title={busy !== undefined ? 'Wait for the other one to finish' : title}
      disabled={busy !== undefined}
      onClick={onClick}
    >
      {busy === action ? working : label}
    </button>
  )

  return (
    <>
      <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
        {button('copy', 'Copy image', 'Copying…', 'Copy as a picture, to paste into Word, Outlook, Teams or a slide', () =>
          run(
            'copy',
            async () => {
              // The promise goes in, not the finished picture: a copy must start while the click is still being handled.
              await navigator.clipboard.write([new ClipboardItem({ 'image/png': svgToPng(svg, width, height) })])
              return { text: 'Copied as a picture.' }
            },
            'This window does not allow copying a picture — use Save PNG.',
          ),
        )}
        {button('copySvg', 'Copy SVG', 'Copying…', 'Copy the SVG markup, to paste into a document or an editor', () =>
          run(
            'copySvg',
            async () => {
              await navigator.clipboard.writeText(svg)
              return { text: 'Copied the SVG.' }
            },
            'This window does not allow copying — use Save SVG.',
          ),
        )}
        {button('svg', 'Save SVG', 'Saving…', 'Save as SVG — vector, so it stays sharp at any size', () => save('svg'))}
        {button('png', 'Save PNG', 'Saving…', 'Save as PNG, at twice the drawn size, for somewhere that cannot take an SVG', () => save('png'))}
      </div>
      {note !== undefined && (
        <div {...(note.error ? { role: 'alert' } : {})} style={{ color: note.error ? colors.error : colors.muted, fontSize: fs(11), marginTop: 4, overflowWrap: 'anywhere' }}>
          {note.text}
        </div>
      )}
    </>
  )
}
