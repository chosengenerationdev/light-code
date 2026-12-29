import type { EndpointsInput, WireFormat } from '@light-code/core/browser'
import { type ReactElement } from 'react'

import { colors, labelStyle, textFieldStyle, fs } from '../theme.js'

export interface EndpointFieldsProps {
  value: EndpointsInput
  onChange: (value: EndpointsInput) => void
  wireFormat: WireFormat
}

/** Where a gateway serves its model list and its chat, when that is not the usual path on the base URL. */
export function EndpointFields(props: EndpointFieldsProps): ReactElement {
  const row = (key: 'modelsUrl' | 'modelsList' | 'modelId' | 'chatUrl', label: string, placeholder: string, hint?: string): ReactElement => (
    <div style={{ marginBottom: 10 }}>
      <label htmlFor={`lc-endpoint-${key}`} style={labelStyle()}>
        {label}
      </label>
      <input
        id={`lc-endpoint-${key}`}
        type="text"
        spellCheck={false}
        value={props.value[key] ?? ''}
        placeholder={placeholder}
        onChange={(event) => props.onChange({ ...props.value, [key]: event.target.value === '' ? undefined : event.target.value })}
        style={textFieldStyle()}
      />
      {hint !== undefined && <span style={{ color: colors.muted, fontSize: fs(11), display: 'block', marginTop: 2 }}>{hint}</span>}
    </div>
  )
  const extra = props.value.extraBody
  return (
    <div style={{ marginBottom: 12, paddingTop: 12, borderTop: `1px solid ${colors.border}` }}>
      <strong style={{ fontSize: fs(12), color: colors.foreground }}>Addresses</strong>
      <p style={{ color: colors.muted, fontSize: fs(11), margin: '4px 0 8px' }}>
        Leave empty for the usual ones on the base URL. Give a whole address, or a path starting with / that is added to the
        base URL. The assistant can fill these in from your gateway&apos;s documentation: give it the page and ask it to set
        this provider up.
      </p>
      {row('modelsUrl', 'Model list address', '(base URL)/models')}
      {props.wireFormat !== 'gemini' && row('chatUrl', 'Chat address', props.wireFormat === 'anthropic' ? '(base URL)/messages' : '(base URL)/chat/completions', '{model} is replaced by the model name.')}
      {row('modelsList', 'Where the list is in the answer', 'data', 'Only if the models are not found, e.g. result.items')}
      {row('modelId', "Field with the model's name", 'id', 'Only if the names are wrong, e.g. deployment')}
      {extra !== undefined && (
        <p style={{ color: colors.muted, fontSize: fs(11), margin: 0 }}>
          Also sent with every chat: <code>{JSON.stringify(extra)}</code>{' '}
          <button
            type="button"
            onClick={() => props.onChange({ ...props.value, extraBody: undefined })}
            style={{ background: 'transparent', border: 'none', color: colors.foreground, textDecoration: 'underline', cursor: 'pointer', fontSize: fs(11), padding: 0 }}
          >
            Remove
          </button>
        </p>
      )}
      {props.value.source !== undefined && <p style={{ color: colors.muted, fontSize: fs(11), margin: '4px 0 0' }}>Set up from: {props.value.source}</p>}
    </div>
  )
}
