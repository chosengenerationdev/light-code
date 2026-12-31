import { useEffect, useState, type ReactElement } from 'react'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { Select } from '../Select.js'
import { colors, labelStyle, monospaceFamily, primaryButtonStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { disabledWhen } from '../disabledWhen.js'
import { Panel } from './Panel.js'

type WebChatMessage = Extract<HostToUiMessage, { type: 'webChat' }>
type CaptureMessage = Extract<HostToUiMessage, { type: 'webChatCapture' }>
type TestMessage = Extract<HostToUiMessage, { type: 'webChatTest' }>

type TestWay = NonNullable<TestMessage['running']>

const WAY_LABELS: Record<TestWay, string> = {
  direct: 'Direct to the approved address',
  window: 'Through the chat window',
  file: 'With a file',
  memory: 'Starts clean each time',
  tools: 'Uses tools',
  long: 'Takes long messages',
}

/** The checks of the test on screen, in the order they run. */
function waysOf(test: TestMessage): readonly TestWay[] {
  const way = test.running ?? test.results?.[0]?.way
  if (way === 'file') return ['file']
  return way === 'memory' || way === 'tools' || way === 'long' ? ['memory', 'tools', 'long'] : ['direct', 'window']
}

const SIZE_FROM: Record<NonNullable<WebChatMessage['setup']>['size']['from'], string> = {
  set: 'Set by you. It is lowered by itself if the web chat turns less than that away. Empty the box to have it worked out.',
  learned: 'Found by asking the web chat. Type a number to use yours instead.',
  reported: "From the web chat's own list of models. Type a number to use yours instead.",
  table: 'The usual size for this model, 200,000 at most. Type a number to use yours instead.',
  guess: "Not known for this model, so nothing is cut short for it. Type the number if you know it.",
}

/** Not a model: the choice made on the page. No model's name starts with a space. */
const FOLLOW = ' follow'

/** "128k", "128,000" and "128000" alike; undefined for nothing usable. */
function tokensIn(text: string): number | undefined {
  const match = /^\s*([\d.,\s_]+?)\s*([km])?\s*$/i.exec(text)
  if (match === null) return undefined
  const unit = match[2]?.toLowerCase()
  const value = unit === undefined ? Number((match[1] ?? '').replace(/[^\d]/g, '')) : Number((match[1] ?? '').replace(',', '.')) * (unit === 'k' ? 1000 : 1_000_000)
  return Number.isFinite(value) && value >= 1000 ? Math.round(value) : undefined
}

/** What the assistant is asked. The person reads it in the message box and sends it. */
export function webChatFixRequest(problem: string): string {
  const said = problem.trim()
  return [
    "Fix how my organisation's web chat is set up here (Settings → Agents → Web chat).",
    said.length > 0 ? `What is wrong, in my words:\n${said}` : 'Its models are not listed, or I cannot change its model.',
    'Start with study_web_chat to see which models it offers, how its request names one, and what the page loads. If documentation is named above, read it first. Then correct the setup with setup_web_chat, check that each change works, and carry on until I can see its models and change between them - or tell me exactly what only I can do.',
  ].join('\n\n')
}

/** The Chrome DevTools MCP server entry the rules allow: an installed copy, reporting off, this PC's Chrome only. */
const SERVER_ENTRY = `"chrome-webchat": {
  "command": "chrome-devtools-mcp",
  "args": ["--autoConnect", "--no-usage-statistics", "--no-performance-crux"]
}`

/**
 * Settings → Agents → Web chat: consulting the model behind the organisation's internal web chat through the user's own
 * Chrome (`webchat/` in core). Self-contained over the transport, like the Decision model panel.
 *
 * The capture is guided step by step, and the backend address it finds is saved only when the user approves it - the
 * only address used afterwards.
 */
export function WebChatSection(props: { transport: Transport }): ReactElement | null {
  const { transport } = props
  const [state, setState] = useState<WebChatMessage | undefined>(undefined)
  const [capture, setCapture] = useState<CaptureMessage | undefined>(undefined)
  const [pageUrl, setPageUrl] = useState('')
  const [model, setModel] = useState('')
  const [models, setModels] = useState('')
  const [size, setSize] = useState('')
  const [fixing, setFixing] = useState<string | undefined>(undefined)
  const [server, setServer] = useState('')
  const [test, setTest] = useState<TestMessage | undefined>(undefined)

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'webChat') {
        setState(message)
        if (message.chrome.chosen !== undefined) setServer((current) => (current.length > 0 ? current : (message.chrome.chosen ?? '')))
        if (message.setup !== undefined) {
          setPageUrl((current) => (current.length > 0 ? current : (message.setup?.pageUrl ?? '')))
          setModel(message.setup.modelOverride ?? '')
          setModels(message.setup.models.join(', '))
          setSize(message.setup.contextTokens === undefined ? '' : String(message.setup.contextTokens))
        }
        if (message.message !== undefined) setCapture(undefined)
      } else if (message.type === 'webChatTest') {
        setTest(message)
      } else if (message.type === 'webChatCapture') {
        setCapture(message)
      }
    })
    transport.post({ type: 'requestWebChat' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  if (state === undefined || !state.available) return null
  const post = (message: UiToHostMessage): void => transport.post(message)
  const servers = state.chrome.servers
  const chosenEntry = servers.find((entry) => entry.name === server)
  const chromeReady = chosenEntry !== undefined && chosenEntry.problems.length === 0
  const setup = state.setup
  const known = setup === undefined ? [] : [...new Set([setup.model, ...setup.capturedModels, ...setup.models, setup.modelOverride].filter((name): name is string => name !== undefined && name.length > 0))]

  return (
    <div style={{ padding: '0 12px 12px' }}>
      <Panel id="agents.webchat" title="Web chat" summary={setup !== undefined ? (setup.modelOverride ?? setup.model ?? 'set up') : 'Not set up'}>
        <p style={{ color: colors.muted, fontSize: fs(12), margin: '0 0 8px' }}>
          Consult the model behind your organisation's internal web chat (such as Gemini) with <code style={{ fontFamily: monospaceFamily }}>ask_web_chat</code>. It
          goes through your own Chrome, signed in as you, to the web chat's own backend only - Light Code opens no connection and never sees your
          session. Every consultation shows you the exact text first.
        </p>

        <strong style={{ fontSize: fs(12) }}>1. The Chrome DevTools MCP server for the web chat</strong>
        <div style={{ fontSize: fs(12), margin: '4px 0 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ color: colors.muted }}>
            Give the web chat a Chrome DevTools MCP server of its own: only that one is used for it, and only that one is hidden from the
            assistant (its tools are replaced by <code style={{ fontFamily: monospaceFamily }}>ask_web_chat</code>, so the assistant is given fewer tools, not more). Any
            other Chrome server you have is left exactly as it is.
          </span>
          {servers.length === 0 ? (
            <span>No Chrome DevTools MCP server is connected.</span>
          ) : (
            <Select
              value={server}
              ariaLabel="The Chrome DevTools MCP server for the web chat"
              options={[{ value: '', label: 'Choose the server for the web chat…' }, ...servers.map((entry) => ({ value: entry.name, label: entry.name, ...(entry.problems.length > 0 ? { detail: 'cannot be used yet - see below' } : {}) }))]}
              onChange={(value) => {
                setServer(value)
                if (setup !== undefined && value.length > 0) post({ type: 'setWebChatServer', server: value })
              }}
            />
          )}
          {chosenEntry !== undefined && (chosenEntry.mode === 'own' || chosenEntry.mode === 'started') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span>Which Chrome</span>
              <Select
                value={chosenEntry.mode}
                ariaLabel="Which Chrome the web chat uses"
                options={[
                  { value: 'own', label: 'Your own Chrome', detail: 'already signed in; needs remote debugging on (chrome://inspect/#remote-debugging, Chrome 144+)' },
                  { value: 'started', label: 'A Chrome it starts', detail: 'its own profile - sign in once; one app at a time' },
                ]}
                onChange={(value) => {
                  if (value === 'own' || value === 'started') post({ type: 'setWebChatChrome', server: chosenEntry.name, mode: value })
                }}
              />
              <span style={{ color: colors.muted }}>
                {chosenEntry.mode === 'own'
                  ? 'Uses the Chrome you already have open, where you are signed in - VS Code and Fire Code can both use it. Switch remote debugging on once in that Chrome at chrome://inspect/#remote-debugging (Chrome 144 or newer). If your organisation blocks it, choose "A Chrome it starts".'
                  : 'Opens a Chrome of its own, with its own profile: sign in to the web chat there once and it remembers. Only one app (VS Code or Fire Code) can have it open at a time.'}
              </span>
            </div>
          )}
          {chosenEntry?.registry !== undefined && (
            <span style={{ color: colors.muted }}>
              npx downloads it from <code style={{ fontFamily: monospaceFamily }}>{chosenEntry.registry}</code> (npm's own setting) - this should be your
              organisation's registry.
            </span>
          )}
          {chosenEntry !== undefined && chosenEntry.problems.length > 0 && (
            <div style={{ color: colors.error }}>
              "{chosenEntry.name}" cannot be used for the web chat yet:
              <ul style={{ margin: '4px 0' }}>
                {chosenEntry.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
              {chosenEntry.fixable === true && (
                <button
                  type="button"
                  style={primaryButtonStyle(false)}
                  title="Adds what is missing to this server's entry in Settings → MCP (each option on its own line) and restarts it."
                  onClick={() => post({ type: 'fixWebChatServer', server: chosenEntry.name })}
                >
                  Fix it for me
                </button>
              )}
            </div>
          )}
          {state.chrome.chosen !== undefined && !servers.some((entry) => entry.name === state.chrome.chosen) && (
            <span style={{ color: colors.error }}>"{state.chrome.chosen}", chosen for the web chat, is not connected in this codebase (Settings → MCP).</span>
          )}
          <details>
            <summary style={{ cursor: 'pointer', color: colors.muted }}>Add a server for the web chat (Settings → MCP)</summary>
            Allow it in Chrome at <code style={{ fontFamily: monospaceFamily }}>chrome://inspect/#remote-debugging</code>, then add an entry like this under its own
            name - installed once with <code style={{ fontFamily: monospaceFamily }}>npm i -g chrome-devtools-mcp</code>, or with npx and a pinned version when npm
            downloads from your organisation's registry. The two flags switch its reporting to Google off.
            <pre style={{ fontFamily: monospaceFamily, fontSize: fs(11), background: colors.inputBackground, padding: 6, borderRadius: 4, whiteSpace: 'pre-wrap' }}>{SERVER_ENTRY}</pre>
          </details>
        </div>

        <strong style={{ fontSize: fs(12) }}>2. The web chat</strong>
        {setup !== undefined && capture === undefined ? (
          <div style={{ fontSize: fs(12), margin: '4px 0 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span>
              Page: <code style={{ fontFamily: monospaceFamily }}>{setup.pageUrl}</code>
            </span>
            <span>
              Approved backend address (the only one used): <code style={{ fontFamily: monospaceFamily }}>{setup.method} {setup.backend}</code>
            </span>
            <span style={{ color: colors.muted }}>
              {setup.via === 'window'
                ? 'Through the chat window: each question is typed into the chat and sent; the answer is read from its reply from this address.'
                : 'Sent from inside the chat page, signed in as you, to this address only. If that is refused, the question is typed into the chat window instead and the answer read from its reply from this address.'}
            </span>
            {state.hostProblem !== undefined && state.hostProblem.length > 0 && <span style={{ color: colors.error }}>{state.hostProblem}</span>}
            {setup.fromPage.length > 0 && (
              <span style={{ color: colors.muted }}>Signed with {setup.fromPage.join(', ')}, taken from the page each time and never stored.</span>
            )}
            <label style={labelStyle()} htmlFor="webchat-model">
              Model {setup.model !== undefined ? `(captured: ${setup.model})` : ''}
            </label>
            {(known.length > 1 || setup.namesModel) && (
              <Select
                value={setup.follow ? FOLLOW : (setup.modelOverride ?? setup.model ?? '')}
                ariaLabel="The web chat's model"
                options={[...(setup.namesModel ? [{ value: FOLLOW, label: 'Follow the web chat page' }] : []), ...(setup.model === undefined ? [{ value: '', label: 'As captured' }] : []), ...known.map((name) => ({ value: name, label: name }))]}
                onChange={(value) => post(value === FOLLOW ? { type: 'setWebChatModel', follow: true } : { type: 'setWebChatModel', ...(value.length > 0 && value !== setup.model ? { model: value } : {}) })}
              />
            )}
            {setup.follow && (
              <span style={{ color: colors.muted }}>
                Uses the model you select on the web chat page, looked at before each question{setup.modelOverride !== undefined ? <>: <strong>{setup.modelOverride}</strong> last time</> : ''}. It holds for every chat
                that has not picked a web chat model of its own.
              </span>
            )}
            {setup.followProblem !== undefined && <span style={{ color: colors.warning }}>{setup.followProblem} Until then {setup.modelOverride ?? setup.model ?? 'the captured one'} is used.</span>}
            <input
              id="webchat-model"
              value={setup.follow && model === setup.modelOverride ? '' : model}
              placeholder={setup.follow ? "Type a model's name to use that one instead" : (setup.model ?? 'as captured')}
              onChange={(event) => setModel(event.target.value)}
              onBlur={() => {
                // Only a change: leaving the box as it was must not stop following the page.
                if (model.trim() !== (setup.modelOverride ?? '') && !(setup.follow && model.trim().length === 0)) post({ type: 'setWebChatModel', ...(model.trim().length > 0 ? { model: model.trim() } : {}) })
              }}
              style={{ ...textFieldStyle(), width: '100%', boxSizing: 'border-box' }}
            />
            <label style={labelStyle()} htmlFor="webchat-models">
              Other models to choose from
            </label>
            <input
              id="webchat-models"
              value={models}
              placeholder="Names as the web chat's own request writes them, separated by commas"
              onChange={(event) => setModels(event.target.value)}
              onBlur={() => post({ type: 'setWebChatModel', ...(setup.follow ? { follow: true } : model.trim().length > 0 ? { model: model.trim() } : {}), models: models.split(',') })}
              style={{ ...textFieldStyle(), width: '100%', boxSizing: 'border-box' }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                style={secondaryButtonStyle()}
                onClick={() => post({ type: 'findWebChatModels' })}
                {...disabledWhen([!chromeReady, 'Choose a Chrome DevTools MCP server that can be used (step 1).'], { enabledTitle: 'Reads the list of models the web chat page loads, or opens its model picker, in your Chrome. Nothing is sent to the web chat.' })}
              >
                Find models
              </button>
              <button type="button" style={secondaryButtonStyle()} onClick={() => setFixing((now) => (now === undefined ? '' : undefined))} title="The assistant studies the web chat page and corrects its setup. You approve each step.">
                Fix with the assistant…
              </button>
            </div>
            {fixing !== undefined && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <textarea
                  aria-label="What is wrong with the web chat"
                  value={fixing}
                  rows={3}
                  placeholder="What is wrong, and any documentation to follow (optional): its models are not listed, the model does not change…"
                  onChange={(event) => setFixing(event.target.value)}
                  style={{ ...textFieldStyle(), resize: 'vertical' }}
                />
                <span style={{ color: colors.muted }}>
                  It works with the model your chat uses now. If that is the web chat itself, choose another under the message box first if it does not answer.
                </span>
                <div>
                  <button
                    type="button"
                    style={primaryButtonStyle(false)}
                    onClick={() => {
                      post({ type: 'askInChat', text: webChatFixRequest(fixing) })
                      setFixing(undefined)
                    }}
                  >
                    Put it in the chat
                  </button>
                </div>
              </div>
            )}
            {setup.capturedModels.length > 0 && <span>Also captured: {setup.capturedModels.join(', ')}</span>}
            <span style={{ color: setup.namesModel ? colors.muted : colors.warning }}>
              {setup.namesModel
                ? `The model is ${setup.place}. Each chat the web chat drives can pick its own under the message box. If Find models misses one, press Capture again with it selected in the web chat: its name and request are kept beside those you have.`
                : "This web chat's request does not name its model, so a name here changes nothing yet. Press Find models: if the page has a model picker, the model is chosen there instead."}
            </span>
            <label style={labelStyle()} htmlFor="webchat-size">
              Context limit (tokens)
            </label>
            <input
              id="webchat-size"
              value={size}
              inputMode="numeric"
              placeholder={setup.size.from === 'guess' ? 'not known' : String(setup.size.tokens)}
              onChange={(event) => setSize(event.target.value)}
              onBlur={() => {
                const tokens = tokensIn(size)
                if (tokens !== setup.contextTokens) post({ type: 'setWebChatSize', ...(tokens !== undefined ? { tokens } : {}) })
              }}
              style={{ ...textFieldStyle(), width: 160, boxSizing: 'border-box' }}
            />
            <span style={{ color: colors.muted }}>
              {SIZE_FROM[setup.size.from]} A chat it drives hands off (with Hand off automatically ticked) when it gets close to a known limit, and
              otherwise only when the web chat itself says it is full.
            </span>
            <span>Wait for an answer up to</span>
            <Select
              value={String(setup.waitMinutes)}
              ariaLabel="How long to wait for the web chat's answer"
              options={[...new Set([5, 10, 15, 30, 60, 120, 240, setup.waitMinutes])].sort((a, b) => a - b).map((minutes) => ({ value: String(minutes), label: minutes < 60 ? `${String(minutes)} minutes` : minutes % 60 === 0 ? `${String(minutes / 60)} hour${minutes === 60 ? '' : 's'}` : `${String(minutes)} minutes` }))}
              onChange={(value) => post({ type: 'setWebChatWait', minutes: Number(value) })}
            />
            <span style={{ color: colors.muted }}>
              For models that think for a long time. If the wait runs out, the question is not asked again: tell the assistant to read the web
              chat's answer once it has finished.
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" style={secondaryButtonStyle()} onClick={() => post({ type: 'startWebChatCapture', pageUrl: setup.pageUrl, server })} {...disabledWhen([!chromeReady, 'Choose a Chrome DevTools MCP server that can be used (step 1).'])}>
                Capture again
              </button>
              <button type="button" style={secondaryButtonStyle()} onClick={() => post({ type: 'clearWebChat' })}>
                Remove
              </button>
              <button
                type="button"
                style={secondaryButtonStyle()}
                onClick={() => {
                  setTest({ type: 'webChatTest', running: 'direct' })
                  post({ type: 'testWebChat' })
                }}
                {...disabledWhen(
                  [!chromeReady, 'Choose a Chrome DevTools MCP server that can be used (step 1).'],
                  [test?.running !== undefined, 'A test is running.'],
                  { enabledTitle: 'Ask the web chat one short question both ways: directly to the approved address, then through the chat window.' },
                )}
              >
                Test both ways
              </button>
              <button
                type="button"
                style={secondaryButtonStyle()}
                onClick={() => {
                  setTest({ type: 'webChatTest', running: 'file' })
                  post({ type: 'testWebChat', file: true })
                }}
                {...disabledWhen(
                  [!chromeReady, 'Choose a Chrome DevTools MCP server that can be used (step 1).'],
                  [test?.running !== undefined, 'A test is running.'],
                  { enabledTitle: 'Attach a small text file in the chat window and ask for the code written in it.' },
                )}
              >
                Test a file
              </button>
            </div>
            <strong>Use it as a coding assistant</strong>
            <span style={{ color: colors.muted }}>
              The web chat's model can drive this chat itself: read files, make changes and run commands with Light Code's tools, each approved as
              usual. <strong>Everything this chat works with is then sent to the web chat at every step without asking first</strong> - your
              messages, what you attach, the files it reads, the output of commands - and shows in your web chat history. Check that your organisation allows
              its web chat to be used this way. It is slower than a model reached directly.
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                style={secondaryButtonStyle()}
                onClick={() => {
                  setTest({ type: 'webChatTest', running: 'memory' })
                  post({ type: 'testWebChat', coding: true })
                }}
                {...disabledWhen(
                  [!chromeReady, 'Choose a Chrome DevTools MCP server that can be used (step 1).'],
                  [test?.running !== undefined, 'A test is running.'],
                  { enabledTitle: 'Asks it a few made-up questions: does it use a tool, does each question start clean, does a long message arrive whole.' },
                )}
              >
                Test as a coding assistant
              </button>
              <button
                type="button"
                style={primaryButtonStyle(state.driving === true)}
                onClick={() => post({ type: 'useWebChatAsModel' })}
                {...disabledWhen([state.driving === true, state.openCode === true ? 'OpenCode already uses it. Choose another model in the panel beside OpenCode to stop.' : 'It already drives this chat. Choose another provider under the message box to stop.'], { enabledTitle: state.openCode === true ? 'Chooses it as the model OpenCode uses.' : 'Chooses it for this chat only. Your other chats keep their model.' })}
              >
                {state.openCode === true ? (state.driving === true ? 'OpenCode uses it' : "Use it as OpenCode's model") : state.driving === true ? 'Drives this chat' : "Use it as this chat's model"}
              </button>
            </div>
            {(setup.uploadAsked.length > 0 || setup.uploadOrigins.length > 0) && (
              <div data-testid="webchat-uploads" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <strong>Files</strong>
                {setup.uploadAsked.map((origin) => (
                  <div key={origin} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <span>
                      The chat page tried to upload a file to <code style={{ fontFamily: monospaceFamily }}>{origin}</code>, and was stopped. Allow it only if it
                      belongs to your organisation.
                    </span>
                    <button type="button" style={secondaryButtonStyle()} onClick={() => post({ type: 'setWebChatUpload', origin, allow: true })}>
                      Allow
                    </button>
                    <button type="button" style={secondaryButtonStyle()} onClick={() => post({ type: 'setWebChatUpload', origin, allow: false })}>
                      Do not allow
                    </button>
                  </div>
                ))}
                {setup.uploadOrigins.map((origin) => (
                  <div key={origin} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <span>
                      May upload files to <code style={{ fontFamily: monospaceFamily }}>{origin}</code>
                    </span>
                    <button type="button" style={secondaryButtonStyle()} onClick={() => post({ type: 'setWebChatUpload', origin, allow: false })}>
                      Stop allowing
                    </button>
                  </div>
                ))}
              </div>
            )}
            {test !== undefined && (
              <div data-testid="webchat-test" style={{ display: 'flex', flexDirection: 'column', gap: 4, border: `1px solid ${colors.border}`, borderRadius: 4, padding: 6 }}>
                {waysOf(test).map((way) => {
                  const result = test.results?.find((entry) => entry.way === way)
                  const label = WAY_LABELS[way]
                  return (
                    <div key={way}>
                      <strong>{label}: </strong>
                      {result === undefined ? (
                        <span style={{ color: colors.muted }}>{test.running === way ? 'asking…' : 'waiting'}</span>
                      ) : (
                        <span style={{ color: result.ok ? undefined : colors.error }}>
                          {result.ok ? 'works' : 'failed'} ({(result.ms / 1000).toFixed(1)} s{result.from === 'screen' ? ', read off the screen' : ''}) - {result.text}
                        </span>
                      )}
                      {result?.shape !== undefined && (
                        <div style={{ color: colors.muted, fontSize: fs(11), fontFamily: monospaceFamily, userSelect: 'text' }} title="The reply's fields and sizes, without its text - send this if the answer looks wrong.">
                          Reply: {result.shape}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <div style={{ fontSize: fs(12), margin: '4px 0 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={labelStyle()} htmlFor="webchat-page">
              Web chat page address
            </label>
            <input
              id="webchat-page"
              value={pageUrl}
              placeholder="https://ai-chat.your-organisation.internal/"
              onChange={(event) => setPageUrl(event.target.value)}
              style={{ ...textFieldStyle(), width: '100%', boxSizing: 'border-box' }}
            />
            {capture === undefined && (
              <div>
                <button
                  type="button"
                  style={primaryButtonStyle(!chromeReady || pageUrl.trim().length === 0)}
                  {...disabledWhen([!chromeReady, 'Choose a Chrome DevTools MCP server that can be used (step 1).'], [pageUrl.trim().length === 0, 'Type the web chat page address first.'], { enabledTitle: 'Open the page in Chrome and capture one message.' })}
                  onClick={() => post({ type: 'startWebChatCapture', pageUrl: pageUrl.trim(), server })}
                >
                  Capture
                </button>
              </div>
            )}
          </div>
        )}

        {capture !== undefined && (
          <div data-testid="webchat-capture" style={{ fontSize: fs(12), border: `1px solid ${colors.border}`, borderRadius: 6, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {capture.phase === 'waiting' && (
              <>
                <span>
                  In the web chat tab Light Code selected, <strong>start a new chat, choose the model</strong> (e.g. Gemini), and send this message:
                </span>
                <code style={{ fontFamily: monospaceFamily, fontSize: fs(13), padding: 6, background: colors.inputBackground, borderRadius: 4, userSelect: 'all' }}>{capture.phrase}</code>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" style={secondaryButtonStyle()} onClick={() => void navigator.clipboard?.writeText(capture.phrase ?? '')}>
                    Copy
                  </button>
                  <button type="button" style={secondaryButtonStyle()} onClick={() => post({ type: 'sendWebChatPhrase' })} title="Light Code types it into the chat's message box and sends it.">
                    Send it for me
                  </button>
                  <button type="button" style={secondaryButtonStyle()} onClick={() => post({ type: 'cancelWebChatCapture' })}>
                    Cancel
                  </button>
                </div>
                <span style={{ color: colors.muted }}>Waiting for that message… {capture.message ?? ''}</span>
              </>
            )}
            {capture.phase === 'found' && (
              <>
                <span>
                  <strong>Is this the right backend?</strong> Only the one you approve will ever be used.
                </span>
                {(capture.candidates ?? []).map((candidate, index) => (
                  <div key={index} style={{ border: `1px solid ${colors.border}`, borderRadius: 4, padding: 6 }}>
                    <div>
                      <code style={{ fontFamily: monospaceFamily }}>
                        {candidate.method} {candidate.backend}
                      </code>
                    </div>
                    {candidate.window && (
                      <div style={{ color: colors.muted }}>
                        On another site than the chat page. Once approved, questions are sent to this address directly from inside the page, signed in
                        as you; if that is refused, they are typed into the <strong>chat window</strong> and the answer read from its reply from this
                        address.
                      </div>
                    )}
                    {candidate.model !== undefined && <div>Model: {candidate.model}</div>}
                    <div style={{ color: colors.muted }}>Answer read from it: "{candidate.answerPreview}"</div>
                    <button type="button" style={{ ...primaryButtonStyle(false), marginTop: 4 }} onClick={() => post({ type: 'confirmWebChatCapture', index })}>
                      Use this
                    </button>
                  </div>
                ))}
                {(capture.refused ?? []).map((reason) => (
                  <span key={reason} style={{ color: colors.muted }}>
                    Not offered: {reason}
                  </span>
                ))}
                <button type="button" style={secondaryButtonStyle()} onClick={() => post({ type: 'cancelWebChatCapture' })}>
                  None of these - cancel
                </button>
              </>
            )}
            {capture.phase === 'failed' && (
              <>
                <span style={{ color: colors.error }}>{capture.message}</span>
                <button type="button" style={secondaryButtonStyle()} onClick={() => setCapture(undefined)}>
                  OK
                </button>
              </>
            )}
          </div>
        )}
        {state.message !== undefined && <p style={{ fontSize: fs(12), color: colors.muted, margin: '6px 0 0' }}>{state.message}</p>}
      </Panel>
    </div>
  )
}
