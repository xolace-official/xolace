package expo.modules.chatpush.rules

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class ReplyShelfTest {
  @get:Rule
  val temporary = TemporaryFolder()
  private val folder get() = File(temporary.root, "chat-replies")
  private val sealer = FakeSealer()

  /** As a new run of the app has it. */
  private fun shelf() = ReplyShelf(folder, sealer)
  private fun keys(shelf: ReplyShelf, owner: String = "me") = shelf.leftBy(owner).map { it.clientId }

  @Test
  fun `is there after the app was killed, to send and for the app`() {
    shelf().start(reply("a"))
    assertEquals(reply("a"), shelf().take("a"))
    assertEquals(listOf(reply("a")), shelf().leftBy("me"))
  }

  @Test
  fun `gives them in the order they were written`() {
    val before = shelf()
    for ((key, at) in listOf("b" to 2L, "c" to 3L, "a" to 1L)) {
      before.start(reply(key, writtenAt = at))
    }
    assertEquals(listOf("a", "b", "c"), keys(shelf()))
  }

  @Test
  fun `the app does not take one that is still being sent`() {
    val shelf = shelf()
    shelf.start(reply("a"))
    assertEquals(emptyList<String>(), keys(shelf))
    shelf.end("a", isDone = false)
    assertEquals(listOf("a"), keys(shelf))

    shelf.start(reply("b"))
    val next = shelf()
    next.take("b")
    assertEquals(listOf("a"), keys(next))
  }

  @Test
  fun `is not sent again by the phone once it was tried to the end`() {
    val shelf = shelf()
    shelf.start(reply("a"))
    shelf.end("a", isDone = false)
    assertNull(shelf.take("a"))
    assertNull(shelf().take("a"))
    assertEquals(listOf("a"), keys(shelf()))
  }

  @Test
  fun `is gone once Xolace or the app has it`() {
    val shelf = shelf()
    shelf.start(reply("a"))
    shelf.end("a", isDone = true)
    shelf.start(reply("b"))
    shelf.end("b", isDone = false)
    shelf.drop(listOf("b"))
    assertEquals(emptyList<String>(), keys(shelf))
    assertEquals(emptyList<String>(), keys(shelf()))
    assertNull(shelf().take("b"))
  }

  @Test
  fun `is not written down again where the app took it over while it was sent`() {
    shelf().start(reply("a"))
    val shelf = shelf()
    assertEquals(listOf("a"), keys(shelf))
    shelf.take("a")
    shelf.drop(listOf("a"))
    shelf.end("a", isDone = false)
    assertEquals(emptyList<String>(), keys(shelf))
    assertEquals(emptyList<String>(), keys(shelf()))
  }

  @Test
  fun `gives nobody else's, and deletes them`() {
    shelf().start(reply("a", "them"))
    val shelf = shelf()
    assertEquals(emptyList<String>(), keys(shelf, "me"))
    assertEquals(emptyList<String>(), keys(shelf, "them"))
  }

  @Test
  fun `nothing is left once they sign out, also of one that is being sent`() {
    val shelf = shelf()
    keys(shelf)
    shelf.start(reply("a"))
    assertTrue(shelf.isStill("a"))
    shelf.wipe()
    assertFalse(shelf.isStill("a"))
    assertNull(shelf.owner)
    shelf.end("a", isDone = false)
    assertFalse(folder.exists())
    assertNull(shelf.take("a"))
  }

  @Test
  fun `knows whose it is without a credential`() {
    assertNull(shelf().owner)
    shelf().leftBy("me")
    assertEquals("me", shelf().owner)
  }

  @Test
  fun `leaves no words on the phone that others can read, and none that open after a wipe`() {
    shelf().start(reply("a"))
    shelf().leftBy("me")
    val files = folder.listFiles().orEmpty()
    assertEquals(setOf("a.reply", "owner"), files.map { it.name }.toSet())
    for (file in files) {
      val text = file.readText()
      assertFalse(text.contains("Words") || text.contains("me\"") || text == "me")
    }
    sealer.forget()
    assertEquals(emptyList<WrittenReply>(), shelf().leftBy("me"))
  }

  @Test
  fun `forgets its key in a wipe`() {
    shelf().start(reply("a"))
    val copy = File(folder, "a.reply").readBytes()
    shelf().wipe()
    folder.mkdirs()
    File(folder, "a.reply").writeBytes(copy)
    assertThrows(UnreadReply::class.java) { shelf().take("a") }
  }

  @Test
  fun `a key cannot leave the folder`() {
    val outside = File(temporary.root, "x.reply").apply { writeText("theirs") }
    val shelf = shelf()
    shelf.start(reply("a"))
    shelf.drop(listOf("../x", "", ".."))
    assertTrue(outside.exists())
    assertTrue(folder.exists())
  }

  @Test
  fun `the app still gets one that the phone could not save`() {
    sealer.isBroken = true
    val shelf = shelf()
    shelf.start(reply("b", writtenAt = 2))
    shelf.start(reply("a", writtenAt = 1))
    assertEquals(emptyList<String>(), keys(shelf))
    assertEquals(reply("a", writtenAt = 1), shelf.take("a"))
    shelf.end("a", isDone = false)
    shelf.end("b", isDone = false)
    assertNull(shelf.take("a"))
    assertEquals(listOf("a", "b"), keys(shelf))
    shelf.drop(listOf("a"))
    assertEquals(listOf("b"), keys(shelf))
    shelf.wipe()
    assertEquals(emptyList<String>(), keys(shelf))
  }

  @Test
  fun `a broken one is passed over`() {
    val shelf = shelf()
    shelf.start(reply("a"))
    shelf.end("a", isDone = false)
    File(folder, "b.reply").writeText("{")
    assertEquals(listOf("a"), keys(shelf))
  }
}
