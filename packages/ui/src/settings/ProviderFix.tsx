import type { ProfileSummary, Transport, UiToHostMessage } from '@light-code/core/browser'
import { useState, type ReactElement } from 'react'

import { colors, fs, primaryButtonStyle, secondaryButtonStyle, textFieldStyle } from '../theme.js'

/** What the assistant is asked. The person reads it in the message box and sends it. */
export function providerFixRequest(profile: ProfileSummary, documentation: string): string {
  const doc = documentation.trim()
  return [
    `${profile.missing !== undefined ? 'Finish setting up' : 'Fix'} my model provider "${profile.label}" (Settings → Providers) so that it works.`,
    doc === '' ? 'Find our documentation for it in Confluence if you can search it; otherwise ask me for the page.' : `Follow this documentation - read it first:\n${doc}`,
    'Start with test_provider_setup to see what I have entered and what the server answers. Keep what I entered, and change only what is missing or what the documentation or the server shows is wrong, with setup_provider. Then test again, and carry on until the sign-in, the model list and a chat all work, or tell me exactly what is left for me to do.',
  ].join('\n\n')
}

/** Settings → Providers: hand a provider that is unfinished or does not work to the assistant, with the documentation to follow. */
export function ProviderFix(props: { transport: Transport; profile: ProfileSummary; usedByChat: boolean }): ReactElement {
  const [open, setOpen] = useState(false)
  const [documentation, setDocumentation] = useState('')
  const verb = props.profile.missing !== undefined ? 'Finish' : 'Fix'
  if (!open)
    return (
      <button type="button" style={{ ...secondaryButtonStyle(), marginTop: 8 }} onClick={() => setOpen(true)}>
        {verb} with the assistant…
      </button>
    )
  return (
    <div style={{ marginTop: 8 }}>
      <textarea
        aria-label="Documentation to follow"
        value={documentation}
        rows={3}
        placeholder="The wiki page's title or address, or paste its text"
        onChange={(event) => setDocumentation(event.target.value)}
        style={{ ...textFieldStyle(), resize: 'vertical' }}
      />
      <div style={{ color: colors.muted, fontSize: fs(11), lineHeight: 1.5, margin: '4px 0 6px' }}>
        {props.usedByChat
          ? 'Your chats use this provider. If it cannot answer, choose another one under the message box first (This chat only keeps that to one chat).'
          : 'The assistant works on it with the model your chat uses now.'}{' '}
        You approve each change, and type any key or secret into a password box it never sees.
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button
          type="button"
          style={primaryButtonStyle(false)}
          onClick={() => {
            props.transport.post({ type: 'askInChat', text: providerFixRequest(props.profile, documentation) } satisfies UiToHostMessage)
            setOpen(false)
          }}
        >
          Put it in the chat
        </button>
        <button type="button" style={secondaryButtonStyle()} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  )
}
