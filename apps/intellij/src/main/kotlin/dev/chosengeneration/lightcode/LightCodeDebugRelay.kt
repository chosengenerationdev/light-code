package dev.chosengeneration.lightcode

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationInfo
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.project.Project
import com.intellij.openapi.project.ProjectManager
import com.intellij.openapi.startup.ProjectActivity
import com.intellij.ui.ColoredTextContainer
import com.intellij.ui.SimpleTextAttributes
import com.intellij.xdebugger.XDebugSession
import com.intellij.xdebugger.XDebuggerManager
import com.intellij.xdebugger.evaluation.XDebuggerEvaluator
import com.intellij.xdebugger.frame.XCompositeNode
import com.intellij.xdebugger.frame.XDebuggerTreeNodeHyperlink
import com.intellij.xdebugger.frame.XExecutionStack
import com.intellij.xdebugger.frame.XFullValueEvaluator
import com.intellij.xdebugger.frame.XStackFrame
import com.intellij.xdebugger.frame.XValue
import com.intellij.xdebugger.frame.XValueChildrenList
import com.intellij.xdebugger.frame.XValueNode
import com.intellij.xdebugger.frame.XValuePlace
import com.intellij.xdebugger.frame.presentation.XValuePresentation
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import javax.swing.Icon

/**
 * Serves the IDE's debugger to Fire Code, Fire Open Code and the Light Code host on this machine - the JetBrains half of
 * what the VS Code extension does over its Copilot relay (`lmRelay.ts`): `debug` reads the paused program (stack,
 * variables, a variable opened up), `debugEvaluate` evaluates one expression in the paused frame. Asked for so an agent
 * can investigate a program paused in IntelliJ or PyCharm, any language their debugger handles.
 *
 * **Only this Windows user can use it.** The JVM has no named-pipe server, so this listens on 127.0.0.1 (never another
 * address) and records `{port, token}` in `%LOCALAPPDATA%\light-code\ide-debug`, in the user's own profile. Every
 * request must carry the token, compared in constant time; without it the connection is closed unanswered. It serves
 * the debugger only, and its folder is not the one model requests are read from.
 *
 * Read-only apart from `debugEvaluate`, which the agent's side gates as a command with the literal expression shown.
 */
@Service(Service.Level.APP)
class LightCodeDebugRelay : Disposable {
  private val log = Logger.getInstance(LightCodeDebugRelay::class.java)
  private val gson = Gson()
  private val token = ByteArray(32).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
  private val server = ServerSocket(0, 16, InetAddress.getLoopbackAddress())
  private val file: File = File(relayDir(), "jetbrains-${ProcessHandle.current().pid()}-${server.localPort}.json")
  @Volatile private var closed = false

  init {
    try {
      relayDir().mkdirs()
      file.writeText(gson.toJson(mapOf("port" to server.localPort, "token" to token, "pid" to ProcessHandle.current().pid(), "startedAt" to System.currentTimeMillis())))
    } catch (error: Exception) {
      log.warn("Light Code could not record its debugger relay: ${error.message}")
    }
    Thread({ acceptLoop() }, "Light Code debug relay").apply { isDaemon = true }.start()
  }

  private fun acceptLoop() {
    while (!closed) {
      val socket = try { server.accept() } catch (_: Exception) { if (closed) return else continue }
      Thread({ answer(socket) }, "Light Code debug relay request").apply { isDaemon = true }.start()
    }
  }

  private fun answer(socket: Socket) {
    socket.use {
      it.soTimeout = 10_000
      val line = BufferedReader(InputStreamReader(it.getInputStream(), StandardCharsets.UTF_8)).readLine() ?: return
      if (line.length > 1_000_000) return
      val request = try { JsonParser.parseString(line).asJsonObject } catch (_: Exception) { return }
      val given = request.get("token")?.takeIf { t -> t.isJsonPrimitive }?.asString ?: return
      if (!MessageDigest.isEqual(given.toByteArray(), token.toByteArray())) return
      val reply: Map<String, Any?> = try {
        when (request.get("op")?.asString) {
          "debug" -> mapOf("debug" to snapshot(request.getAsJsonObject("request"), folderOf(request)))
          "debugEvaluate" -> mapOf("evaluation" to evaluate(request.get("expression")?.asString ?: "", request.get("frame")?.asInt ?: 0, folderOf(request)))
          else -> mapOf("error" to "This IDE serves only its debugger.")
        }
      } catch (error: Exception) {
        mapOf("error" to (error.message ?: error.toString()))
      }
      val out = OutputStreamWriter(it.getOutputStream(), StandardCharsets.UTF_8)
      out.write(gson.toJson(reply) + "\n")
      out.flush()
    }
  }

  /** The asking chat's codebase folder, when it sent one. */
  private fun folderOf(request: JsonObject): String? = request.get("folder")?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { it.isNotBlank() }

  /** The project folder is the codebase, holds it, or sits inside it - compared as Windows does, without case. */
  private fun sameCodebase(projectPath: String?, folder: String?): Boolean {
    if (projectPath == null || folder == null) return false
    fun norm(value: String): String = File(value).absoluteFile.normalize().path.trimEnd('\\', '/').let { if (File.separatorChar == '\\') it.lowercase() else it }
    val a = norm(projectPath)
    val b = norm(folder)
    return a == b || b.startsWith(a + File.separator) || a.startsWith(b + File.separator)
  }

  /**
   * The session to read. Asked for: "read debug session under intellij or pycharm ... based on current codebase" - one
   * paused in the asking chat's project first, then any in that project, then one paused anywhere, then any.
   */
  private fun session(folder: String?): XDebugSession? {
    val sessions = ProjectManager.getInstance().openProjects.filter { !it.isDisposed }.flatMap { XDebuggerManager.getInstance(it).debugSessions.toList() }
    val mine = sessions.filter { sameCodebase(it.project.basePath, folder) }
    return mine.firstOrNull { it.isSuspended } ?: mine.firstOrNull() ?: sessions.firstOrNull { it.isSuspended } ?: sessions.firstOrNull()
  }

  private fun snapshot(request: JsonObject?, folder: String?): Map<String, Any?>? {
    val session = session(folder) ?: return null
    val result = linkedMapOf<String, Any?>(
      "sessionName" to session.sessionName,
      "sessionType" to languageOf(session),
      "ide" to ApplicationInfo.getInstance().fullApplicationName,
      "recentOutput" to emptyList<String>(),
    )
    session.project.basePath?.let { result["folder"] = it }
    session.runProfile?.name?.let { result["program"] = it }
    if (!session.isSuspended) return result
    val stack = session.suspendContext?.activeExecutionStack ?: return result
    val frames = frames(stack, MAX_FRAMES)
    result["stopped"] = mapOf(
      "reason" to "breakpoint",
      "description" to "Paused in ${session.sessionName}",
      "frames" to frames.mapIndexed { index, frame -> describeFrame(frame, withVariables = index < FRAMES_WITH_VARIABLES) },
    )
    val expand = request?.get("expand")?.takeIf { it.isJsonPrimitive }?.asString
    if (!expand.isNullOrBlank()) {
      val index = request.get("frame")?.takeIf { it.isJsonPrimitive }?.asInt ?: 0
      val depth = (request.get("depth")?.takeIf { it.isJsonPrimitive }?.asInt ?: 2).coerceIn(1, 4)
      result["expanded"] = expandPath(frames.getOrNull(index), expand, index, depth)
    }
    return result
  }

  private fun languageOf(session: XDebugSession): String {
    val name = session.debugProcess.javaClass.name.lowercase()
    return when {
      "python" in name || ".py" in name -> "python"
      "javascript" in name || "nodejs" in name -> "node"
      "kotlin" in name -> "kotlin"
      "java" in name || "jdi" in name -> "java"
      "go" in name -> "go"
      else -> "jetbrains"
    }
  }

  private fun frames(stack: XExecutionStack, max: Int): List<XStackFrame> {
    val collected = mutableListOf<XStackFrame>()
    stack.topFrame?.let { collected.add(it) }
    val future = CompletableFuture<Unit>()
    stack.computeStackFrames(1, object : XExecutionStack.XStackFrameContainer {
      override fun addStackFrames(stackFrames: List<XStackFrame>, last: Boolean) {
        synchronized(collected) { collected.addAll(stackFrames) }
        if (last || collected.size >= max) future.complete(Unit)
      }
      override fun errorOccurred(errorMessage: String) { future.complete(Unit) }
      override fun isObsolete(): Boolean = future.isDone
    })
    runCatching { future.get(WAIT_SECONDS, TimeUnit.SECONDS) }
    return synchronized(collected) { collected.take(max) }
  }

  private fun describeFrame(frame: XStackFrame, withVariables: Boolean): Map<String, Any?> {
    val text = StringBuilder()
    frame.customizePresentation(object : ColoredTextContainer {
      override fun append(fragment: String, attributes: SimpleTextAttributes) { text.append(fragment) }
      override fun append(fragment: String, attributes: SimpleTextAttributes, tag: Any?) { text.append(fragment) }
      override fun setIcon(icon: Icon?) {}
      override fun setToolTipText(text: String?) {}
    })
    val described = linkedMapOf<String, Any?>("name" to text.toString().ifBlank { "frame" })
    frame.sourcePosition?.let { position ->
      described["file"] = position.file.path
      described["line"] = position.line + 1
    }
    described["scopes"] = if (withVariables) listOf(mapOf("name" to "Variables", "variables" to children(frame).take(MAX_VARIABLES).map { (name, value) ->
      val shown = present(value)
      linkedMapOf("name" to name, "value" to shown.value).apply { shown.type?.let { put("type", it) } }
    })) else emptyList()
    return described
  }

  private class Shown(val value: String, val type: String?, val hasChildren: Boolean)

  /** What the Variables view would show for a value, read through the debugger. */
  private fun present(value: XValue): Shown {
    val future = CompletableFuture<Shown>()
    value.computePresentation(object : XValueNode {
      override fun setPresentation(icon: Icon?, type: String?, value: String, hasChildren: Boolean) {
        future.complete(Shown(value, type, hasChildren))
      }
      override fun setPresentation(icon: Icon?, presentation: XValuePresentation, hasChildren: Boolean) {
        val text = StringBuilder()
        presentation.renderValue(object : XValuePresentation.XValueTextRenderer {
          override fun renderValue(value: String) { text.append(value) }
          override fun renderValue(value: String, key: com.intellij.openapi.editor.colors.TextAttributesKey) { text.append(value) }
          override fun renderStringValue(value: String) { text.append('"').append(value).append('"') }
          override fun renderStringValue(value: String, additionalSpecialCharsToHighlight: String?, maxLength: Int) { text.append('"').append(value.take(maxLength)).append('"') }
          override fun renderNumericValue(value: String) { text.append(value) }
          override fun renderKeywordValue(value: String) { text.append(value) }
          override fun renderComment(comment: String) { text.append(' ').append(comment) }
          override fun renderSpecialSymbol(symbol: String) { text.append(symbol) }
          override fun renderError(error: String) { text.append(error) }
        })
        future.complete(Shown(text.toString(), presentation.type, hasChildren))
      }
      override fun setFullValueEvaluator(fullValueEvaluator: XFullValueEvaluator) {}
      override fun isObsolete(): Boolean = future.isDone
    }, XValuePlace.TREE)
    return runCatching { future.get(WAIT_SECONDS, TimeUnit.SECONDS) }.getOrElse { Shown("(not shown in time)", null, false) }
  }

  /** A container's children - a frame's variables, an object's fields - in the debugger's order. */
  private fun children(container: Any): List<Pair<String, XValue>> {
    val collected = mutableListOf<Pair<String, XValue>>()
    val future = CompletableFuture<Unit>()
    val node = object : XCompositeNode {
      override fun addChildren(children: XValueChildrenList, last: Boolean) {
        synchronized(collected) { for (i in 0 until children.size()) collected.add(children.getName(i) to children.getValue(i)) }
        if (last) future.complete(Unit)
      }
      override fun tooManyChildren(remaining: Int) { future.complete(Unit) }
      override fun setAlreadySorted(alreadySorted: Boolean) {}
      override fun setErrorMessage(errorMessage: String) { future.complete(Unit) }
      override fun setErrorMessage(errorMessage: String, link: XDebuggerTreeNodeHyperlink?) { future.complete(Unit) }
      override fun setMessage(message: String, icon: Icon?, attributes: SimpleTextAttributes, link: XDebuggerTreeNodeHyperlink?) {}
      override fun isObsolete(): Boolean = future.isDone
    }
    when (container) {
      is XStackFrame -> container.computeChildren(node)
      is XValue -> container.computeChildren(node)
      else -> return emptyList()
    }
    runCatching { future.get(WAIT_SECONDS, TimeUnit.SECONDS) }
    return synchronized(collected) { collected.toList() }
  }

  private fun expandPath(frame: XStackFrame?, path: String, index: Int, depth: Int): Map<String, Any?> {
    val result = linkedMapOf<String, Any?>("path" to path, "frame" to index)
    if (frame == null) return result.apply { put("lines", emptyList<String>()); put("error", "There is no frame $index.") }
    var current: Any = frame
    for (part in path.split('.').filter { it.isNotBlank() }) {
      val next = children(current).firstOrNull { it.first == part }?.second
        ?: return result.apply { put("lines", emptyList<String>()); put("error", "\"$part\" was not found in $path.") }
      current = next
    }
    val lines = mutableListOf<String>()
    fun walk(value: Any, level: Int) {
      if (lines.size >= MAX_EXPANDED_LINES) return
      for ((name, child) in children(value).take(MAX_VARIABLES)) {
        val shown = present(child)
        lines.add("${"  ".repeat(level)}$name${shown.type?.let { ": $it" } ?: ""} = ${shown.value}")
        if (lines.size >= MAX_EXPANDED_LINES) return
        if (shown.hasChildren && level + 1 < depth) walk(child, level + 1)
      }
    }
    walk(current, 0)
    return result.apply { put("lines", lines) }
  }

  private fun evaluate(expression: String, frameIndex: Int, folder: String?): Map<String, Any?>? {
    val session = session(folder)?.takeIf { it.isSuspended } ?: return null
    val stack = session.suspendContext?.activeExecutionStack ?: return null
    val frame = frames(stack, frameIndex + 1).getOrNull(frameIndex) ?: return mapOf("ok" to false, "error" to "There is no frame $frameIndex.")
    val evaluator = frame.evaluator ?: return mapOf("ok" to false, "error" to "This debugger cannot evaluate expressions here.")
    val future = CompletableFuture<Map<String, Any?>>()
    evaluator.evaluate(expression, object : XDebuggerEvaluator.XEvaluationCallback {
      override fun evaluated(result: XValue) {
        val shown = present(result)
        val lines = if (shown.hasChildren) children(result).take(MAX_VARIABLES).map { (name, child) -> "$name = ${present(child).value}" } else emptyList()
        future.complete(linkedMapOf<String, Any?>("ok" to true, "result" to shown.value.removeSurrounding("\"")).apply {
          shown.type?.let { put("type", it) }
          if (lines.isNotEmpty()) put("children", lines)
        })
      }
      override fun errorOccurred(errorMessage: String) { future.complete(mapOf("ok" to false, "error" to errorMessage)) }
    }, frame.sourcePosition)
    return runCatching { future.get(30, TimeUnit.SECONDS) }.getOrElse { mapOf("ok" to false, "error" to "The debugger did not answer in 30 seconds.") }
  }

  override fun dispose() {
    closed = true
    runCatching { server.close() }
    runCatching { file.delete() }
  }

  companion object {
    private const val MAX_FRAMES = 8
    private const val FRAMES_WITH_VARIABLES = 3
    private const val MAX_VARIABLES = 60
    private const val MAX_EXPANDED_LINES = 400
    private const val WAIT_SECONDS = 5L

    /** Where Light Code's hosts look for IDE debuggers: `defaultIdeDebugDir` in core's `lmRelay.ts`. */
    fun relayDir(): File {
      val local = System.getenv("LOCALAPPDATA")
      return if (local != null && System.getProperty("os.name").lowercase().startsWith("windows")) {
        File(File(local, "light-code"), "ide-debug")
      } else {
        File(File(System.getProperty("user.home"), ".light-code"), "ide-debug")
      }
    }
  }
}

/** Starts the relay with the first project, so a paused program is readable without opening the Light Code panel. */
class LightCodeDebugRelayStarter : ProjectActivity {
  override suspend fun execute(project: Project) {
    service<LightCodeDebugRelay>()
  }
}
