package expo.modules.chatpush.rules

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class PreviewTest {
  private val river = mapOf(
    "result" to "preview", "conversationId" to "river", "canReply" to true,
    "senderName" to "River", "avatarUrl" to "https://pictures.test/river.png", "text" to "Are you there?"
  )

  private fun look(store: FakeStore, answer: ServerAnswer?) = previewOf(push, store) { _, _, _ -> answer }

  private fun delivered(type: String = "chat_message", more: Map<String, String> = emptyMap()) =
    mapOf("body" to """{"type":"$type","conversationId":"river","itemId":"item","ordinal":7}""") + more

  @Test
  fun `takes a chat message that has no words, and leaves every other push to Expo`() {
    assertEquals(push, ChatMessagePush.from(delivered()))
    for (type in listOf("chat_request", "chat_accepted", "chat_announcement", "badge", "letter_for_you")) {
      assertNull(type, ChatMessagePush.from(delivered(type)))
    }
    // As older builds get it: it says what to show.
    assertEquals(push, ChatMessagePush.from(delivered(more = mapOf("title" to "", "message" to ""))))
    assertNull(ChatMessagePush.from(delivered(more = mapOf("title" to "River"))))
    assertNull(ChatMessagePush.from(delivered(more = mapOf("message" to "Sent you a message"))))
    for (body in listOf("""{"type":"chat_message","conversationId":"river"}""", "chat_message", "[]", "")) {
      assertNull(body, ChatMessagePush.from(mapOf("body" to body)))
    }
    assertNull(ChatMessagePush.from(emptyMap()))
  }

  @Test
  fun `gives the app the same data back`() {
    assertEquals(push, ChatMessagePush.of(push.toJson()))
    val old = push.copy(ordinal = null)
    assertEquals(old, ChatMessagePush.of(old.toJson()))
  }

  @Test
  fun `a picture is read small, and not at all where it is long and thin`() {
    assertEquals(listOf(1, 1, 2, 16), listOf(100, 383, 384, 4000).map { sampleSizeOf(it, it, 192) })
    assertEquals(2, sampleSizeOf(1200, 400, 192))
    for ((width, height) in listOf(65_536 to 256, 256 to 65_536, 0 to 0, -1 to -1)) {
      assertNull(sampleSizeOf(width, height, 192))
    }
  }

  @Test
  fun `a reply reads its chat up to that message`() {
    assertTrue(push.copy(itemId = "x", ordinal = 6).isReadWith(push))
    assertTrue(push.isReadWith(push))
    assertFalse(push.copy(ordinal = 8).isReadWith(push))
    assertFalse(push.copy(conversationId = "ash", ordinal = 6).isReadWith(push))
    assertFalse(push.copy(ordinal = null).isReadWith(push))
    assertFalse(push.isReadWith(push.copy(ordinal = null)))
  }

  @Test
  fun `shows what Xolace gives for the message`() {
    var asked: Triple<String, Map<String, String>, Kept>? = null
    val preview = previewOf(push, FakeStore(mine)) { path, body, kept ->
      asked = Triple(path, body, kept)
      answered(river)
    }
    assertEquals(Triple("/chat/push/preview", mapOf("itemId" to "item"), mine), asked)
    assertEquals(MessagePreview(true, "me", "https://pictures.test/river.png", "River", "Are you there?"), preview)
    assertEquals(Shown<Nothing>("River", "Are you there?", isFromSomeone = true, canReply = true), preview?.shown)
  }

  @Test
  fun `adds nothing to what their setting leaves out`() {
    val nameOnly = look(FakeStore(mine), answered(river - "text" - "avatarUrl"))
    assertEquals(Shown<Nothing>("River", "Sent you a message", isFromSomeone = true, canReply = true), nameOnly?.shown)
    assertNull(nameOnly?.picture)
    val none = look(FakeStore(mine), answered(river - "text" - "avatarUrl" - "senderName"))
    assertEquals(Shown<Nothing>("Xolace", "You have a new message", isFromSomeone = false, canReply = true), none?.shown)
  }

  @Test
  fun `never shows an empty name or empty words, nor words without a name`() {
    val preview = look(FakeStore(mine), answered(river + mapOf("senderName" to "", "text" to " ")))
    assertNotNull(preview)
    assertNull(preview?.senderName)
    assertNull(preview?.text)
    val nameless = look(FakeStore(mine), answered(river - "senderName"))
    assertEquals("You have a new message", nameless?.shown?.body)
  }

  @Test
  fun `offers Reply only where Xolace says so`() {
    for (canReply in listOf(false, null, "true")) {
      assertEquals(false, look(FakeStore(mine), answered(river + ("canReply" to canReply)))?.canReply)
    }
    assertFalse(PLAIN.canReply)
  }

  @Test
  fun `knows no more after any other answer`() {
    val answers = listOf(
      null, answered(mapOf("result" to "fallback")), answered(river + ("result" to "fallback")),
      answered(river, 500), refused("rate_limited", 429), answered(river, 302), answered(emptyMap()),
      answered(river + ("conversationId" to "ash"))
    )
    for (answer in answers) {
      val store = FakeStore(mine)
      assertNull(look(store, answer))
      assertEquals(mine, store.kept)
    }
  }

  @Test
  fun `asks nothing without a credential`() {
    assertNull(previewOf(push, FakeStore(null)) { _, _, _ -> fail("asked").let { null } })
  }

  @Test
  fun `throws away a credential Xolace no longer takes, but not one the app has put there since`() {
    val store = FakeStore(mine)
    assertNull(look(store, refused("unauthorized", 401)))
    assertNull(store.kept)
    store.kept = mine
    previewOf(push, store) { _, _, _ ->
      store.kept = another
      refused("unauthorized", 401)
    }
    assertEquals(another, store.kept)
  }

  @Test
  fun `shows no words once they have signed out`() {
    for (now in listOf(null, theirs, another)) {
      val store = FakeStore(mine)
      val preview = previewOf(push, store) { _, _, _ ->
        store.kept = now
        answered(river)
      }
      // Only the credential is new: it is still them.
      assertEquals(if (now == another) "River" else null, preview?.senderName)
    }
  }

  @Test
  fun `pictures come over https only`() {
    val preview = look(FakeStore(mine), answered(river + ("avatarUrl" to "http://pictures.test/river.png")))
    assertNull(preview?.picture)
    assertEquals("Are you there?", preview?.text)
  }

  @Test
  fun `reads what the app keeps, and no half of it`() {
    val json = """{"credential":"mine","issuedAt":1,"owner":"me","pushToken":"t","url":"https://xolace.test"}"""
    assertEquals(mine, Kept.from(json))
    assertNull(Kept.from("""{"credential":"mine"}"""))
    assertNull(Kept.from("null"))
    assertFalse("mine" in "$mine")
  }
}
