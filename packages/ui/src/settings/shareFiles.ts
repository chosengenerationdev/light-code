import type { SaveFile } from '../diagrams/saveFile.js'

/**
 * Export and import files where the host has no Save or Open dialog of its own - the Node host, so Fire Code, Fire
 * Open Code, JetBrains and a browser (reported: "export and import buttons are not working under provider tab and
 * also under new decision model section"; the host's dialog there always answered "cancelled", so both buttons did
 * nothing). The host says so in the settings message (`filesInPage`); then the page reads the chosen file and sends
 * its text, and saves an export the way a diagram is saved (Fire Code's own Save dialog, else a download).
 *
 * A page-wide flag rather than a prop, because the seat panels that have their own Export and Import live deep
 * inside Settings and never see the settings message.
 */
let inPage = false

export function setFilesInPage(value: boolean): void {
  inPage = value
}

export function filesInPage(): boolean {
  return inPage
}

/** Asks for a file and reads it as text; undefined when nothing was chosen. Must run inside the click. */
export function pickTextFile(accept = '.json,application/json'): Promise<{ name: string; content: string } | undefined> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.display = 'none'
    let settled = false
    const done = (value: { name: string; content: string } | undefined): void => {
      if (settled) return
      settled = true
      input.remove()
      resolve(value)
    }
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (file === undefined) return done(undefined)
      file.text().then(
        (content) => done({ name: file.name, content }),
        () => done(undefined),
      )
    })
    // Chromium says when the chooser was closed with nothing chosen.
    input.addEventListener('cancel', () => done(undefined))
    document.body.appendChild(input)
    input.click()
  })
}

/** Saves an export the host handed over, and says what happened in words for the panel. */
export async function saveExport(saveFile: SaveFile, message: { fileName: string; content: string; note: string }): Promise<string> {
  const outcome = await saveFile(message.fileName, new Blob([message.content], { type: 'application/json' }))
  if (outcome.error !== undefined) return `Not exported: ${outcome.error}`
  if (outcome.cancelled === true) return 'Export cancelled.'
  if (outcome.path !== undefined) return `Saved to ${outcome.path}. ${message.note}`
  return `Saved ${message.fileName} to your downloads. ${message.note}`
}
