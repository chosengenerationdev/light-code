import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'
import eslintConfigPrettier from 'eslint-config-prettier'

const httpClientMessage =
  'All outbound network traffic goes through the single HttpClient in packages/core/src/platform/http.ts — see CLAUDE.md invariant 2.'

const bannedNetworkImports = [
  { name: 'axios', message: httpClientMessage },
  { name: 'undici', message: httpClientMessage },
  { name: 'node-fetch', message: httpClientMessage },
  { name: 'node:http', message: httpClientMessage },
  { name: 'node:https', message: httpClientMessage },
  { name: 'http', message: httpClientMessage },
  { name: 'https', message: httpClientMessage },
]

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/*.vsix', '**/*.d.ts', 'apps/host/light-code-pkg-*', 'apps/intellij/build/**', 'apps/intellij/.intellijPlatform/**', 'apps/intellij/.gradle/**', 'apps/sun/package/**', 'apps/sun/package-open/**', 'apps/sun/native/ui/vendor/**', 'apps/sun/native/target/**', 'examples/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node, ...globals.es2022 },
    },
  },
  {
    // Invariant 2: no direct network egress anywhere except HttpClient itself.
    rules: {
      'no-restricted-globals': ['error', { name: 'fetch', message: httpClientMessage }],
      'no-restricted-imports': ['error', { paths: bannedNetworkImports }],
    },
  },
  {
    // Invariant 1: packages/core must never import vscode.
    files: ['packages/core/**/*.ts', 'packages/core/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'vscode',
              message: 'packages/core must never import vscode — see CLAUDE.md invariant 1.',
            },
            ...bannedNetworkImports,
          ],
        },
      ],
    },
  },
  {
    // The sole exemption to invariant 2 for *outbound* traffic: HttpClient's own
    // implementation.
    files: ['packages/core/src/platform/http.ts'],
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-imports': 'off',
    },
  },
  {
    /*
     * The Node host's listening socket. Invariant 2 governs egress — every request Light
     * Code *makes* must go through HttpClient, so that TLS material, proxies and the
     * no-default-endpoints rule are enforced in one place. A server socket is ingress:
     * nothing in these files calls out, and the model gateway is still reached only
     * through HttpClient.
     */
    files: [
      'apps/host/src/server.ts',
      // OpenCode's MCP over HTTP, answered on the host's own listening socket (ingress).
      'apps/host/src/opencodeMcpHttp.ts',
      'apps/host/src/security.ts',
      'apps/host/src/identity.ts',
      'apps/host/src/proxyIdentity.ts',
      'apps/host/src/identityTool.ts',
      'apps/host/src/security.test.ts',
      'apps/host/src/frameAncestors.test.ts',
      'apps/host/src/proxyIdentity.test.ts',
      /*
       * A local stand-in for the reverse proxy, so shared mode can be tried on one machine.
       * Invariant 2 governs what the *product* sends: this is a development script, never
       * published (the npm `files` list is `dist/**`), and it only ever talks to loopback.
       */
      'scripts/dev-proxy.mjs',
      /*
       * A test that stands up a proxy and an origin server on loopback to prove a request is
       * routed through the one rather than the other. Servers are ingress; the egress it measures
       * is `HttpClient`'s own, which is the thing invariant 2 is about.
       */
      'packages/core/src/platform/proxy.test.ts',
      /*
       * A loopback MCP server recording the headers it receives — proof that a configured token
       * reaches the server, which reading the SDK could only suggest. Ingress only.
       */
      'packages/core/src/mcp/httpHeaders.test.ts',
      'packages/core/src/mcp/httpsCertificate.test.ts',
      // A local server for the negotiate transport to talk to; the tool itself never imports node:http.
      'packages/core/src/tools/http.test.ts',
      // A stand-in model on loopback for the handoff test. Ingress only; the host reaches it through HttpClient.
      'apps/host/src/handoff.test.ts',
      // Two hosts over one data folder, the second resuming a chat cut off mid-turn. Ingress only.
      'apps/host/src/resumeInterrupted.test.ts',
      // The same, for a strategy end to end: the main agent and its specialists played by one loopback model.
      'apps/host/src/strategyEndToEnd.test.ts',
      // A strategy kept with its chat across host restarts, against a loopback model. Ingress only.
      'apps/host/src/strategyPerChat.test.ts',
      'apps/host/src/decisionModel.test.ts',
      'apps/host/src/reranker.test.ts',
      'apps/host/src/visionModel.test.ts',
      'apps/host/src/webChat.test.ts',
      // OpenCode's stand-in calling the host, and a gateway that demands a client certificate.
      'apps/host/src/opencodeModels.test.ts',
      'apps/host/src/learningMemory.test.ts',
      'apps/host/src/observerHelper.test.ts',
      'apps/host/src/auditorDefault.test.ts',
      'apps/host/src/alertReview.test.ts',
      'apps/host/src/webChatLimit.test.ts',
      'apps/host/src/modelLimit.test.ts',
      'apps/host/src/scheduleMail.test.ts',
      'apps/host/src/teamSkillsSend.test.ts',
      'apps/host/src/speechModel.test.ts',
      // The tool and skill index kept current: a stand-in Qdrant and embedding endpoint on loopback. Ingress only.
      'apps/host/src/docsIndexHealth.test.ts',
      // The storage panel: a stand-in OpenSearch on loopback. Ingress only.
      'apps/host/src/storageUsage.test.ts',
      'apps/host/src/readOnlySearch.test.ts',
      'apps/host/src/profileModel.test.ts',
      // A gateway that requires a client certificate, on loopback. Ingress only.
      'packages/core/src/providers/auth/networkCertificate.test.ts',
      // One chat's own model: two hosts on one config, against a loopback model. Ingress only.
      'apps/host/src/chatModel.test.ts',
      'apps/host/src/typeAhead.test.ts',
      'apps/host/src/memory.test.ts',
      'apps/host/src/personalDir.test.ts',
      'apps/host/src/branchVscode.test.ts',
      'packages/core/src/webchat/chromeReal.test.ts',
      // A stand-in tool host on loopback for the built relay.cjs. Ingress only; the relay reaches it through HttpClient.
      'apps/host/src/relayBundle.test.ts',
      // The same, for two codebases' agents asking each other through a stand-in relay.
      'apps/host/src/codebaseAgents.test.ts',
      // The agentic workspace on a running host: stand-in Jira, Bitbucket and model on loopback. Ingress only.
      'apps/host/src/agenticWorkspace.test.ts',
      // A stand-in model on loopback for the real `fire-fs watch` to call. Ingress only.
      'packages/core/src/observers/watch.test.ts',
      // A stand-in model on loopback for the real `fire-fs agent`. Ingress only.
      'packages/core/src/agents/roleProcess.test.ts',
      // A stand-in for Google's paged `/models`, for the model chooser. Ingress only.
      'apps/host/src/modelChooser.test.ts',
    ],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    /*
     * The browser client's transport. This `fetch` talks to the page's own origin and
     * nothing else — the CSP the server sends carries `connect-src 'self'`, so the browser
     * refuses any other destination. It cannot go through HttpClient, which is a Node
     * implementation over undici and does not exist in a browser bundle.
     *
     * Note this file is bundled into the *host's* client, never into the extension's
     * webview.js, so `scripts/check-no-external-urls.mjs` still holds: that check bans
     * network primitives in the webview bundle, and this is a different artifact.
     */
    files: ['apps/host/src/client/**/*.ts', 'apps/host/src/client/**/*.tsx'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    /*
     * A test that drives the host's own listening socket over loopback.
     *
     * Invariant 2 governs what the product *sends*: every request Light Code makes goes through
     * HttpClient so TLS material, proxies and the no-default-endpoints rule are enforced in one
     * place. This is the other direction entirely — it is the browser's half of a server this
     * repository starts, and there is no HttpClient answer to "open an event stream and read
     * frames from it". Nothing here is published; the npm `files` list is `dist/**`.
     */
    files: [
      'apps/host/src/streamResume.test.ts',
      'apps/host/src/resyncOnAttach.test.ts',
      'apps/host/src/choosesTheme.test.ts',
      'apps/host/src/localTabs.test.ts',
      'apps/host/src/panelEditor.test.ts',
      'apps/host/src/modelChooser.test.ts',
      // The draft kept across a host restart: a second server on the same data folder.
      'apps/host/src/composerDraft.test.ts',
      'apps/host/src/addonEnable.test.ts',
      'apps/host/src/handoff.test.ts',
      // Two hosts over one data folder, the second resuming a chat cut off mid-turn. Ingress only.
      'apps/host/src/resumeInterrupted.test.ts',
      'apps/host/src/strategyEndToEnd.test.ts',
      'apps/host/src/strategyPerChat.test.ts',
      'apps/host/src/decisionModel.test.ts',
      'apps/host/src/reranker.test.ts',
      'apps/host/src/visionModel.test.ts',
      'apps/host/src/webChat.test.ts',
      // OpenCode's stand-in calling the host, and a gateway that demands a client certificate.
      'apps/host/src/opencodeModels.test.ts',
      'apps/host/src/learningMemory.test.ts',
      'apps/host/src/observerHelper.test.ts',
      'apps/host/src/auditorDefault.test.ts',
      'apps/host/src/alertReview.test.ts',
      'apps/host/src/webChatLimit.test.ts',
      'apps/host/src/modelLimit.test.ts',
      'apps/host/src/scheduleMail.test.ts',
      'apps/host/src/teamSkillsSend.test.ts',
      'apps/host/src/speechModel.test.ts',
      'apps/host/src/typeAhead.test.ts',
      // The tool and skill index kept current, and the model dropdown: running hosts read over fetch.
      'apps/host/src/docsIndexHealth.test.ts',
      'apps/host/src/storageUsage.test.ts',
      'apps/host/src/readOnlySearch.test.ts',
      'apps/host/src/profileModel.test.ts',
      'apps/host/src/providerSave.test.ts',
      // One chat's own model: two hosts on one config, against a loopback model. Ingress only.
      'apps/host/src/chatModel.test.ts',
      'apps/host/src/memory.test.ts',
      // A seat's own export: a running host read over fetch.
      'apps/host/src/seatShare.test.ts',
      'apps/host/src/localImage.test.ts',
      'apps/host/src/personalDir.test.ts',
      'apps/host/src/branchVscode.test.ts',
      'packages/core/src/webchat/chromeReal.test.ts',
      // The Strategy window and the chat page reading one running host's events. Ingress only.
      'apps/host/src/strategyWindow.test.ts',
      // The same, for two codebases' agents asking each other through a stand-in relay.
      'apps/host/src/codebaseAgents.test.ts',
      // The agentic workspace on a running host: stand-in Jira, Bitbucket and model on loopback. Ingress only.
      'apps/host/src/agenticWorkspace.test.ts',
      // Fire Open Code's tool server on a running host, called as OpenCode's relay would. Ingress only.
      'apps/host/src/opencode.test.ts',
    ],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    /*
     * Fire Code's window: plain browser JavaScript inside WebView2, with no bundler. It reaches
     * the network not at all - its only channels are window.ipc to the Rust side and postMessage to
     * the chat frames, each addressed to one origin.
     */
    files: ['apps/sun/native/ui/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // Fire Open Code's terminal tabs: loaded after shell.js (whose top-level names it uses) and the vendored xterm.js.
    files: ['apps/sun/native/ui/opencode.js'],
    languageOptions: { globals: { el: 'readonly', send: 'readonly', $: 'readonly', HANDLERS: 'readonly', select: 'readonly', model: 'readonly', projectOf: 'readonly', accentOf: 'readonly', svg: 'readonly', ICONS: 'readonly', closeMenu: 'readonly', dismissOnOutside: 'readonly', sameOrigin: 'readonly', pendingAsks: 'readonly', deliverPendingAsk: 'readonly', why: 'readonly', Terminal: 'readonly', FitAddon: 'readonly' } },
  },
  {
    // The npm launcher is CommonJS on purpose: it runs under any Node from 18 with no build step.
    files: ['apps/sun/npm/bin/*.cjs', 'apps/sun/npm-open/bin/*.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  eslintConfigPrettier,
)
