import type { BrowseRequest } from './PathField.js'
import type { HostToUiMessage, ProfileInput, ProfileSummary, TestConnectionStep, Transport } from '@light-code/core/browser'
import { useEffect, useState, type ReactElement } from 'react'
import { CheckIcon, CopyIcon, EditIcon, TrashIcon } from '../icons.js'
import { badgeStyle, colors, fontFamily, iconButtonStyle, primaryButtonStyle, secondaryButtonStyle, fs } from '../theme.js'
import { ProviderForm, type ProviderFormValues } from './ProviderForm.js'
import { ConfigShare, type ShareSectionView } from './ConfigShare.js'
import { ScopeBadge } from './ScopeBadge.js'
import { Panel } from './Panel.js'
import { ProviderFix } from './ProviderFix.js'
import { OpenCodeImport } from './OpenCodeImport.js'

export interface ProvidersTabProps {
  /** For the OpenCode import, which asks and answers for itself. */
  transport?: Transport | undefined
  /** The shared browse dialog, for the token-script field. Absent where there is no picker. */
  onBrowse?: ((request: BrowseRequest) => void) | undefined
  pickedPath?: { purpose: string; path: string } | undefined
  profiles: ProfileSummary[]
  /** Providers saved unfinished: listed with what they need, and used by nothing. */
  drafts?: ProfileSummary[] | undefined
  /** The assistant can set providers up here (not on a shared server). */
  agentCanFix?: boolean | undefined
  activeProfileId: string | undefined
  /** GitHub Copilot can be reached through VS Code here, so its preset is offered. */
  hostModels?: boolean
  onSave: (input: ProfileInput) => void
  onDuplicate: (id: string) => void
  onDelete: (id: string) => void
  /**
   * Profiles the administrator provides. Usable, not editable.
   *
   * A shared server strips these from anything written to a user's file, so an Edit that appeared
   * to work would be discarded on save — the change would simply not be there next time. Offering
   * the control at all would be the lie.
   */
  sharedProfileIds?: readonly string[]
  onSetActive: (id: string) => void
  onExport: () => void
  onImport: () => void
  /**
   * The chooser's contents, once the host has answered.
   *
   * Held by the caller rather than here so it survives this tab being unmounted - and
   * because it arrives as a message, which is the caller's business.
   */
  share?:
    | {
        direction: 'export' | 'import'
        sections: ShareSectionView[]
        selected: string[]
        path?: string
        error?: string
      }
    | undefined
  onConfirmShare?: ((selected: string[], seatProviders: Record<string, string>) => void) | undefined
  /** What happened to the last export or import file, where the page saved or read it. */
  shareNote?: string | undefined
  onCancelShare?: (() => void) | undefined
  onRequestModels: (input: ProfileInput) => void
  onTestConnection: (input: ProfileInput) => void
  /** Results live here rather than in the form so they survive a re-render of the list. */
  models: string[]
  modelsWarning?: string
  modelsLoading: boolean
  testRunning: boolean
  testResult?: { ok: boolean; steps: TestConnectionStep[] }
  /** Clears stale model/test results when a different profile is opened. */
  onEditingChange: () => void
}

type EditingState = { mode: 'closed' } | { mode: 'create' } | { mode: 'edit'; profile: ProfileSummary }

export function ProvidersTab(props: ProvidersTabProps): ReactElement {
  const [editing, setEditing] = useState<EditingState>({ mode: 'closed' })

  /* The form stays open until the host has saved, so a refusal costs nothing that was typed. */
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (!saving) return undefined
    return props.transport?.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'profileSaveProblem') {
        setProblem(message.message)
        setSaving(false)
      } else if (message.type === 'profiles') {
        setSaving(false)
        setEditing({ mode: 'closed' })
      }
    })
  }, [saving, props.transport])

  const open = (next: EditingState): void => {
    props.onEditingChange()
    setProblem(undefined)
    setEditing(next)
  }

  if (editing.mode !== 'closed') {
    const initial: ProviderFormValues =
      editing.mode === 'edit'
        ? {
            id: editing.profile.id,
            label: editing.profile.label,
            wireFormat: editing.profile.wireFormat,
            baseUrl: editing.profile.baseUrl,
            model: editing.profile.model,
            authType: editing.profile.authType,
            hasApiKey: editing.profile.hasApiKey,
            ...(editing.profile.authHeaders === undefined
              ? {}
              : { authHeaders: editing.profile.authHeaders }),
            ...(editing.profile.tokenCommand === undefined
              ? {}
              : { tokenCommand: editing.profile.tokenCommand }),
            ...(editing.profile.apiKeyEnvVar === undefined
              ? {}
              : { apiKeyEnvVar: editing.profile.apiKeyEnvVar }),
            hasClientSecret: editing.profile.hasClientSecret,
            hasCertPassphrase: editing.profile.hasCertPassphrase,
            ...(editing.profile.apigee !== undefined ? { apigee: editing.profile.apigee } : {}),
            ...(editing.profile.certs !== undefined ? { certs: editing.profile.certs } : {}),
            ...(editing.profile.modelCapabilities !== undefined
              ? { modelCapabilities: editing.profile.modelCapabilities }
              : {}),
            ...(editing.profile.modelOverrides !== undefined ? { modelOverrides: editing.profile.modelOverrides } : {}),
            ...(editing.profile.endpoints !== undefined ? { endpoints: editing.profile.endpoints } : {}),
            ...(editing.profile.thinking !== undefined ? { thinking: { level: editing.profile.thinking.level, ...(editing.profile.thinking.style !== undefined ? { style: editing.profile.thinking.style } : {}) } } : {}),
            ...(editing.profile.connectionTls !== undefined ? { connectionTls: editing.profile.connectionTls } : {}),
          }
        : {
            label: '',
            wireFormat: 'openai' as const,
            baseUrl: '',
            model: '',
            // API key is the default because it is what almost every provider needs; mTLS
            // is opted into from the Authentication dropdown.
            authType: 'apiKey' as const,
            hasApiKey: false,
            hasClientSecret: false,
            hasCertPassphrase: false,
          }

    return (
      <ProviderForm
        onBrowse={props.onBrowse}
        {...(props.pickedPath === undefined ? {} : { pickedPath: props.pickedPath })}
        initial={initial}
        onSave={(input) => {
          setProblem(undefined)
          if (props.transport === undefined) setEditing({ mode: 'closed' })
          else setSaving(true)
          props.onSave(input)
        }}
        mayBeUnfinished={editing.mode === 'create' || editing.profile.missing !== undefined}
        problem={problem}
        onCancel={() => {
          setSaving(false)
          setEditing({ mode: 'closed' })
        }}
        onRequestModels={props.onRequestModels}
        onTestConnection={props.onTestConnection}
        hostModels={props.hostModels === true}
        models={props.models}
        {...(props.modelsWarning !== undefined ? { modelsWarning: props.modelsWarning } : {})}
        modelsLoading={props.modelsLoading}
        testRunning={props.testRunning}
        {...(props.testResult !== undefined ? { testResult: props.testResult } : {})}
      />
    )
  }

  const fix = (profile: ProfileSummary): ReactElement | null =>
    props.transport !== undefined && props.agentCanFix === true ? (
      <ProviderFix transport={props.transport} profile={profile} usedByChat={profile.id === props.activeProfileId} />
    ) : null

  return (
    <div style={{ padding: 12, overflowY: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <h3 style={{ margin: 0, color: colors.foreground }}>Providers</h3>
        <ScopeBadge scope="user" />
      </div>

      <Panel
        id="providers.list"
        title="Providers"
        summary={`${String(props.profiles.length)} configured`}
        defaultOpen
      >
      {props.profiles.length === 0 && (props.drafts ?? []).length === 0 && (
        <p style={{ color: colors.muted, fontFamily }}>No providers configured yet. Add one to start chatting.</p>
      )}

      {props.profiles.map((profile) => {
        const isActive = profile.id === props.activeProfileId
        const isShared = props.sharedProfileIds?.includes(profile.id) === true
        return (
          <div
            key={profile.id}
            data-profile={profile.id}
            style={{
              padding: 10,
              marginBottom: 8,
              borderRadius: 4,
              border: `1px solid ${colors.border}`,
              background: isActive ? colors.assistantBubble : 'transparent',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <strong>{profile.label}</strong>
              {isActive && <ScopeBadge scope="user" />}
            </div>
            <div style={{ color: colors.muted, fontSize: fs(12), marginBottom: 8 }}>
              {profile.baseUrl} — {profile.model}
            </div>
            {isShared && (
              <div style={{ color: colors.muted, fontSize: fs(10), marginBottom: 6 }}>
                <span style={{ ...badgeStyle(), fontSize: fs(9), marginRight: 5 }}>provided</span>
                Set up by an administrator for everyone. Duplicate it to make a copy you can edit
                with your own key.
              </div>
            )}
            {/* Icons with tooltips: the same four words repeat on every row, and the
                actions are recognisable enough not to need spelling out each time. */}
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {!isActive && (
                <button
                  type="button"
                  title="Use this profile"
                  aria-label="Use this profile"
                  style={iconButtonStyle('secondary')}
                  onClick={() => props.onSetActive(profile.id)}
                >
                  <CheckIcon />
                </button>
              )}
              {!isShared && (
                <button
                  type="button"
                  title="Edit"
                  aria-label="Edit"
                  style={iconButtonStyle('secondary')}
                  onClick={() => open({ mode: 'edit', profile })}
                >
                  <EditIcon />
                </button>
              )}
              {/*
                Duplicate stays available on a shared profile, and is the useful move: it makes a
                copy that *is* yours, which is how someone starts from the organisation's gateway
                and points it at their own key.
              */}
              <button
                type="button"
                title={isShared ? 'Copy this into a profile of your own' : 'Duplicate'}
                aria-label="Duplicate"
                style={iconButtonStyle('secondary')}
                onClick={() => props.onDuplicate(profile.id)}
              >
                <CopyIcon />
              </button>
              {!isShared && (
                <button
                  type="button"
                  title="Delete"
                  aria-label="Delete"
                  style={{ ...iconButtonStyle('secondary'), color: colors.error }}
                  onClick={() => props.onDelete(profile.id)}
                >
                  <TrashIcon />
                </button>
              )}
            </div>
            {!isShared && fix(profile)}
          </div>
        )
      })}

      {(props.drafts ?? []).map((draft) => (
        <div key={draft.id} data-profile={draft.id} style={{ padding: 10, marginBottom: 8, borderRadius: 4, border: `1px dashed ${colors.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <strong>{draft.label}</strong>
            <span style={{ ...badgeStyle(), fontSize: fs(9) }}>unfinished</span>
          </div>
          <div style={{ color: colors.muted, fontSize: fs(12), marginBottom: 8 }}>Still needed: {(draft.missing ?? []).join(', ')}</div>
          <div style={{ display: 'flex', gap: 4 }}>
            <button type="button" title="Edit" aria-label="Edit" style={iconButtonStyle('secondary')} onClick={() => open({ mode: 'edit', profile: draft })}>
              <EditIcon />
            </button>
            <button type="button" title="Delete" aria-label="Delete" style={{ ...iconButtonStyle('secondary'), color: colors.error }} onClick={() => props.onDelete(draft.id)}>
              <TrashIcon />
            </button>
          </div>
          {fix(draft)}
        </div>
      ))}

      <button type="button" style={primaryButtonStyle(false)} onClick={() => open({ mode: 'create' })}>
        Add Provider
      </button>
      </Panel>

      {props.transport !== undefined && <OpenCodeImport transport={props.transport} />}

      {/*
        Open whenever an import or export is in progress, whatever it was left as: the chooser
        appearing inside a closed panel would be a button that seemed to do nothing.
      */}
      <Panel
        id="providers.share"
        title="Share settings with your team"
        summary="Export / Import"
        forceOpen={props.share !== undefined}
      >
      <div>
        <div style={{ color: colors.muted, fontSize: fs(11), marginBottom: 6 }}>
          Share a working setup with the team. Choose what travels; credentials never do.
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" style={secondaryButtonStyle()} onClick={props.onExport}>
            Export
          </button>
          <button type="button" style={secondaryButtonStyle()} onClick={props.onImport}>
            Import
          </button>
        </div>
        {props.shareNote !== undefined && (
          <div role="status" style={{ color: props.shareNote.startsWith('Not exported') ? colors.error : colors.muted, fontSize: fs(11), marginTop: 6 }}>
            {props.shareNote}
          </div>
        )}
        {props.share !== undefined && (
          <ConfigShare
            key={`${props.share.direction}:${props.share.path ?? ''}`}
            direction={props.share.direction}
            sections={props.share.sections}
            initialSelected={props.share.selected}
            {...(props.share.path !== undefined ? { path: props.share.path } : {})}
            {...(props.share.error !== undefined ? { error: props.share.error } : {})}
            onConfirm={(selected, seatProviders) => props.onConfirmShare?.(selected, seatProviders)}
            onCancel={() => props.onCancelShare?.()}
          />
        )}
      </div>
      </Panel>
    </div>
  )
}
