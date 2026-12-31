// @vitest-environment jsdom
import type { Schedule, SchedulerStatus, ScheduleToolInfo } from '@light-code/core/browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SchedulesTab } from './SchedulesTab.js'

/**
 * The tool picker, which is the security surface of Phase 9b rather than a convenience.
 *
 * With a few MCP servers the list runs to dozens, so it has a filter — and a filter over a
 * permission list has a specific hazard: if searching hides what is already ticked, the
 * visible list disagrees with what the schedule may actually do. These pin that it cannot.
 */

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {}
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const TOOLS: ScheduleToolInfo[] = [
  { name: 'read_file', description: 'Read a file with line numbers.', group: 'read' },
  { name: 'apply_diff', description: 'Edit a file.', group: 'edit' },
  { name: 'execute_command', description: 'Run a shell command.', group: 'command' },
  { name: 'confluence__create_page', description: 'Publish a page to the wiki.', group: 'mcp' },
  { name: 'outlook_send_email', description: 'Send an email from your Outlook.', group: 'command' },
  { name: 'attempt_completion', description: 'Finish.', group: 'always' },
]

const SKILLS = [
  { name: 'internal-http-client', description: 'How to call internal services.' },
  { name: 'release-process', description: 'How a release is cut here.' },
]

function render(
  schedules: Schedule[] = [],
  saved: Schedule[] = [],
  skills: { name: string; description: string }[] = SKILLS,
): void {
  act(() =>
    root.render(
      <SchedulesTab
        schedules={schedules}
        tools={TOOLS}
        skills={skills}
        onSave={(schedule) => saved.push(schedule)}
        onDelete={() => {}}
        onToggle={() => {}}
        onRunNow={() => {}}
        mentionCandidates={[]}
        onQueryMentions={() => {}}
        onOpenRun={() => {}}
        onOpenReport={() => {}}
        onRestartScheduler={() => {}}
        onClearRuns={() => {}}
        onDeleteRun={() => {}}
        onDuplicate={() => {}}
      />,
    ),
  )
}

const click = (element: Element | null | undefined): void => {
  act(() => element?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
}

function openEditor(saved: Schedule[] = [], skills?: { name: string; description: string }[]): void {
  render([], saved, skills)
  const newButton = [...container.querySelectorAll('button')].find((b) => b.textContent === 'New schedule')
  click(newButton)
}

/** A new schedule needs a name and a prompt before Save is enabled. */
function fillRequiredFields(): void {
  const setValue = (element: HTMLInputElement | HTMLTextAreaElement | null, value: string): void => {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(prototype.prototype, 'value')?.set
    act(() => {
      setter?.call(element, value)
      element?.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  setValue(container.querySelector<HTMLInputElement>('input[type="text"]'), 'nightly')
  setValue(container.querySelector('textarea'), 'summarise failing tests')
}

function save(): void {
  fillRequiredFields()
  click([...container.querySelectorAll('button')].find((button) => button.textContent === 'Save'))
}

/*
 * Tools and skills are picked in the same editor with opposite defaults — nothing ticked versus
 * everything ticked — so an assertion about "the checkboxes" has to say which it means.
 */
const toolCheckboxes = (): HTMLInputElement[] =>
  [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:not([data-skill])')]
const skillCheckboxes = (): HTMLInputElement[] =>
  [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-skill]')]

/** By label text rather than index — a reordered list must not silently tick the wrong tool. */
function checkboxFor(toolName: string): HTMLInputElement | undefined {
  const label = [...container.querySelectorAll('label')].find((entry) => entry.textContent?.includes(toolName))
  return label?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? undefined
}
const toolNames = (): string[] =>
  [...container.querySelectorAll('label')].map((label) => label.textContent ?? '').filter((text) => text.length > 0)

function type(placeholder: string, value: string): void {
  const input = [...container.querySelectorAll('input')].find((i) => i.placeholder.startsWith(placeholder))
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, value)
    input?.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('letting a schedule send mail', () => {
  const setMail = (value: string): void => {
    const box = container.querySelector<HTMLTextAreaElement>('#lc-sched-mail')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(box, value)
      box?.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  it('asks who it may write to once ticked, and saves only with real addresses', () => {
    const saved: Schedule[] = []
    openEditor(saved)
    expect(container.querySelector('#lc-sched-mail')).toBeNull()
    click(checkboxFor('outlook_send_email'))
    save()
    expect(saved).toHaveLength(0)
    setMail('Ana')
    expect(container.textContent).toContain('Not an email address: Ana')
    save()
    expect(saved).toHaveLength(0)
    setMail('ana@corp.example; ben@corp.example')
    save()
    expect(saved[0]).toMatchObject({ allowedTools: ['outlook_send_email'], emailTo: ['ana@corp.example', 'ben@corp.example'] })
  })

  it('drops the addresses when the tool is unticked', () => {
    const saved: Schedule[] = []
    openEditor(saved)
    click(checkboxFor('outlook_send_email'))
    setMail('ana@corp.example')
    click(checkboxFor('outlook_send_email'))
    save()
    expect(saved[0]).toBeDefined()
    expect(saved[0]?.emailTo).toBeUndefined()
  })
})

describe('the schedule tool picker', () => {
  /** A schedule runs unattended, so every capability must be an explicit decision. */
  it('starts with no tool ticked', () => {
    openEditor()
    const choosable = toolCheckboxes().filter((box) => !box.disabled)
    expect(choosable.length).toBeGreaterThan(0)
    expect(choosable.every((box) => !box.checked)).toBe(true)
  })

  /**
   * The opposite default to tools, deliberately.
   *
   * An unticked tool is a capability withheld, so nothing is granted until asked for. A skill is
   * knowledge, and every schedule written before this picker existed has no list at all — reading
   * that as "none" would quietly strip a working nightly job of the conventions it relied on.
   */
  /**
   * The section stays visible with nothing to show, because a control that disappears when its
   * subject is empty is indistinguishable from one that was never built.
   */
  it('says so when there are no skills, rather than hiding the whole section', () => {
    openEditor([], [])
    expect(container.textContent).toContain('What it should know')
    expect(container.textContent).toContain('No skills recorded yet')
  })

  it('starts with every skill ticked, because a schedule that never chose means all of them', () => {
    openEditor()
    const boxes = skillCheckboxes()
    expect(boxes.length).toBe(2)
    expect(boxes.every((box) => box.checked)).toBe(true)
  })

  /** Same reason the tool picker has one: a long list is unusable without it. */
  it('filters skills by name and by description', () => {
    openEditor()
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Filter skills"]')
    expect(field).not.toBeNull()

    const type = (value: string): void => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
      act(() => {
        setter?.call(field, value)
        field?.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }

    type('release')
    expect(skillCheckboxes().map((box) => box.dataset['skill'])).toEqual(['release-process'])

    // By description too — you remember what a note was about, not what it was called.
    type('internal services')
    expect(skillCheckboxes().map((box) => box.dataset['skill'])).toEqual(['internal-http-client'])

    type('nothing-like-this')
    expect(skillCheckboxes()).toHaveLength(0)
    expect(container.textContent).toContain('No skill matches')
  })

  it('narrows to the rest when one skill is unticked', () => {
    const saved: Schedule[] = []
    openEditor(saved)
    const box = skillCheckboxes()[0]
    act(() => box?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    save()
    // Materialised into a real list on the first untick: "all but this one", not "only this one".
    expect(saved[0]?.allowedSkills).toEqual(['release-process'])
  })

  /**
   * Shown, but not as a choice. Hiding them was defensible — ticking changes nothing — and it
   * left no way to answer "can this schedule notify me?" without reading the source.
   */
  it('lists the always-available tools as fixed rather than hiding them', () => {
    openEditor()
    const box = checkboxFor('attempt_completion')
    expect(box).toBeDefined()
    expect(box?.checked).toBe(true)
    expect(box?.disabled).toBe(true)
  })

  it('lists MCP and built-in tools together', () => {
    openEditor()
    const listed = toolNames().join(' ')
    expect(listed).toContain('read_file')
    expect(listed).toContain('confluence__create_page')
  })

  it('filters by name and by description', () => {
    openEditor()
    type('Filter by name', 'wiki')
    expect(toolNames().join(' ')).toContain('confluence__create_page')
    // The always-available section is not part of the filtered set, so only choosable tools
    // are checked here.
    expect(checkboxFor('read_file')).toBeUndefined()
  })

  /** "create page" should find confluence__create_page — nobody types the underscores. */
  it('treats underscores in a tool name as spaces', () => {
    openEditor()
    type('Filter by name', 'create page')
    expect(toolNames().join(' ')).toContain('confluence__create_page')
  })

  /**
   * The hazard specific to filtering a permission list. If a search hid a ticked tool, the
   * visible list would disagree with what the schedule may actually do — and the obvious
   * reading is that searching deselected it.
   */
  it('keeps a selected tool visible however the filter is set', () => {
    openEditor()
    act(() => checkboxFor('read_file')?.dispatchEvent(new MouseEvent('click', { bubbles: true })))

    type('Filter by name', 'zzz-nothing-matches')

    expect(toolNames().join(' ')).toContain('read_file')
    expect(checkboxFor('read_file')?.checked).toBe(true)
  })

  /** Bulk select must act on what is shown, never on the whole hidden catalogue. */
  it('only offers to select the filtered set, and says how many', () => {
    openEditor()
    type('Filter by name', 'file')

    const bulk = [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Select the'))
    expect(bulk?.textContent).toMatch(/Select the \d+ shown/)
  })

  it('offers no bulk select when nothing is being filtered', () => {
    openEditor()
    const bulk = [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Select the'))
    expect(bulk).toBeUndefined()
  })

  it('says so when a filter matches nothing', () => {
    openEditor()
    type('Filter by name', 'zzz-nothing-matches')
    expect(container.textContent).toContain('No tool matches')
  })
})

describe('the scheduler status line', () => {
  function renderWith(scheduler: SchedulerStatus): void {
    act(() =>
      root.render(
        <SchedulesTab
          schedules={[]}
          tools={TOOLS}
          skills={SKILLS}
          scheduler={scheduler}
          onSave={() => {}}
          onDelete={() => {}}
          onToggle={() => {}}
          onRunNow={() => {}}
          mentionCandidates={[]}
          onQueryMentions={() => {}}
          onOpenRun={() => {}}
          onOpenReport={() => {}}
          onRestartScheduler={() => {}}
          onClearRuns={() => {}}
          onDeleteRun={() => {}}
          onDuplicate={() => {}}
        />,
      ),
    )
  }
  const restart = (): Element | undefined =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Restart')

  it('says a dead timer is dead, and offers Restart', () => {
    renderWith({ running: false })
    expect(container.textContent).toContain('nothing will fire')
    expect(restart()).toBeDefined()
  })

  /*
   * Reported from Fire Code: a second chat said "not running", Restart started a timer there, and
   * the job then had two schedulers. Not running is correct in a chat whose first chat runs them.
   */
  it('does not call a chat whose schedules run elsewhere stopped, and offers no Restart', () => {
    renderWith({ running: false, elsewhere: true })
    expect(container.textContent).not.toContain('nothing will fire')
    expect(container.textContent).toContain('first chat')
    expect(restart()).toBeUndefined()
  })
})
