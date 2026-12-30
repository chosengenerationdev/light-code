import { HeaderAuthFields, type AuthHeaderInput } from './HeaderAuthFields.js'
import { WEB_CHAT_BASE_URL } from '@light-code/core/browser'
import type { TokenCommandInput } from '@light-code/core/browser'
import type { BrowseRequest } from './PathField.js'
import { TokenCommandFields } from './TokenCommandFields.js'
import {
  providerPresets,
  validateProviderForm,
  type ApigeeSummary,
  type CertSummary,
  type ConnectionTlsInput,
  type EndpointsInput,
  type FieldError,
  type ModelCapabilityInput,
  type ProfileInput,
  type TestConnectionStep,
  type WireFormat,
} from '@light-code/core/browser'
import { useEffect, useState, type ReactElement } from 'react'
import { Select } from '../Select.js'
import {
  colors,
  fieldErrorStyle,
  labelStyle,
  primaryButtonStyle,
  secondaryButtonStyle,
  textFieldStyle,
  fs,
} from '../theme.js'
import { AdvancedAuthSection, type AuthType } from './AdvancedAuthSection.js'
import { EndpointFields } from './EndpointFields.js'
import { ModelSelect } from './ModelSelect.js'
import { SecretField } from './SecretField.js'
import { TestConnectionPanel } from './TestConnectionPanel.js'

export interface ProviderFormValues {
  id?: string
  label: string
  wireFormat: WireFormat
  baseUrl: string
  model: string
  authType: AuthType
  hasApiKey: boolean
  /** The configured token command, so the form can render and round-trip it. */
  tokenCommand?: TokenCommandInput | undefined
  authHeaders?: AuthHeaderInput[] | undefined
  /** Set when the key comes from the environment. The variable's name, not its value. */
  apiKeyEnvVar?: string | undefined
  hasClientSecret: boolean
  hasCertPassphrase: boolean
  apigee?: ApigeeSummary
  endpoints?: EndpointsInput
  certs?: CertSummary
  modelCapabilities?: ModelCapabilityInput
  /** Corrections for every model the user corrected on this profile, by model id. */
  modelOverrides?: Record<string, ModelCapabilityInput>
  connectionTls?: ConnectionTlsInput
  thinking?: { level: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'; style?: 'effort' | 'qwen' }
}

export interface ProviderFormProps {
  initial: ProviderFormValues
  /** The shared browse dialog, keyed by purpose. Absent where the host has no picker (§19). */
  onBrowse?: ((request: BrowseRequest) => void) | undefined
  pickedPath?: { purpose: string; path: string } | undefined
  onSave: (input: ProfileInput) => void
  /** New, or saved unfinished before: it may be saved with things still missing. */
  mayBeUnfinished?: boolean
  /** Why the last save was refused. */
  problem?: string | undefined
  onCancel: () => void
  /** Ask the host to fetch the catalogue for the profile as currently typed. */
  onRequestModels: (input: ProfileInput) => void
  onTestConnection: (input: ProfileInput) => void
  /** GitHub Copilot can be reached through VS Code here, so its preset is offered. */
  hostModels?: boolean
  models: string[]
  modelsWarning?: string
  modelsLoading: boolean
  testRunning: boolean
  testResult?: { ok: boolean; steps: TestConnectionStep[] }
}

export function ProviderForm(props: ProviderFormProps): ReactElement {
  const [label, setLabel] = useState(props.initial.label)
  const [wireFormat, setWireFormat] = useState<WireFormat>(props.initial.wireFormat)
  const [baseUrl, setBaseUrl] = useState(props.initial.baseUrl)
  const [model, setModel] = useState(props.initial.model)
  const [apiKey, setApiKey] = useState('')
  /*
   * Seeded from the profile rather than started empty: a command is not a secret, so unlike the
   * API key the form *can* be shown what is configured — and a form that cannot see the current
   * value can only replace it.
   */
  const [authHeaders, setAuthHeaders] = useState<AuthHeaderInput[]>(
    props.initial.authHeaders ?? [{ name: '', valueRef: '' }],
  )
  const [tokenCommand, setTokenCommand] = useState<TokenCommandInput>(
    props.initial.tokenCommand ?? { command: ['python', ''] },
  )
  const [authType, setAuthType] = useState<AuthType>(props.initial.authType)
  const [apigee, setApigee] = useState<ApigeeSummary>(props.initial.apigee ?? {})
  const [clientSecret, setClientSecret] = useState('')
  const [endpoints, setEndpoints] = useState<EndpointsInput>(props.initial.endpoints ?? {})
  const [certs, setCerts] = useState<CertSummary>(props.initial.certs ?? {})
  const [certPassphrase, setCertPassphrase] = useState('')
  /*
   * Image support and the other corrections are per model, not per provider (asked for: "some models under same
   * providers may not support images"). Changing the model shows that model's own; saving keeps every model's.
   */
  const [perModel, setPerModel] = useState<Record<string, ModelCapabilityInput>>(() => ({
    ...(props.initial.modelOverrides ?? {}),
    ...(props.initial.modelCapabilities !== undefined ? { [props.initial.model]: props.initial.modelCapabilities } : {}),
  }))
  const capabilities: ModelCapabilityInput = perModel[model.trim()] ?? {}
  const setCapabilities = (next: ModelCapabilityInput): void => setPerModel((previous) => ({ ...previous, [model.trim()]: next }))
  const overridesToSave = Object.fromEntries(Object.entries(perModel).filter(([id, value]) => id.length > 0 && Object.values(value).some((v) => v !== undefined)))
  /*
   * Thinking, and which parameter carries it.
   *
   * Empty level means send nothing at all, which is what every request did before the setting
   * existed and the only value that cannot break a gateway nobody has tested against.
   */
  const [thinkingLevel, setThinkingLevel] = useState<string>(props.initial.thinking?.level ?? '')
  /*
   * 'auto' sends no style, so the model family's own switch is used (GLM and Qwen: enable_thinking, Kimi: thinking,
   * others: reasoning_effort). It used to default to 'effort', which vLLM ignores for GLM, Kimi and Qwen.
   */
  const [thinkingStyle, setThinkingStyle] = useState<'auto' | 'effort' | 'qwen'>(
    props.initial.thinking === undefined ? 'auto' : (props.initial.thinking.style ?? 'auto'),
  )
  const [connectionTls, setConnectionTls] = useState<ConnectionTlsInput>(
    props.initial.connectionTls ?? {},
  )
  const [errors, setErrors] = useState<FieldError[]>([])
  /** Prevents a re-fetch every time focus leaves the URL field without it having changed. */
  const [lastFetchedUrl, setLastFetchedUrl] = useState<string | undefined>(undefined)

  const errorFor = (path: string): string | undefined =>
    errors.find((e) => e.path === path)?.message

  /*
   * A Copilot profile is a model chosen from what VS Code offers and nothing else: no URL to type, no key,
   * no certificates - VS Code signs the request. The fields that would mean nothing are not shown.
   */
  const copilot = wireFormat === 'vscode-lm'
  const presets = providerPresets.filter(
    (preset) => preset.wireFormat !== 'vscode-lm' || props.hostModels === true || copilot,
  )

  const applyPreset = (presetId: string): void => {
    const preset = providerPresets.find((p) => p.id === presetId)
    if (preset === undefined) return
    setWireFormat(preset.wireFormat)
    setBaseUrl(preset.baseUrl)
    if (label.trim().length === 0) setLabel(preset.label)
    if (preset.wireFormat === 'vscode-lm') {
      setAuthType('none')
      // The list is the whole choice here, so it is fetched straight away rather than on a blur.
      props.onRequestModels({
        ...currentInput(),
        wireFormat: preset.wireFormat,
        baseUrl: preset.baseUrl,
        authType: 'none',
      })
    } else if (wireFormat === 'vscode-lm') {
      setAuthType('apiKey')
    }
  }

  /**
   * The form's current state as a `ProfileInput`. Used for Save, Refresh Models, and Test
   * Connection alike, so all three see exactly the same configuration — testing something
   * other than what would be saved is the one thing that would make the button useless.
   */
  const currentInput = (): ProfileInput => ({
    ...(props.initial.id !== undefined ? { id: props.initial.id } : {}),
    label,
    wireFormat,
    baseUrl,
    model,
    authType,
    apiKey,
    ...(authType === 'tokenCommand' ? { tokenCommand } : {}),
    ...(authType === 'header' ? { authHeaders } : {}),
    ...(authType === 'apigeeMtls' ? { apigee, clientSecret, certs, certPassphrase } : {}),
    ...(Object.values(capabilities).some((v) => v !== undefined) ? { modelCapabilities: capabilities } : {}),
    ...(Object.keys(overridesToSave).length > 0 ? { modelOverrides: overridesToSave } : {}),
    ...(thinkingLevel === ''
      ? {}
      : {
          thinking: {
            level: thinkingLevel as 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max',
            // Only consulted for the OpenAI wire format; the others spell it unambiguously, and
            // storing a style against them would be a setting that reads as if it did something.
            ...(wireFormat === 'openai' && thinkingStyle !== 'auto' ? { style: thinkingStyle } : {}),
          },
        }),
    ...(Object.values(endpoints).some((value) => value !== undefined && value !== '') ? { endpoints } : {}),
    // Every field, not only the two this form shows: a certificate the assistant set would otherwise be dropped.
    ...(Object.values(connectionTls).some((value) => value !== undefined)
      ? { connectionTls }
      : {}),
  })

  /**
   * Fetches the catalogue once the base URL looks usable, so the list is simply there
   * rather than behind a button nobody knows to press.
   *
   * Fires on **blur, not on every keystroke**, and only for a URL that actually parses.
   * That matters: the request carries the API key, and firing mid-typing would send it to
   * whatever prefix happened to be in the field at the time.
   */
  const maybeAutoFetchModels = (): void => {
    const url = baseUrl.trim()
    // Keyed on the key too: a list that failed for a mistyped key is fetched again once it is corrected.
    const fetchKey = `${url}|${apiKey.trim()}|${endpoints.modelsUrl?.trim() ?? ''}|${endpoints.modelsList ?? ''}|${endpoints.modelId ?? ''}`
    if (fetchKey === lastFetchedUrl || url.length === 0) return
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return
    } catch {
      return
    }
    // A profile with no credential yet would just 401; wait until there is one to send.
    const hasCredential: boolean =
      authType === 'none' ||
      apiKey.trim().length > 0 ||
      props.initial.hasApiKey ||
      authType === 'apigeeMtls' ||
      // A named header with a value is a credential, even though no key box was filled in.
      (authType === 'header' &&
        authHeaders.some(
          (header) => header.name.trim().length > 0 && header.valueRef.trim().length > 0,
        )) ||
      // A script that has been named is a credential, even though nothing was typed into a key box.
      (authType === 'tokenCommand' &&
        tokenCommand.command.filter((part: string) => part.trim().length > 0).length > 0)
    if (!hasCredential) return

    setLastFetchedUrl(fetchKey)
    props.onRequestModels(currentInput())
  }

  /*
   * The list is loaded by itself - when the form opens on a profile that already has an address and a credential, when
   * a preset fills the address in, and after the address or key is changed and left alone for a moment - so the
   * dropdown is there without a Refresh (asked for: "why cant we directly show the drop down"). Refresh stays, for a
   * gateway whose list changed.
   */
  useEffect(() => {
    const timer = setTimeout(maybeAutoFetchModels, 700)
    return () => clearTimeout(timer)
  }, [baseUrl, apiKey, authType, wireFormat, endpoints.modelsUrl, endpoints.modelsList, endpoints.modelId])

  const submit = (): void => {
    const fieldErrors = validateProviderForm({ label, wireFormat, baseUrl, model })
    setErrors(fieldErrors)
    if (fieldErrors.length > 0) return
    props.onSave(currentInput())
  }

  return (
    <div style={{ padding: 12, overflowY: 'auto' }}>
      <h3 style={{ margin: '0 0 12px', color: colors.foreground }}>
        {props.initial.id === undefined ? 'Add Provider' : 'Edit Provider'}
      </h3>

      <div style={{ marginBottom: 12 }}>
        <label htmlFor="lc-preset" style={labelStyle()}>
          Preset
        </label>
        <Select
          id="lc-preset"
          // Deliberately never shows a selection: applying a preset fills the fields below,
          // and leaving it stuck on the last one would imply the form still tracks it.
          value=""
          placeholder="Choose a preset…"
          onChange={applyPreset}
          style={{ width: '100%' }}
          options={presets.map((preset) => ({ value: preset.id, label: preset.label }))}
        />
      </div>

      <div style={{ marginBottom: 12 }}>
        <label htmlFor="lc-label" style={labelStyle()}>
          Label
        </label>
        <input
          id="lc-label"
          type="text"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          style={textFieldStyle()}
        />
        {errorFor('label') !== undefined && (
          <span style={fieldErrorStyle()}>{errorFor('label')}</span>
        )}
      </div>

      {copilot && baseUrl === WEB_CHAT_BASE_URL ? (
        <p style={{ color: colors.muted, fontSize: fs(11), lineHeight: 1.5, margin: '0 0 12px' }}>
          Your organisation's web chat, reached through your Chrome and signed in as you. Its address, its model and how long to wait are in
          Settings → Agents → Web chat, with a test. Everything a chat works with is sent to it at every step.
        </p>
      ) : copilot ? (
        <p style={{ color: colors.muted, fontSize: fs(11), lineHeight: 1.5, margin: '0 0 12px' }}>
          GitHub Copilot as it is signed in to in VS Code. VS Code makes every request with
          Copilot's own sign-in, so there is no key or address to enter, and requests count against
          your Copilot plan. The first one asks in VS Code whether Light Code may use Copilot. In
          Fire Code and the Light Code host, a VS Code window with the Light Code extension has to
          be open.
        </p>
      ) : (
        <div style={{ marginBottom: 12 }}>
          <label htmlFor="lc-base-url" style={labelStyle()}>
            Base URL
          </label>
          <input
            id="lc-base-url"
            type="text"
            value={baseUrl}
            placeholder="https://api.openai.com/v1"
            onChange={(event) => setBaseUrl(event.target.value)}
            onBlur={maybeAutoFetchModels}
            style={textFieldStyle()}
          />
          {errorFor('baseUrl') !== undefined && (
            <span style={fieldErrorStyle()}>{errorFor('baseUrl')}</span>
          )}
        </div>
      )}

      <ModelSelect
        value={model}
        onChange={setModel}
        models={props.models}
        {...(props.modelsWarning !== undefined ? { warning: props.modelsWarning } : {})}
        loading={props.modelsLoading}
        onRefresh={() => props.onRequestModels(currentInput())}
        {...(errorFor('model') !== undefined ? { error: errorFor('model') } : {})}
        capabilities={capabilities}
        onCapabilitiesChange={setCapabilities}
        wireFormat={wireFormat}
      />

      {/*
        How hard this model thinks.

        This lived in config and nowhere else for a release - the mechanism was complete and
        unreachable, which from the outside is the same as not having it. The `style` half is why
        it had to surface: "OpenAI-compatible" is not one thing, and the two spellings are not
        interchangeable. Sending the wrong one is a 400 on every request.
      */}
      {!copilot && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 }}>
          <label style={labelStyle()}>Thinking</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 150, flex: 1 }}>
              <Select
                compact
                ariaLabel="Thinking level"
                value={thinkingLevel}
                onChange={setThinkingLevel}
                options={[
                  { value: '', label: 'Send nothing (default)' },
                  { value: 'off', label: 'Off' },
                  { value: 'low', label: 'Low' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'high', label: 'High' },
                ]}
              />
            </div>
            {wireFormat === 'openai' && thinkingLevel !== '' && (
              <div style={{ minWidth: 210, flex: 1 }}>
                <Select
                  compact
                  ariaLabel="Thinking parameter"
                  value={thinkingStyle}
                  onChange={(value) => setThinkingStyle(value as 'auto' | 'effort' | 'qwen')}
                  options={[
                    { value: 'auto', label: 'Automatic, by model' },
                    { value: 'effort', label: 'as reasoning_effort' },
                    { value: 'qwen', label: 'as enable_thinking (Qwen)' },
                  ]}
                />
              </div>
            )}
          </div>
          <span style={{ color: colors.muted, fontSize: fs(11), lineHeight: 1.5 }}>
            {thinkingLevel === ''
              ? 'Nothing is sent, which is how every profile behaved before this existed. Set it only against a gateway you know accepts it.'
              : wireFormat !== 'openai'
                ? 'This wire format spells thinking one way, so there is nothing to choose.'
                : thinkingStyle === 'auto'
                  ? 'Sent the way this model expects: enable_thinking for GLM and Qwen, thinking for Kimi, reasoning_effort for the rest.'
                  : thinkingStyle === 'effort'
                  ? 'Sends reasoning_effort. Right for OpenAI and most gateways fronting a reasoning model.'
                  : 'Sends chat_template_kwargs.enable_thinking, which vLLM and SGLang expose for Qwen3 and its relatives. On or off only \u2014 the level is not a depth dial here.'}
          </span>
        </div>
      )}

      {!copilot && authType === 'header' && (
        <HeaderAuthFields headers={authHeaders} onChange={setAuthHeaders} />
      )}

      {!copilot && authType === 'tokenCommand' && (
        <TokenCommandFields
          value={tokenCommand}
          onChange={setTokenCommand}
          {...(props.onBrowse === undefined ? {} : { onBrowse: props.onBrowse })}
          {...(props.pickedPath === undefined ? {} : { pickedPath: props.pickedPath })}
        />
      )}

      {!copilot && authType === 'apiKey' && (
        <div onBlur={maybeAutoFetchModels}>
          <SecretField
            id="lc-api-key"
            label="API key"
            hasValue={props.initial.hasApiKey}
            value={apiKey}
            onChange={setApiKey}
            {...(props.initial.apiKeyEnvVar === undefined
              ? {}
              : { envVar: props.initial.apiKeyEnvVar })}
          />
          {/*
            Said where the key is typed, because it is not discoverable anywhere else.

            A parent process that launches Light Code — a Streamlit app, a wrapper script — often
            already holds the credential, and the environment is the only thing it can hand a
            child. Without this the user pastes a token their own launcher already has, by hand,
            and it goes stale the moment it rotates.
          */}
          <span
            style={{
              display: 'block',
              color: colors.muted,
              fontSize: fs(11),
              marginTop: -10,
              marginBottom: 16,
            }}
          >
            Enter{' '}
            <code style={{ fontFamily: 'var(--lc-code-font-family, var(--vscode-editor-font-family, monospace))' }}>
              env:API_TOKEN
            </code>{' '}
            to read the key from that environment variable instead of storing it. It is read fresh
            on every request, and must be exported before Light Code starts &mdash; a child process
            cannot see a variable its parent set afterwards.
          </span>
        </div>
      )}

      {!copilot && (
        <AdvancedAuthSection
          authType={authType}
          onAuthTypeChange={setAuthType}
          apigee={apigee}
          onApigeeChange={setApigee}
          clientSecret={clientSecret}
          onClientSecretChange={setClientSecret}
          hasClientSecret={props.initial.hasClientSecret}
          certs={certs}
          onCertsChange={setCerts}
          certPassphrase={certPassphrase}
          onCertPassphraseChange={setCertPassphrase}
          hasCertPassphrase={props.initial.hasCertPassphrase}
          connectionTls={connectionTls}
          onConnectionTlsChange={setConnectionTls}
        />
      )}

      {!copilot && <EndpointFields value={endpoints} onChange={setEndpoints} wireFormat={wireFormat} />}

      <TestConnectionPanel
        running={props.testRunning}
        {...(props.testResult !== undefined ? { result: props.testResult } : { result: undefined })}
        onRun={() => props.onTestConnection(currentInput())}
      />

      {props.problem !== undefined && <div role="alert" style={{ ...fieldErrorStyle(), marginBottom: 8 }}>Not saved: {props.problem}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={primaryButtonStyle(false)} onClick={submit}>
          Save
        </button>
        {props.mayBeUnfinished === true && !copilot && (
          <button
            type="button"
            style={secondaryButtonStyle()}
            title="Keep what you have entered so far. You, or the assistant following your documentation, can finish it later."
            onClick={() => props.onSave({ ...currentInput(), unfinished: true })}
          >
            Save unfinished
          </button>
        )}
        <button type="button" style={secondaryButtonStyle()} onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}
