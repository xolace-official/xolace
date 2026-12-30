package expo.modules.chatpush.rules

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class ReplyTest {
  @get:Rule
  val temporary = TemporaryFolder()
  private val folder get() = File(temporary.root, "chat-replies")
  private val store = FakeStore(mine)
  private var reading: () -> Unit = {}
  private val sealer = FakeSealer()
  private var clock = 1_000_000L
  private var answers = listOf<ServerAnswer?>()
  private val asked = mutableListOf<Map<String, String>>()
  private var asks: () -> Unit = {}
  private var ended = 0
  private var onEnded: () -> Unit = {}
  private val tray = FakeTray()

  /** Notices by the key of their reply, and which messages' notifications went. */
  private inner class FakeTray : Tray {
    val notices = mutableMapOf<String, ReplyNotice>()
    val cleared = mutableListOf<String>()
    var chat: String? = "river"
    var showing: () -> Unit = {}
    var clearing: () -> Unit = {}
    override fun show(notice: ReplyNotice, conversationId: String?, key: String) {
      assertEquals(chat, conversationId)
      showing()
      notices[key] = notice
    }
    override fun clearNotices(keys: List<String>) {
      notices -= keys.toSet()
    }
    override fun clear(push: ChatMessagePush) {
      clearing()
      cleared += "${push.itemId} at $clock"
    }
    override fun clearReadWith(push: ChatMessagePush) {
      clearing()
      cleared += "up to ${push.ordinal} at $clock"
    }
  }

  private lateinit var shelf: ReplyShelf

  /** A new run of the app. */
  @Before
  fun restart() {
    shelf = ReplyShelf(folder, sealer)
  }

  /** Each ask takes a second. */
  private fun desk() = ReplyDesk(
    shelf,
    object : CredentialStore by store {
      override fun read() = store.read().also { reading() }
    },
    tray, now = { clock }, pause = { clock += it },
    ask = { path, body, _, timeoutMs ->
      assertEquals("/chat/push/reply", path)
      assertTrue(timeoutMs in REPLY_ASK_MS..10_000)
      asked += body
      clock += 1_000
      asks()
      answers.firstOrNull().also { answers = answers.drop(1) }
    },
    ended = {
      ended += 1
      onEnded()
    }
  )

  private fun take(text: String = "On my way", isLocked: Boolean = false): Pair<Boolean, String?> {
    var key: String? = null
    val taken = desk().take(text, push, isLocked) { key = it }
    return taken to key
  }

  private fun send(key: String?, isAgain: Boolean = false, isStopped: () -> Boolean = { false }) =
    desk().send(key!!, isAgain, isStopped)

  /** Written now, and sent while the server gives these answers in turn. */
  private fun sent(vararg given: ServerAnswer?): String {
    answers = given.toList()
    asked.clear()
    val key = take().second!!
    send(key)
    return key
  }

  private val checking = answered(mapOf("result" to "checking"))
  private val done = answered(mapOf("result" to "sent", "badge" to 3))
  private fun left() = shelf.leftBy("me").map { it.text }

  @Test
  fun `is sent once, says nothing, and clears what it read`() {
    val key = sent(done)
    assertEquals(
      listOf(mapOf("clientId" to key, "conversationId" to "river", "itemId" to "item", "text" to "On my way")),
      asked
    )
    assertTrue(tray.notices.isEmpty())
    assertEquals(listOf("up to 7 at $clock"), tray.cleared)
    assertEquals(emptyList<String>(), left())
    assertEquals(1, ended)
  }

  @Test
  fun `asks again under the same key while it is checked`() {
    sent(checking, null, done)
    assertEquals(3, asked.size)
    assertEquals(1, asked.toSet().size)
    assertTrue(tray.notices.isEmpty())
  }

  @Test
  fun `says that something is in the chat for them`() {
    val key = sent(answered(mapOf("result" to "sent", "openChat" to true)))
    assertEquals(mapOf(key to ReplyNotice.OPEN_CHAT), tray.notices)
    assertEquals(emptyList<String>(), left())
  }

  @Test
  fun `says it wasn't sent where the first answer refuses it, and leaves it for the app`() {
    val codes = listOf(
      refused("cant_send"), refused("not_now"), refused("invalid", 400), refused("rate_limited", 429),
      refused("from a later build")
    )
    for (answer in codes) {
      val key = sent(answer, done)
      assertEquals(1, asked.size)
      assertEquals(ReplyNotice.NOT_SENT, tray.notices[key])
    }
    assertEquals(codes.size, left().size)
    assertEquals(codes.size, tray.cleared.count { it.startsWith("item") })
  }

  @Test
  fun `blocked means not sent at any ask, and the app has nothing to send`() {
    assertEquals(ReplyNotice.NOT_SENT, tray.notices[sent(refused("blocked"))])
    assertEquals(ReplyNotice.NOT_SENT, tray.notices[sent(null, checking, refused("blocked"))])
    assertEquals(emptyList<String>(), left())
  }

  @Test
  fun `is never called unsent once Xolace may have it`() {
    for (before in listOf(checking, null, answered(mapOf("error" to "x"), 500), answered(mapOf("result" to "refused")))) {
      for (after in listOf(refused("cant_send"), refused("not_now"), refused("rate_limited", 429))) {
        assertEquals(ReplyNotice.UNCONFIRMED, tray.notices[sent(before, after)])
      }
    }
    assertEquals(ReplyNotice.UNCONFIRMED, tray.notices[sent(checking, refused("unauthorized", 401))])
  }

  @Test
  fun `stops asking in time where no answer comes, and says that nobody knows`() {
    val began = clock
    val key = sent()
    assertEquals(ReplyNotice.UNCONFIRMED, tray.notices[key])
    assertTrue(asked.size > 1)
    assertTrue(clock - began <= REPLY_MS)
    assertEquals(listOf("On my way"), left())
  }

  @Test
  fun `says that nobody knows where asking breaks`() {
    asks = { throw IllegalStateException() }
    assertEquals(ReplyNotice.UNCONFIRMED, tray.notices[sent(done)])
    assertEquals(listOf("On my way"), left())
  }

  @Test
  fun `throws away a credential Xolace no longer takes`() {
    assertEquals(ReplyNotice.NOT_SENT, tray.notices[sent(refused("unauthorized", 401))])
    assertNull(store.kept)
  }

  @Test
  fun `goes out as nobody else`() {
    val key = take().second
    for (now in listOf(null, theirs)) {
      restart()
      tray.notices.clear()
      store.kept = now
      send(key)
      assertEquals(emptyList<Any>(), asked)
      assertEquals(ReplyNotice.NOT_SENT, tray.notices[key])
      restart()
      shelf.start(reply(key!!, writtenAt = clock))
    }
  }

  @Test
  fun `is kept for whoever's chats these are where there is no credential, and for nobody where they are nobody's`() {
    store.kept = null
    val (taken, key) = take()
    assertTrue(taken)
    assertNull(key)
    assertEquals(listOf(ReplyNotice.NOT_SENT), tray.notices.values.toList())
    shelf.leftBy("me")
    send(take("Later").second)
    assertEquals(listOf("Later"), left())
  }

  @Test
  fun `a locked phone sends nothing, keeps nothing, and says so`() {
    val (taken, key) = take(isLocked = true)
    assertFalse(taken)
    assertNull(key)
    assertEquals(listOf(ReplyNotice.LOCKED), tray.notices.values.toList())
    assertEquals(emptyList<String>(), left())
    // Once, however often they try, and gone once they have unlocked it.
    take(isLocked = true)
    assertEquals(1, tray.notices.size)
    take()
    assertTrue(tray.notices.isEmpty())
  }

  @Test
  fun `is sent, and left for the app, though its file no longer opens`() {
    val key = take().second
    sealer.forget()
    answers = listOf(refused("cant_send"))
    send(key)
    assertEquals(listOf(key), asked.map { it["clientId"] })
    assertEquals(ReplyNotice.NOT_SENT, tray.notices[key])
    assertEquals(listOf("On my way"), left())
  }

  @Test
  fun `is sent after a restart once the phone can open it again`() {
    val key = take().second
    restart()
    sealer.closedFor = 2
    answers = listOf(done)
    send(key, isAgain = true)
    assertEquals(1, asked.size)
    assertTrue(tray.notices.isEmpty())
  }

  @Test
  fun `says that nobody knows where the phone can't open it after a restart, and leaves it for the app`() {
    val key = take().second
    restart()
    sealer.closedFor = 3
    tray.chat = null
    send(key, isAgain = true)
    assertEquals(emptyList<Any>(), asked)
    assertEquals(mapOf(key to ReplyNotice.UNCONFIRMED), tray.notices.toMap())
    assertEquals(listOf("On my way"), left())
    assertEquals(1, ended)

    // Nor is it said to the next person.
    val next = take().second
    restart()
    sealer.closedFor = 3
    tray.notices.clear()
    tray.showing = { shelf.wipe() }
    send(next, isAgain = true)
    assertTrue(tray.notices.isEmpty())
  }

  @Test
  fun `is not kept, sent or spoken of where they sign out just as it is written`() {
    reading = {
      store.kept = null
      shelf.wipe()
    }
    tray.showing = { throw AssertionError("shows a notice") }
    val (taken, key) = take()
    assertTrue(taken)
    assertNull(key)
    assertFalse(folder.exists())
  }

  @Test
  fun `says at once that nobody knows where the phone can't keep it, until the end is known`() {
    sealer.isBroken = true
    val key = take().second
    assertEquals(mapOf(key to ReplyNotice.UNCONFIRMED), tray.notices.toMap())
    answers = listOf(done)
    send(key)
    assertTrue(tray.notices.isEmpty())
  }

  @Test
  fun `ends all the same where nothing can be shown or cleared, and holds up none behind it`() {
    tray.showing = { throw SecurityException() }
    tray.clearing = { throw SecurityException() }
    onEnded = { throw IllegalStateException() }
    sent(refused("cant_send"))
    assertEquals(listOf("On my way"), left())
    sent(done)
    assertEquals(listOf("On my way"), left())
    assertEquals(2, ended)
  }

  @Test
  fun `an empty one is nothing`() {
    assertEquals(false to null, take(" \n"))
    assertTrue(tray.notices.isEmpty())
  }

  @Test
  fun `says it wasn't sent where the phone takes no job for it`() {
    assertTrue(desk().take("On my way", push, isLocked = false) { throw IllegalStateException() })
    assertEquals(listOf(ReplyNotice.NOT_SENT), tray.notices.values.toList())
    assertEquals(listOf("On my way"), left())
  }

  @Test
  fun `is asked about under the same key after the phone stopped the app, and never called unsent then`() {
    val key = take().second
    restart()
    clock += 60_000
    answers = listOf(done)
    send(key, isAgain = true)
    assertEquals(listOf(key), asked.map { it["clientId"] })
    assertTrue(tray.notices.isEmpty())

    val next = take().second
    restart()
    answers = listOf(refused("cant_send"))
    send(next, isAgain = true)
    assertEquals(ReplyNotice.UNCONFIRMED, tray.notices[next])
  }

  @Test
  fun `is not sent by itself long after, and says that nobody knows`() {
    for (later in listOf(STILL_SENDS_MS, 24 * 60 * 60_000L, -60_000L)) {
      val key = take().second
      restart()
      clock += later
      answers = listOf(done)
      send(key, isAgain = true)
      assertEquals(emptyList<Any>(), asked)
      assertEquals(ReplyNotice.UNCONFIRMED, tray.notices[key])
    }
    assertEquals(3, left().size)
  }

  @Test
  fun `asks no longer than that where it began late`() {
    val key = take().second
    val writtenAt = clock
    restart()
    clock += STILL_SENDS_MS - 10_000
    send(key, isAgain = true)
    assertTrue(asked.isNotEmpty())
    assertTrue(clock - writtenAt <= STILL_SENDS_MS)
  }

  @Test
  fun `leaves it to the app once the phone wants its time back, and is not tried again by the job`() {
    val key = take().second
    answers = listOf(checking, done, done)
    send(key) { asked.isNotEmpty() }
    assertEquals(1, asked.size)
    assertEquals(ReplyNotice.UNCONFIRMED, tray.notices[key])
    tray.notices.clear()
    restart()
    send(key, isAgain = true)
    assertEquals(1, asked.size)
    assertTrue(tray.notices.isEmpty())
    assertEquals(listOf("On my way"), left())
  }

  @Test
  fun `nothing is left or said for the next person where they sign out while it is sent`() {
    for (answer in listOf(done, refused("cant_send"), null, answered(mapOf("result" to "sent", "openChat" to true)))) {
      asks = {
        store.kept = null
        shelf.wipe()
      }
      // Not for a moment either.
      tray.showing = { throw AssertionError("shows a notice") }
      store.kept = mine
      sent(answer)
      assertFalse(folder.exists())
    }
    assertEquals(emptyList<String>(), tray.cleared)
    assertEquals(0, ended)
  }

  @Test
  fun `takes a notice back where they sign out as it is shown`() {
    tray.showing = { shelf.wipe() }
    sent(refused("cant_send"))
    assertTrue(tray.notices.isEmpty())
    // Also the one that is there before it is sent.
    sealer.isBroken = true
    take()
    assertTrue(tray.notices.isEmpty())
  }

  @Test
  fun `stops once they have signed out while it was checked`() {
    val key = take().second
    answers = listOf(checking, done)
    asks = { store.kept = null }
    send(key)
    assertEquals(1, asked.size)
    assertEquals(ReplyNotice.UNCONFIRMED, tray.notices[key])
  }

  @Test
  fun `takes the notification away only once Android lets it`() {
    clock = 5_000_000
    val key = take().second
    answers = listOf(done)
    asks = { clock -= 900 }
    send(key)
    assertEquals(listOf("up to 7 at 5004000"), tray.cleared)
  }

  @Test
  fun `hides the words from logs`() {
    assertFalse("${reply("a")}".contains("Words"))
  }
}
