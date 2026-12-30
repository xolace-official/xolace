package expo.modules.chatpush.rules

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class ServerAnswer(val status: Int, val body: JSONObject)

/** A route, its body, and the credential to show it. Null: no answer came, or none that makes sense. */
typealias AskXolace = (path: String, body: Map<String, String>, kept: Kept) -> ServerAnswer?

/** The same, with how long it may take. */
typealias AskXolaceInTime = (path: String, body: Map<String, String>, kept: Kept, timeoutMs: Long) -> ServerAnswer?

/**
 * Asks the address that came with the credential, and no other: a redirect counts as an answer, so
 * the credential goes nowhere else. Nothing of it is kept on the phone, or logged.
 * [allowsLocal]: a build for development may reach a backend on the Mac beside it.
 */
class ChatServer(private val allowsLocal: Boolean = false) {
  fun ask(path: String, body: Map<String, String>, kept: Kept, timeoutMs: Long): ServerAnswer? {
    val url = address(kept.url, path, allowsLocal) ?: return null
    val sent = JSONObject(body).toString().toByteArray()
    return fetch(url, timeoutMs) { connection ->
      connection.instanceFollowRedirects = false
      connection.requestMethod = "POST"
      connection.setRequestProperty("Authorization", "Device ${kept.credential}")
      connection.setRequestProperty("Content-Type", "application/json")
      connection.doOutput = true
      // Not streamed: Java then keeps a 401 to itself.
      connection.outputStream.use { it.write(sent) }
      val status = connection.responseCode
      val stream = if (status < 400) connection.inputStream else connection.errorStream
      ServerAnswer(status, JSONObject(String(stream.use { it.upTo(MOST_ANSWER_BYTES) }!!)))
    }
  }

  companion object {
    private const val MOST_ANSWER_BYTES = 1024 * 1024
    private val LOCAL = setOf("10.0.2.2", "127.0.0.1", "localhost")

    fun address(base: String, path: String, allowsLocal: Boolean = false): URL? = try {
      val address = URI(base + path)
      val isSafe = address.scheme == "https" || (allowsLocal && address.host in LOCAL)
      if (isSafe && !address.host.isNullOrEmpty()) address.toURL() else null
    } catch (_: Exception) {
      null
    }
  }
}

/** Null when it fails in any way, or isn't done within [timeoutMs], which is for the whole of it. */
internal fun <Answer> fetch(url: URL, timeoutMs: Long, use: (HttpURLConnection) -> Answer?): Answer? {
  val connection = try {
    url.openConnection() as HttpURLConnection
  } catch (_: Exception) {
    return null
  }
  val answer = CompletableFuture<Answer?>()
  // A thread, since its own timeouts start anew with each byte.
  thread(isDaemon = true, name = "chat-push") {
    val got = try {
      connection.connectTimeout = timeoutMs.toInt()
      connection.readTimeout = timeoutMs.toInt()
      connection.useCaches = false
      use(connection)
    } catch (_: Throwable) {
      null
    }
    answer.complete(got)
    connection.disconnect()
  }
  return try {
    answer.get(timeoutMs, TimeUnit.MILLISECONDS)
  } catch (_: Exception) {
    thread(isDaemon = true, name = "chat-push") { connection.disconnect() }
    null
  }
}

/** Null when there is more than [most] of it. */
internal fun InputStream.upTo(most: Int): ByteArray? {
  val all = ByteArrayOutputStream()
  val piece = ByteArray(16 * 1024)
  while (true) {
    val count = read(piece)
    if (count < 0) {
      return all.toByteArray()
    }
    all.write(piece, 0, count)
    if (all.size() > most) {
      return null
    }
  }
}
