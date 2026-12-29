package expo.modules.chatpush.rules

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ShowInTimeTest {
  private val store = FakeStore(mine)

  private fun shows(
    firstMs: Long = 100,
    lastMs: Long = 400,
    during: (String) -> Unit = {},
    fill: ((Owned<String>) -> Unit) -> Unit
  ): List<Pair<String, Boolean>> {
    val shown = mutableListOf<Pair<String, Boolean>>()
    showInTime("plain", store, firstMs, lastMs, { content, isUpdate ->
      shown += content to isUpdate
      during(content)
    }, fill)
    return shown
  }

  @Test
  fun `shows once where it is quick, and waits no longer than that`() {
    val began = System.nanoTime()
    assertEquals(listOf("words" to false), shows(firstMs = 5_000, lastMs = 9_000) { it(Owned("words", "me")) })
    assertTrue(System.nanoTime() - began < 2_000_000_000)
  }

  @Test
  fun `shows something at once where it is slow, then the words in its place`() {
    assertEquals(listOf("plain" to false, "words" to true), shows {
      Thread.sleep(200)
      it(Owned("words", "me"))
    })
  }

  @Test
  fun `shows the words before the picture is there`() {
    assertEquals(listOf("words" to false, "picture" to true), shows {
      it(Owned("words", "me"))
      Thread.sleep(200)
      it(Owned("picture", "me"))
    })
  }

  @Test
  fun `shows something, once, where nothing comes, it takes too long or it breaks`() {
    assertEquals(listOf("plain" to false), shows { })
    assertEquals(listOf("plain" to false), shows { throw OutOfMemoryError() })
    assertEquals(listOf("plain" to false), shows(lastMs = 200) {
      Thread.sleep(600)
      it(Owned("words", "me"))
    })
  }

  @Test
  fun `shows no words to whoever has the phone by then`() {
    store.kept = theirs
    assertEquals(listOf("plain" to false), shows { it(Owned("words", "me")) })
    store.kept = another
    assertEquals(listOf("words" to false), shows { it(Owned("words", "me")) })
    store.kept = mine
    // They sign out between the words and the picture.
    assertEquals(
      listOf("words" to false, "plain" to true),
      shows(during = { store.kept = null }) {
        it(Owned("words", "me"))
        Thread.sleep(200)
        it(Owned("picture", "me"))
      }
    )
  }
}
