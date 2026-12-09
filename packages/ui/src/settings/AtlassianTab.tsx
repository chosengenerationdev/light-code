import {
  ATLASSIAN_PRODUCTS,
  type AtlassianProductId,
  type AtlassianProductInfo,
  type AtlassianProductStatus,
  type AtlassianSettingsView,
  type AutosysGatewaySecret,
  type AutosysGatewaySettings,
  type AutosysGatewayView,
  type Transport,
} from '@light-code/core/browser'
import { AutosysGatewaySection, gatewayDraftFrom } from './AutosysGateway.js'
import { useEffect, useState, type ReactElement } from 'react'

import { colors, labelStyle, primaryButtonStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { Panel } from './Panel.js'
import { TeamRepoPanel } from './TeamRepoPanel.js'
import { SecretInput } from './CredentialPicker.js'
import { disabledWhen } from '../disabledWhen.js'

/**
 * Confluence, Jira, Bitbucket and Jenkins: one panel each, from one component and the product table in
 * core, so the panel can never offer a default the host does not save.
 *
 * Each token is **write-only** (invariant 7). The field is always empty; the host only ever says
 * whether one is stored, and a blank field on save means "keep it". Removing it is its own button,
 * so saving a new default can never wipe the token on the way past.
 */

export interface AtlassianTabProps {
  /** Undefined until the host has answered; the panels then say they are loading. */
  products: Record<AtlassianProductId, AtlassianProductStatus> | undefined
  /** Bumped per product by the host after a successful save, so its button can say "Saved". */
  savedTicks: Partial<Record<AtlassianProductId, number>>
  tests: Partial<Record<AtlassianProductId, { ok: boolean; detail: string; diagnostics?: string }>>
  testing: Partial<Record<AtlassianProductId, boolean>>
  onSave: (
    product: AtlassianProductId,
    settings: AtlassianSettingsView,
    token: string | undefined,
    gateway?: GatewaySave | undefined,
  ) => void
  onClearToken: (product: AtlassianProductId) => void
  onTest: (product: AtlassianProductId) => void
  onClearGatewaySecret?: (which: AutosysGatewaySecret) => void
  /** For the team repository panel, which talks to the host itself. Absent in tests that do not need it. */
  transport?: Transport | undefined
}

/** The AutoSys gateway fields, sent with the panel's one Save. Secrets blank mean "keep". */
export interface GatewaySave {
  settings: AutosysGatewaySettings
  clientSecret?: string | undefined
  passphrase?: string | undefined
  basicValue?: string | undefined
}

export function AtlassianTab(props: AtlassianTabProps): ReactElement {
  return (
    <div>
      <p style={{ color: colors.muted, fontSize: fs(12), margin: '0 0 12px' }}>
        Confluence, Jira and Bitbucket (Data Center and Server), Jenkins and AutoSys, each with your own
        credential. Everything the assistant writes, and every build it starts, is shown to you first and
        happens as you. A site stays off, and is never contacted, until you switch it on.
      </p>
      {ATLASSIAN_PRODUCTS.map((info) => {
        const status = props.products?.[info.id]
        if (status === undefined) {
          return (
            <Panel key={info.id} id={`atlassian.${info.id}`} title={info.label} summary="Loading…">
              <span style={{ color: colors.muted, fontSize: fs(12) }}>Loading…</span>
            </Panel>
          )
        }
        return (
          <AtlassianSection
            key={info.id}
            info={info}
            settings={status.settings}
            hasToken={status.hasToken}
            gateway={status.gateway}
            onClearGatewaySecret={props.onClearGatewaySecret}
            savedTick={props.savedTicks[info.id] ?? 0}
            test={props.tests[info.id]}
            testing={props.testing[info.id] === true}
            onSave={(settings, token, gateway) => props.onSave(info.id, settings, token, gateway)}
            onClearToken={() => props.onClearToken(info.id)}
            onTest={() => props.onTest(info.id)}
          />
        )
      })}
      {/* The team's repository for skills and tools rides the Bitbucket connection above. */}
      {props.transport !== undefined && <TeamRepoPanel transport={props.transport} />}
    </div>
  )
}

export interface AtlassianSectionProps {
  info: AtlassianProductInfo
  settings: AtlassianSettingsView
  hasToken: boolean
  savedTick: number
  test: { ok: boolean; detail: string; diagnostics?: string } | undefined
  testing: boolean
  onSave: (settings: AtlassianSettingsView, token: string | undefined, gateway?: GatewaySave | undefined) => void
  onClearToken: () => void
  onTest: () => void
  /** AutoSys only. */
  gateway?: AutosysGatewayView | undefined
  onClearGatewaySecret?: ((which: AutosysGatewaySecret) => void) | undefined
}

const hintStyle = { display: 'block', color: colors.muted, fontSize: fs(11), margin: '4px 0 10px' } as const

export function AtlassianSection(props: AtlassianSectionProps): ReactElement {
  const { info } = props
  const [draft, setDraft] = useState<AtlassianSettingsView>(props.settings)
  const [token, setToken] = useState('')
  const [saved, setSaved] = useState(false)
  const savedKey = JSON.stringify(props.settings)
  // Resynced by value, so an unrelated message from the host does not discard a half-typed field.
  useEffect(() => setDraft(JSON.parse(savedKey) as AtlassianSettingsView), [savedKey])
  /*
   * The gateway's fields live here, not in their own section, so the panel's one Save carries
   * them. Resynced by value like the rest.
   */
  const gatewayKey = props.gateway === undefined ? '' : JSON.stringify(gatewayDraftFrom(props.gateway))
  const [gatewayDraft, setGatewayDraft] = useState<AutosysGatewaySettings | undefined>(
    props.gateway === undefined ? undefined : gatewayDraftFrom(props.gateway),
  )
  const [clientSecret, setClientSecret] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [basicValue, setBasicValue] = useState('')
  useEffect(() => setGatewayDraft(gatewayKey === '' ? undefined : (JSON.parse(gatewayKey) as AutosysGatewaySettings)), [gatewayKey])

  useEffect(() => {
    if (props.savedTick > 0) {
      setSaved(true)
      setToken('')
      setClientSecret('')
      setPassphrase('')
      setBasicValue('')
    }
  }, [props.savedTick])

  const gatewayDirty =
    gatewayDraft !== undefined && (JSON.stringify(gatewayDraft) !== gatewayKey || clientSecret.length > 0 || passphrase.length > 0 || basicValue.trim().length > 0)
  const dirty = JSON.stringify(draft) !== savedKey || token.trim().length > 0 || gatewayDirty
  const set = (change: Partial<AtlassianSettingsView>): void => {
    setSaved(false)
    setDraft({ ...draft, ...change })
  }
  const id = (field: string): string => `lc-${info.id}-${field}`

  // Through a gateway the password is not used; what has to be stored is the client secret.
  const viaGateway = props.gateway?.enabled === true
  // Bitbucket with git's own sign-in: no token to store.
  const viaGit = info.id === 'bitbucket' && props.settings.useGitCredentials === true
  const credentialStored = viaGateway ? props.gateway?.hasClientSecret === true : viaGit || props.hasToken
  const summary = !props.settings.enabled
    ? 'Off'
    : props.settings.baseUrl.length === 0
      ? 'No site set'
      : credentialStored
        ? `${props.settings.baseUrl}${viaGateway ? ' (via gateway)' : viaGit ? " (git's sign-in)" : ''}`
        : viaGateway
          ? 'No consumer secret stored'
          : `No ${info.tokenLabel.toLowerCase()} stored`

  // Test runs against what is saved, so it says precisely what is missing from that.
  const testBlocked: string | undefined = dirty
    ? 'Save your changes first — Test connection uses the saved settings.'
    : props.settings.baseUrl.length === 0
      ? 'Save the site address first.'
      : viaGateway
        ? props.gateway?.hasClientSecret !== true
          ? 'Enter the gateway consumer secret and save.'
          : props.gateway.sendBasic &&
              props.gateway.hasBasicValue !== true &&
              (!props.hasToken || (props.settings.defaults['username'] ?? '').trim().length === 0)
            ? 'Enter the AutoSys username and password, or paste the sign-in header value, and save — the gateway is set to pass a sign-in on.'
            : undefined
        : props.hasToken || viaGit
          ? undefined
          : props.gateway !== undefined
            ? 'Enter the password and save — or, for the API gateway, tick "Sign in through the gateway" below and save.'
            : `Enter the ${info.tokenLabel.toLowerCase()} and save.`

  // Called, not rendered as <DefaultField />: a component defined in a render remounts on every keystroke.
  const defaultField = (field: (typeof info.defaults)[number]): ReactElement => (
    <div key={field.key}>
      <label htmlFor={id(field.key)} style={labelStyle()}>
        {field.label}
        {field.signIn !== 'required' && <span style={{ color: colors.muted, fontWeight: 400 }}> (optional)</span>}
      </label>
      <input
        id={id(field.key)}
        type="text"
        value={draft.defaults[field.key] ?? ''}
        spellCheck={false}
        placeholder={field.placeholder}
        onChange={(event) => set({ defaults: { ...draft.defaults, [field.key]: event.target.value } })}
        style={textFieldStyle()}
      />
      <span style={hintStyle}>{field.hint}</span>
    </div>
  )

  return (
    <Panel id={`atlassian.${info.id}`} title={info.label} summary={summary}>
      <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 10px' }}>
        Lets the assistant {info.does}.
      </p>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, cursor: 'pointer' }}>
        <input type="checkbox" checked={draft.enabled} onChange={(event) => set({ enabled: event.target.checked })} />
        <span>Let the assistant use {info.label}</span>
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={draft.readOnly === true}
          onChange={(event) => set({ readOnly: event.target.checked })}
        />
        <span>My access is read-only</span>
      </label>
      <span style={{ ...hintStyle, marginTop: 0 }}>
        The assistant then gets only the tools that read {info.label} - the ones that change something are left out - and is
        told the access is read-only, so it explains what someone with access would need to do instead of trying.
      </span>

      <label htmlFor={id('url')} style={labelStyle()}>
        Site address
      </label>
      <input
        id={id('url')}
        type="text"
        value={draft.baseUrl}
        spellCheck={false}
        placeholder={info.sitePlaceholder}
        onChange={(event) => set({ baseUrl: event.target.value })}
        style={textFieldStyle()}
      />
      <span style={hintStyle}>The address you open {info.label} at, including any path after the host name.</span>

      {viaGateway && (
        <span style={hintStyle}>
          {props.gateway?.sendBasic === true
            ? props.gateway.hasBasicValue === true
              ? 'Signing in through the API gateway below. The token is got with the consumer key and secret; your saved sign-in header value goes with each AutoSys call, so the username and password here are not used.'
              : 'Signing in through the API gateway below. The token is got with the consumer key and secret; this username and password go with each AutoSys call.'
            : 'Signing in through the API gateway below — the username and password are not used.'}
        </span>
      )}
      {info.defaults.filter((field) => field.signIn !== undefined).map(defaultField)}
      {info.id === 'bitbucket' && (
        <>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '6px 0 4px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={draft.useGitCredentials === true}
              onChange={(event) => set({ useGitCredentials: event.target.checked })}
            />
            <span>Use git's sign-in instead of a token</span>
          </label>
          <span style={{ ...hintStyle, marginTop: 0 }}>
            The access you already use for git push and fetch to this site (Git Credential Manager, the Windows credential
            store), read from git when needed - never stored here, never shown. Push or fetch once with git if nothing is
            saved yet; no sign-in window is opened from here.
          </span>
        </>
      )}
      <label htmlFor={id('token')} style={labelStyle()}>
        {info.tokenLabel}
      </label>
      <SecretInput
        id={id('token')}
        value={token}
        placeholder={props.hasToken ? 'Stored — leave blank to keep it' : `Enter the ${info.tokenLabel.toLowerCase()}`}
        onChange={(value) => {
          setSaved(false)
          setToken(value)
        }}
      />
      <span style={hintStyle}>
        {info.tokenHint}
      </span>

      {info.defaults.filter((field) => field.signIn === undefined).map(defaultField)}

      <label htmlFor={id('ca')} style={labelStyle()}>
        CA certificate file <span style={{ color: colors.muted, fontWeight: 400 }}>(optional)</span>
      </label>
      <input
        id={id('ca')}
        type="text"
        value={draft.caFile}
        spellCheck={false}
        placeholder="Only if the site uses a certificate Settings → Network does not already trust"
        onChange={(event) => set({ caFile: event.target.value })}
        style={textFieldStyle()}
      />

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '10px 0 4px', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={!draft.rejectUnauthorized}
          onChange={(event) => set({ rejectUnauthorized: !event.target.checked })}
        />
        <span>Skip certificate verification</span>
      </label>
      {!draft.rejectUnauthorized && (
        <span role="alert" style={{ display: 'block', color: colors.error, fontSize: fs(11), marginBottom: 6 }}>
          Anything between you and the site could read and change the traffic — including your
          token — without you knowing. Use the CA certificate field instead if you can.
        </span>
      )}

      {props.gateway !== undefined && gatewayDraft !== undefined && props.onClearGatewaySecret !== undefined && (
        <AutosysGatewaySection
          draft={gatewayDraft}
          onChange={(change) => {
            setSaved(false)
            setGatewayDraft({ ...gatewayDraft, ...change })
          }}
          secret={clientSecret}
          onSecret={(value) => {
            setSaved(false)
            setClientSecret(value)
          }}
          passphrase={passphrase}
          onPassphrase={(value) => {
            setSaved(false)
            setPassphrase(value)
          }}
          hasClientSecret={props.gateway.hasClientSecret}
          hasPassphrase={props.gateway.hasPassphrase}
          basicValue={basicValue}
          onBasicValue={(value) => {
            setSaved(false)
            setBasicValue(value)
          }}
          hasBasicValue={props.gateway.hasBasicValue === true}
          onClearSecret={props.onClearGatewaySecret}
        />
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          type="button"
          style={primaryButtonStyle(!dirty)}
          {...disabledWhen([!dirty, 'Nothing has changed since the last save.'])}
          onClick={() =>
            props.onSave(
              draft,
              token.trim().length > 0 ? token.trim() : undefined,
              gatewayDirty && gatewayDraft !== undefined
                ? {
                    settings: gatewayDraft,
                    ...(clientSecret.trim().length > 0 ? { clientSecret: clientSecret.trim() } : {}),
                    ...(passphrase.length > 0 ? { passphrase } : {}),
                    ...(basicValue.trim().length > 0 ? { basicValue: basicValue.trim() } : {}),
                  }
                : undefined,
            )
          }
        >
          {saved && !dirty ? 'Saved' : 'Save'}
        </button>
        <button
          type="button"
          style={secondaryButtonStyle()}
          disabled={props.testing || testBlocked !== undefined}
          title={testBlocked ?? 'Checks the address, the certificate and the credential, and says who it connects as'}
          onClick={props.onTest}
        >
          {props.testing ? 'Testing…' : 'Test connection'}
        </button>
        {props.hasToken && (
          <button type="button" style={secondaryButtonStyle()} onClick={props.onClearToken}>
            Remove {info.tokenLabel.toLowerCase()}
          </button>
        )}
      </div>
      {/*
        Said on the page, not only in the tooltip: "save the token first" when the problem is an
        unticked gateway or an unsaved form sent somebody round in circles.
      */}
      {testBlocked !== undefined && !props.testing && (
        <span style={{ display: 'block', marginTop: 6, fontSize: fs(11), color: colors.muted }}>{testBlocked}</span>
      )}
      {props.test !== undefined && (
        <span
          role="status"
          style={{ display: 'block', marginTop: 8, fontSize: fs(12), color: props.test.ok ? colors.accent : colors.error }}
        >
          {props.test.ok ? '✓ ' : '✗ '}
          {props.test.detail}
        </span>
      )}
      {props.test?.diagnostics !== undefined && <TestDetails text={props.test.diagnostics} failed={!props.test.ok} />}
    </Panel>
  )
}

/**
 * Every request Test connection made and what came back - address, status, headers, the start of the
 * body - credentials masked host-side (`platform/httpTrace.ts`). Asked for after a 403 seen in Postman
 * showed here as a different sentence: the sentence is a reading of the failure; this is what it was
 * read from, and what to send whoever runs the service. Open by default when the test failed.
 */
function TestDetails(props: { text: string; failed: boolean }): ReactElement {
  const [copied, setCopied] = useState(false)
  return (
    <details open={props.failed} style={{ marginTop: 6 }}>
      <summary style={{ cursor: 'pointer', fontSize: fs(12) }}>Details - every request and what came back</summary>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '6px 0' }}>
        <button
          type="button"
          style={secondaryButtonStyle()}
          onClick={() => {
            void navigator.clipboard?.writeText(props.text).then(
              () => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              },
              () => setCopied(false),
            )
          }}
        >
          {copied ? 'Copied' : 'Copy details'}
        </button>
        <span style={{ color: colors.muted, fontSize: fs(11) }}>Passwords, tokens and secrets are masked.</span>
      </div>
      <pre
        style={{
          margin: 0,
          padding: 8,
          maxHeight: 360,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          fontSize: fs(11),
          fontFamily: 'var(--lc-code-font-family, var(--vscode-editor-font-family, monospace))',
          background: colors.inputBackground,
          border: `1px solid ${colors.border}`,
          borderRadius: 4,
        }}
      >
        {props.text}
      </pre>
    </details>
  )
}
