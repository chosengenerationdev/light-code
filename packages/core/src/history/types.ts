import type { PlanProgress } from '../agent/checkpoints.js'
import type { Strategy, StrategyExchange, StrategyProgress } from '../strategy/strategy.js'
import type { ChatMessage } from '../providers/types.js'

/**
 * A persisted conversation.
 *
 * **`messages` is the model-facing `ChatMessage[]`, and it is the only stored
 * representation.** What the UI renders is derived from it (see `transcript.ts`) rather
 * than saved alongside it — two stored views of the same conversation would drift, and
 * §15's single-schema rule exists for exactly that reason.
 */
export interface Task {
  id: string
  /** Tasks are listed per workspace, so another project's work never appears here. */
  workspaceRoot: string
  /** Derived from the first user message; see `titles.ts`. */
  title: string
  /** Epoch ms. */
  createdAt: number
  updatedAt: number
  messages: ChatMessage[]
  /**
   * Handles of tool results spilled to disk by `agent/truncate.ts`. The transcript
   * references them rather than duplicating the content, so deleting a task has to delete
   * these too or the spill directory grows without bound.
   */
  resultHandles: string[]
  /**
   * The plan the user set for this chat, when they set one.
   *
   * On the task rather than in config: it is about *this* conversation, and reopening one from
   * history has to reopen the plan with it — a restored chat whose assistant had forgotten what it
   * was for would be worse than no plan at all.
   */
  plan?: string
  /**
   * A turn was running when this was saved. The save that ends a turn clears it, so a task reopened with it
   * set was cut off - by a crash, or the process being killed (`agent/resume.ts`).
   */
  turnRunning?: boolean
  /** How many times in a row a turn of this task was resumed automatically after a crash. */
  crashResumes?: number
  /** The strategy this chat follows (Agent team mode), and where its back-and-forth loops stand. */
  strategy?: Strategy
  strategyProgress?: StrategyProgress
  /** What the decision model picks for each request in this chat: skills, tools or both. */
  skillToolPicks?: 'skills' | 'tools' | 'both'
  /** The provider and model this chat alone uses (`providers/seat.ts`); absent follows the shared choice. */
  chatModel?: { profileId: string; model: string }
  /** Every consultation made under it: what was asked, answered and decided (`StrategyExchange`). */
  strategyExchanges?: StrategyExchange[]
  /**
   * How far through that plan this chat got, keyed by checkpoint id.
   *
   * Stored beside the plan and restored with it, for the same reason: reopening a task whose
   * progress panel had reset to nothing would read as the work having been lost.
   *
   * Deliberately **not** a copy of the steps — `agent/checkpoints.ts` derives those from the plan
   * text every time, so there is no second version of the plan here to fall out of step with the
   * one the assistant is actually given.
   */
  planProgress?: PlanProgress
}

/** Enough to render the history list without loading every transcript. */
export interface TaskSummary {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
}

export function taskSummary(task: Task): TaskSummary {
  return {
    id: task.id,
    title: task.title,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    // The system prompt is not part of what the user said or saw.
    messageCount: task.messages.filter((message) => message.role !== 'system').length,
  }
}

/**
 * Core owns the format and this interface; the host supplies the path — the same split as
 * `ConfigStore` (§15), so the Node host later reuses the format unchanged.
 */
export interface TaskStore {
  /** Newest first. */
  list(workspaceRoot: string): Promise<TaskSummary[]>
  load(id: string): Promise<Task | undefined>
  save(task: Task): Promise<void>
  /** Also removes the task's spilled tool results. */
  delete(id: string): Promise<void>
}
