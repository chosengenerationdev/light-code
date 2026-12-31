import { isWebChatProfile } from './hostModels.js'
import type { ProviderProfile } from './types.js'

/**
 * A seat - a specialist role, the decision model, the reranker, the Auditor, the Anti Hallucinator, suggestions while
 * typing - names a provider profile and, optionally, a model from that provider. Asked for: "just select the provider
 * and then select the model for that seat based on selected provider, else user have to create many providers just to
 * prefer for the seat". The profile's address, credentials, certificates and headers are used as they are; only the
 * model changes. Capability overrides belong to the profile's own model, so they are dropped for another one.
 * No model (or the profile's own) is the profile unchanged - every seat saved before this works as it did.
 */
export function seatProfile(profile: ProviderProfile, model: string | undefined): ProviderProfile {
  const chosen = model?.trim()
  if (chosen === undefined || chosen === '' || chosen === profile.model) return profile
  return withProfileModel(profile, chosen)
}

/**
 * The profile with another model, carrying the capability corrections per model: the current model's are filed
 * under it in `modelOverrides`, and the new model's (if the user ever corrected it) become `modelCapabilities`.
 * Used for a seat's model and when the user picks a model beside the message box, so every reader of
 * `modelCapabilities` sees the right model's.
 */
export function withProfileModel(profile: ProviderProfile, model: string): ProviderProfile {
  if (model === profile.model) return profile
  const overrides = { ...(profile.modelOverrides ?? {}) }
  if (profile.modelCapabilities !== undefined && Object.keys(profile.modelCapabilities).length > 0) overrides[profile.model] = profile.modelCapabilities
  const thinkingByModel = { ...(profile.modelThinking ?? {}) }
  /*
   * Filed under the model being left only when it is that model's own choice - set on it (it is in the map), or a
   * profile from before levels were kept per model. A level it merely carried over from the model chosen before is not
   * its own, and filing it made a model "remember" a level nobody chose for it.
   */
  if (profile.thinking !== undefined && (profile.modelThinking === undefined || profile.modelThinking[profile.model] !== undefined)) {
    thinkingByModel[profile.model] = profile.thinking
  }
  const { modelCapabilities: _own, thinking: _thinking, modelThinking: _map, ...rest } = profile
  void _own
  void _thinking
  void _map
  // A web chat takes pictures itself, through its own page, whichever of its models answers - and a size set for it holds
  // for each of them: it used to be lost as soon as a chat picked one by name.
  const size = overrides['web-chat']?.contextWindow ?? profile.modelCapabilities?.contextWindow
  const next = isWebChatProfile(profile) ? { supportsVision: true, ...(size !== undefined ? { contextWindow: size } : {}), ...overrides[model] } : overrides[model]
  // A model with no level of its own keeps the one in use, as every model on the profile did before.
  const thinking = thinkingByModel[model] ?? profile.thinking
  return {
    ...rest,
    model,
    ...(Object.keys(overrides).length > 0 ? { modelOverrides: overrides } : {}),
    ...(next !== undefined ? { modelCapabilities: next } : {}),
    ...(thinking !== undefined ? { thinking } : {}),
    ...(Object.keys(thinkingByModel).length > 0 ? { modelThinking: thinkingByModel } : {}),
  }
}

/**
 * Sets the current model's thinking level (the slider), or `undefined` to send nothing for it. Keeps the parameter
 * style already chosen; with none, the model family's own switch is used (`thinking.ts`).
 */
export function withThinkingLevel(profile: ProviderProfile, level: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | undefined): ProviderProfile {
  const byModel = { ...(profile.modelThinking ?? {}) }
  const { thinking: _old, modelThinking: _map, ...rest } = profile
  void _old
  void _map
  if (level === undefined) {
    delete byModel[profile.model]
    return { ...rest, ...(Object.keys(byModel).length > 0 ? { modelThinking: byModel } : {}) }
  }
  const thinking = { level, ...(profile.thinking?.style !== undefined ? { style: profile.thinking.style } : {}) }
  byModel[profile.model] = thinking
  return { ...rest, thinking, modelThinking: byModel }
}

/**
 * Sets one capability correction for the profile's current model, or clears it when it matches what the capability
 * table already says (`known`) - so only real corrections are stored.
 */
export function withCapability(
  profile: ProviderProfile,
  key: 'supportsVision' | 'supportsTools',
  value: boolean,
  known: boolean,
): ProviderProfile {
  const current = { ...(profile.modelCapabilities ?? {}) }
  if (value === known) delete current[key]
  else current[key] = value
  const overrides = { ...(profile.modelOverrides ?? {}) }
  if (Object.keys(current).length > 0) overrides[profile.model] = current
  else delete overrides[profile.model]
  const { modelCapabilities: _old, modelOverrides: _map, ...rest } = profile
  void _old
  void _map
  return {
    ...rest,
    ...(Object.keys(current).length > 0 ? { modelCapabilities: current } : {}),
    ...(Object.keys(overrides).length > 0 ? { modelOverrides: overrides } : {}),
  }
}

/**
 * A provider and model used by one chat only (asked for: "use a certain model and provider only in a certain chat").
 * The shared choice - `activeProfileId` and the profile's own model - is every chat's, because they share the config.
 */
export interface ChatModel {
  profileId: string
  model: string
}

export function isChatModel(value: unknown): value is ChatModel {
  if (value === null || typeof value !== 'object') return false
  const { profileId, model } = value as Record<string, unknown>
  return typeof profileId === 'string' && profileId !== '' && typeof model === 'string' && model.trim() !== '' && model.length <= 200
}

/** A context size set on the profile, for its own model or any other. */
export function hasOwnSize(profile: ProviderProfile): boolean {
  return profile.modelCapabilities?.contextWindow !== undefined || Object.values(profile.modelOverrides ?? {}).some((entry) => entry.contextWindow !== undefined)
}

/** The profile without them. */
export function withoutSize(profile: ProviderProfile): ProviderProfile {
  const next = { ...profile }
  const without = <T extends { contextWindow?: number | undefined }>(entry: T): T => {
    const rest = { ...entry }
    delete rest.contextWindow
    return rest
  }
  if (next.modelCapabilities !== undefined) next.modelCapabilities = without(next.modelCapabilities)
  if (next.modelOverrides !== undefined) next.modelOverrides = Object.fromEntries(Object.entries(next.modelOverrides).map(([id, entry]) => [id, without(entry)]))
  return next
}

/** How a seat is named on screen: the profile, and the model when it is not the profile's own. */
export function seatLabel(profile: { label: string; model?: string | undefined }, model: string | undefined): string {
  const chosen = model?.trim()
  return chosen === undefined || chosen === '' || chosen === profile.model ? profile.label : `${profile.label} · ${chosen}`
}
