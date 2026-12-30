package expo.modules.chatpush.rules

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.Executors

class ChatServerTest {
  private class Asked(val method: String, val path: String, val authorization: String?, val body: String)

  private lateinit var server: HttpServer
  private val threads = Executors.newCachedThreadPool()
  private val asked = mutableListOf<Asked>()
  private var answer: (HttpExchange) -> Unit = {}
  private val here get() = mine.copy(url = "http://127.0.0.1:${server.address.port}")

  @Before
  fun open() {
    server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = threads
    server.createContext("/") { exchange ->
      asked += Asked(
        exchange.requestMethod, exchange.requestURI.path, exchange.requestHeaders.getFirst("Authorization"),
        String(exchange.requestBody.readBytes())
      )
      answer(exchange)
    }
    server.start()
  }

  @After
  fun close() {
    server.stop(0)
    threads.shutdownNow()
  }

  private fun says(status: Int, body: String, location: String? = null): (HttpExchange) -> Unit = { exchange ->
    location?.let { exchange.responseHeaders.add("Location", it) }
    exchange.sendResponseHeaders(status, body.toByteArray().size.toLong())
    exchange.responseBody.use { it.write(body.toByteArray()) }
  }

  private fun ask(timeoutMs: Long = 5_000) =
    ChatServer(allowsLocal = true).ask("/chat/push/reply", mapOf("text" to "Hé 👋"), here, timeoutMs)

  @Test
  fun `shows the credential to the address that came with it`() {
    answer = says(200, """{"result":"sent"}""")
    assertEquals("sent", ask()?.body?.getString("result"))
    val one = asked.single()
    assertEquals(listOf("POST", "/chat/push/reply", "Device mine"), listOf(one.method, one.path, one.authorization))
    assertEquals("Hé 👋", JSONObject(one.body).getString("text"))
  }

  @Test
  fun `hears a refusal too`() {
    answer = says(401, """{"result":"refused","code":"unauthorized"}""")
    assertEquals(401, ask()?.status)
  }

  @Test
  fun `follows no redirect`() {
    answer = says(307, "{}", location = "/elsewhere")
    assertEquals(307, ask()?.status)
    assertEquals(listOf("/chat/push/reply"), asked.map { it.path })
  }

  @Test
  fun `an answer that is not ours is none`() {
    answer = says(200, "<html>Sign in to the hotel's Wi-Fi</html>")
    assertNull(ask())
  }

  @Test
  fun `gives up in time, also on an answer that trickles in`() {
    answer = { exchange ->
      exchange.sendResponseHeaders(200, 0)
      exchange.responseBody.use { body ->
        repeat(50) {
          body.write(' '.code)
          body.flush()
          Thread.sleep(100)
        }
      }
    }
    val began = System.nanoTime()
    assertNull(ask(timeoutMs = 400))
    assertTrue(System.nanoTime() - began < 2_000_000_000)
  }

  @Test
  fun `asks over https only`() {
    for (base in listOf("http://xolace.test", "http://127.0.0.1:3211", "https://", "", "file://xolace.test")) {
      assertNull(base, ChatServer.address(base, "/x"))
    }
    assertEquals("https://xolace.test/x", "${ChatServer.address("https://xolace.test", "/x")}")
    // A build for development reaches a backend beside it, and nothing else that way.
    assertNotNull(ChatServer.address("http://10.0.2.2:3211", "/x", allowsLocal = true))
    assertNull(ChatServer.address("http://xolace.test", "/x", allowsLocal = true))
  }

  @Test
  fun `takes no more than there is room for`() {
    assertEquals(3, "abc".byteInputStream().upTo(3)?.size)
    assertNull("abcd".byteInputStream().upTo(3))
  }
}
