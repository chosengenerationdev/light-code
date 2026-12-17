import { existsSync } from 'node:fs'
import * as path from 'node:path'
import * as vscode from 'vscode'
import { CredentialPointerStore, findFireCodeHelper, findFireCodeQdrant, openFireCodeVault, withFireCodeCredentials, personalLibraryDir, sharedMachineApprovalsFile, Logger, foldersOf, mentionExcludeGlob, mentionGlob, type HostServices, type HostUi, type OpenDialogOptions } from '@light-code/core'
import { VSCodeConfigStore } from '../platform/config.js'
import { createVSCodeDiagnostics } from '../platform/diagnostics.js'
import { evaluateInDebugSession, readDebugSession, startTrackingDebugSessions } from '../platform/debugSession.js'
import { vscodeLanguageModels } from '../platform/languageModels.js'
import { createRipgrepResolver } from '../platform/ripgrep.js'
import { VSCodeSecretStore } from '../platform/secrets.js'
import { WebviewTransport } from '../platform/transport.js'

/**
 * The VS Code implementation of `HostServices`.
 *
 * Everything genuinely specific to running inside the editor lives here; the bridge itself
 * is in core and shared with the Node server. Keeping this file small is the measure of
 * whether that split is holding.
 */
export function createVSCodeHostServices(
  transport: WebviewTransport,
  context: vscode.ExtensionContext,
  outputChannel: vscode.OutputChannel,
): HostServices {
  const logSink = (line: string): void => outputChannel.appendLine(line)
  const logger = new Logger({ level: 'debug', sink: logSink })
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  // Registered once, at activation: a debug adapter only ever pushes its output forward as it
  // happens, so this has to be listening before a session starts, not asked to catch up after.
  startTrackingDebugSessions(context)

  const ui: HostUi = {
    showInfo: (message) => void vscode.window.showInformationMessage(`Light Code: ${message}`),
    showWarning: (message) => void vscode.window.showWarningMessage(`Light Code: ${message}`),

    async showActionMessage(message: string, action: string, level: 'info' | 'warning') {
      const show = level === 'warning' ? vscode.window.showWarningMessage : vscode.window.showInformationMessage
      const chosen = await show(`Light Code: ${message}`, action)
      return chosen === action
    },

    async openDocument({ title, content, language }: { title: string; content: string; language?: string }) {
      /*
       * An untitled in-memory document rather than a temp file on disk. Nothing to clean up,
       * nothing left behind after a crash, and no path for the user to wonder about — and a
       * transcript is not something they asked to have written anywhere.
       */
      const document = await vscode.workspace.openTextDocument({
        content: `# ${title}\n\n${content}`,
        language: language ?? 'markdown',
      })
      // Beside the panel rather than replacing it, and preview:false so opening a second run
      // does not silently replace the first in the same tab.
      await vscode.window.showTextDocument(document, { preview: false })
    },

    async openFile(filePath: string) {
      // The real file, not a copy — a skill or a tool is edited by editing it. `preview: false`
      // so opening a second one does not silently replace the first in the same tab.
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath))
      await vscode.window.showTextDocument(document, { preview: false })
    },

    async openWithDefaultApp(filePath: string) {
      // The Files panel: a workbook opens in Excel, a PDF in its reader - the program this machine uses.
      await vscode.env.openExternal(vscode.Uri.file(filePath))
    },

    async revealInFolder(filePath: string) {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(filePath))
    },

    async openWalkthrough() {
      // The category is the fully-qualified `<publisher>.<name>#<walkthrough id>`.
      await vscode.commands.executeCommand('lightCode.openWalkthrough')
    },

    async revealPanel() {
      // The view's own focus command, contributed by the `views` entry in package.json. Using
      // it rather than a custom command means VS Code handles the container being collapsed.
      await vscode.commands.executeCommand('lightCode.chatView.focus')
    },

    async showOpenDialog(options: OpenDialogOptions) {
      const uris = await vscode.window.showOpenDialog({
        canSelectFiles: options.kind === 'file',
        canSelectFolders: options.kind === 'folder',
        canSelectMany: false,
        openLabel: 'Select',
        ...(options.defaultPath !== undefined ? { defaultUri: vscode.Uri.file(options.defaultPath) } : {}),
        ...(options.extensions !== undefined && options.extensions.length > 0
          ? { filters: { Supported: options.extensions } }
          : {}),
      })
      return uris?.[0]?.fsPath
    },

    /**
     * Copilot's "Add context": the editor's own list, multi-select. Open files first with the
     * current one ticked - what somebody means most of the time - then every workspace file from
     * the editor's index, which honours files.exclude. Capped so a huge repository stays quick.
     */
    // A real Save dialog, so the panel's diagram Save buttons go through it (a webview ignores downloads).
    savesFiles: true,

    // The Strategy window as an editor tab, where the chart has room (asked for: "in the code editor place").
    async openStrategyWindow() {
      await vscode.commands.executeCommand('lightCode.openStrategy')
    },

    // A new branch folder's setup command, where it can be watched - and stopped.
    runInTerminal(options) {
      const terminal = vscode.window.createTerminal({ name: options.name, cwd: options.cwd, env: options.env })
      terminal.show(true)
      terminal.sendText(options.command)
    },

    async pickContextFiles() {
      const active = vscode.window.activeTextEditor?.document.uri
      const open = vscode.window.tabGroups.all
        .flatMap((group) => group.tabs)
        .map((tab) => (tab.input instanceof vscode.TabInputText ? tab.input.uri : undefined))
        .filter((uri): uri is vscode.Uri => uri !== undefined && uri.scheme === 'file')
      const seen = new Set<string>()
      const items: (vscode.QuickPickItem & { fsPath: string })[] = []
      const add = (uri: vscode.Uri, detail: string | undefined, picked: boolean): void => {
        const key = process.platform === 'win32' ? uri.fsPath.toLowerCase() : uri.fsPath
        if (seen.has(key)) return
        seen.add(key)
        const relative = vscode.workspace.asRelativePath(uri, false)
        const slash = relative.lastIndexOf('/')
        items.push({
          label: slash === -1 ? relative : relative.slice(slash + 1),
          description: slash === -1 ? '' : relative.slice(0, slash),
          ...(detail !== undefined ? { detail } : {}),
          picked,
          fsPath: uri.fsPath,
        })
      }
      if (active !== undefined && active.scheme === 'file') add(active, 'Current file', true)
      for (const uri of open) add(uri, 'Open', false)
      const all = await vscode.workspace.findFiles('**/*', undefined, 5000)
      all.sort((a, b) => a.fsPath.localeCompare(b.fsPath))
      for (const uri of all) add(uri, undefined, false)
      const chosen = await vscode.window.showQuickPick(items, {
        canPickMany: true,
        matchOnDescription: true,
        title: 'Add files to the Light Code message',
        placeHolder: 'Type to filter; tick the files to include',
      })
      return chosen?.map((item) => item.fsPath)
    },

    async showSaveDialog(options) {
      const uri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(options.defaultName),
        ...(options.extensions !== undefined ? { filters: { Supported: options.extensions } } : {}),
      })
      return uri?.fsPath
    },

    /**
     * The editor's own index rather than a tree walk — it stays fast in a large repository.
     *
     * The exclude argument is the subtle part. A non-null `exclude` **replaces** `files.exclude`
     * and `search.exclude` rather than adding to them, so the previous a `node_modules` exclude pattern
     * silently switched off every exclusion the user had configured. That is how a virtualenv
     * ended up in the picker. Passing `undefined` restores the editor's own handling, which is
     * what an emptied list should mean.
     */
    // `root` is a folder the person typed (`@src/abc/`); VS Code has no sibling codebases.
    async findFiles(segment, limit, excludeFolders, mode, depth, root) {
      /*
       * Compiled here, because this is the host whose index speaks glob.
       *
       * `findFiles` is ripgrep underneath, so a pattern built by interpolating what the user
       * typed is both case-sensitive and open to their keystrokes being read as syntax. Both
       * were real and both looked like the search failing rather than the pattern — see
       * `context/mentionGlob.ts`, which owns the compilation and records what was measured.
       */
      const glob = mentionGlob(segment, mode, depth)
      const pattern = root === undefined ? glob : new vscode.RelativePattern(vscode.Uri.file(root), glob)
      const exclude = mentionExcludeGlob(excludeFolders)
      // Folders: the index knows only files, so ask for files under matching folders - more of them,
      // since one big folder would otherwise use the whole allowance - and recover the folders.
      const asked = mode === 'folders' ? Math.max(limit, 2000) : limit
      const found =
        exclude === undefined
          ? await vscode.workspace.findFiles(pattern, undefined, asked)
          : await vscode.workspace.findFiles(pattern, exclude, asked)
      const paths = found.map((uri) => uri.fsPath)
      if (mode !== 'folders') return paths
      const searched = root ?? workspaceRoot
      return searched === undefined ? [] : foldersOf(paths, segment, searched, path.sep).slice(0, limit)
    },
  }

  return {
    transport,
    /*
     * Fire Code's saved credentials, when Fire Code is installed for this Windows user: a settings field can point at
     * one and a Python tool can read one it declares, as in Fire Code (platform/node/fireCodeVault.ts). Read through
     * the helper this package carries - it has the `vault` operation even when an installed Fire Code is older.
     */
    ...(() => {
      const own = new VSCodeSecretStore(context.secrets, logger)
      const bundled = path.join(context.extensionPath, 'dist', 'bin', 'fire-fs.exe')
      const vault = openFireCodeVault(existsSync(bundled) ? bundled : findFireCodeHelper())
      if (vault === undefined) return { secrets: own }
      logger.info(`Fire Code's saved credentials are available from ${vault.folder}`)
      return { secrets: new CredentialPointerStore(withFireCodeCredentials(own, vault)), savedCredentials: () => vault.list() }
    })(),
    configStore: new VSCodeConfigStore(context, workspaceRoot),
    workspaceState: {
      get: (key) => context.workspaceState.get<string>(key),
      set: (key, value) => Promise.resolve(context.workspaceState.update(key, value)),
    },
    ui,
    workspaceRoot,
    // Diagnostics from the language support VS Code already runs; nothing is started for this.
    diagnostics: createVSCodeDiagnostics(),
    storageDir: context.globalStorageUri.fsPath,
    /*
      * Asked per turn, not once. `context.extensionPath` names a version-stamped folder, and
      * installing a newer build deletes the one this session resolved into — which surfaced as
      * `search_files` failing with `rg.exe ENOENT` until the window was reloaded. The resolver
      * re-resolves when its answer stops existing, and still reports a genuinely missing binary
      * only once.
      */
     ripgrepPath: createRipgrepResolver(context.extensionPath, logger, { appRoot: vscode.env.appRoot }),
    logSink,
    readDebugSession,
    evaluateInDebugSession,
    /*
     * The Rust helper. Fire Code's, when it is installed, because it is the full one (`dataframe` too);
     * otherwise the slim one this Windows package carries (esbuild.mjs), which has every other tool and
     * the company-directory lookup through Windows' own LDAP client. Found once, when the window starts.
     */
    ...(() => {
      const fireCode = findFireCodeHelper()
      if (fireCode !== undefined) {
        logger.info(`Using Fire Code's Rust helper: ${fireCode}`)
        return { fastFs: fireCode }
      }
      const bundled = path.join(context.extensionPath, 'dist', 'bin', 'fire-fs.exe')
      if (process.platform === 'win32' && existsSync(bundled)) {
        logger.info(`Using the bundled Rust helper: ${bundled}`)
        return { fastFs: bundled }
      }
      return {}
    })(),
    // Excel, Outlook, Teams' keypress and Kerberos/NTLM go through the helper this package carries: it is built with
    // this extension, where Fire Code's may be older and lack them. No PowerShell (the user asked for none).
    ...(() => {
      const bundled = path.join(context.extensionPath, 'dist', 'bin', 'fire-fs.exe')
      return process.platform === 'win32' && existsSync(bundled) ? { windowsHelper: bundled } : {}
    })(),
    // Fire Code's qdrant.exe, when Fire Code is installed: the local vector store (platform/node/localQdrant.ts).
    ...(() => {
      const qdrant = findFireCodeQdrant()
      if (qdrant !== undefined) logger.info(`Fire Code's Qdrant is available: ${qdrant}`)
      return qdrant !== undefined ? { qdrant } : {}
    })(),
    // GitHub Copilot as signed in to here, for a profile using the Copilot preset (providers/hostModels.ts).
    ...(vscodeLanguageModels() !== undefined ? { languageModels: vscodeLanguageModels()! } : {}),
    // Python tool code approved on this machine - the same list Fire Code reads, so a tool approved in
    // one is not asked about again in the other (platform/node/sharedApprovals.ts).
    machineApprovalsFile: sharedMachineApprovalsFile(),
    // Skills and tools the user keeps to themself, in every project and in Fire Code too.
    personalDir: personalLibraryDir(),
    // Built into dist/ by esbuild.mjs; the header offers to save it (scripts/source-archive.mjs).
    sourceArchive: {
      path: path.join(context.extensionPath, 'dist', 'source.zip'),
      defaultName: `light-code-source-${String((context.extension.packageJSON as { version?: unknown }).version ?? 'dev')}.zip`,
    },
  }
}
