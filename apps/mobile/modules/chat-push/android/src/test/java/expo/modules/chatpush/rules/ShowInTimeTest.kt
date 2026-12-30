package expo.modules.chatpush.rules

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.concurrent.CountDownLatch

/** The waits end by what happens, and never by how fast this computer is. */
class ShowInTimeTest {
  private val store = FakeStore(mine)
  private val long = 60_000L
  private val firstIsShown = CountDownLatch(1)

  private fun shows(
    firstMs: Long = 20,
    lastMs: Long = long,
    during: () -> Unit = {},
    store: CredentialStore = this.store,
    fill: ((Owned<String>) -> Unit) -> Unit
  ): List<Pair<String, Boolean>> {
    val shown = mutableListOf<Pair<String, Boolean>>()
    showInTime("plain", store, Limits(firstMs, lastMs), { content, isUpdate ->
      shown += content to isUpdate
      during()
      firstIsShown.countDown()
    }, { plain -> shown += "$plain, taken back" to true }, fill)
    return shown
  }

  @Test(timeout = 10_000)
  fun `shows once where it is quick, and waits no longer than that`() {
    assertEquals(listOf("words" to false), shows(firstMs = long) { it(Owned("words", "me")) })
  }

  @Test(timeout = 10_000)
  fun `shows something at once where it is slow, then the words in its place`() {
    assertEquals(listOf("plain" to false, "words" to true), shows {
      firstIsShown.await()
      it(Owned("words", "me"))
    })
  }

  @Test(timeout = 10_000)
  fun `shows the words before the picture is there`() {
    assertEquals(listOf("words" to false, "picture" to true), shows(firstMs = 500) {
      it(Owned("words", "me"))
      firstIsShown.await()
      it(Owned("picture", "me"))
    })
  }

  @Test(timeout = 10_000)
  fun `shows something, once, where nothing comes, or it takes too long`() {
    assertEquals(listOf("plain" to false), shows { })
    val never = CountDownLatch(1)
    assertEquals(listOf("plain" to false), shows(lastMs = 40) { never.await() })
    never.countDown()
  }

  @Test(timeout = 10_000)
  fun `a break shows something, and doesn't stop the app`() {
    lateinit var worker: Thread
    val stopping = mutableListOf<Throwable>()
    val shown = shows(firstMs = long) {
      worker = Thread.currentThread()
      worker.setUncaughtExceptionHandler { _, error -> stopping += error }
      throw OutOfMemoryError()
    }
    worker.join()
    assertEquals(listOf("plain" to false), shown)
    assertEquals(emptyList<Throwable>(), stopping)
  }

  @Test(timeout = 10_000)
  fun `shows no words to whoever has the phone by then`() {
    store.kept = theirs
    assertEquals(listOf("plain" to false), shows(firstMs = long) { it(Owned("words", "me")) })
    store.kept = another
    assertEquals(listOf("words" to false), shows(firstMs = long) { it(Owned("words", "me")) })
  }

  @Test(timeout = 10_000)
  fun `takes the words back where they sign out as they are shown`() {
    assertEquals(
      listOf("words" to false, "plain, taken back" to true),
      shows(firstMs = long, during = { store.kept = null }) { it(Owned("words", "me")) }
    )
  }

  @Test(timeout = 10_000)
  fun `takes the picture back too, where someone else has signed in as it is shown`() {
    var times = 0
    assertEquals(
      listOf("words" to false, "picture" to true, "plain, taken back" to true),
      shows(firstMs = 500, during = { if (++times == 2) store.kept = theirs }) {
        it(Owned("words", "me"))
        firstIsShown.await()
        it(Owned("picture", "me"))
      }
    )
  }

  @Test(timeout = 10_000)
  fun `leaves nothing of the words where they sign out before the picture`() {
    // Asked before the words show, after, and before the picture does: signed out by then.
    val answers = ArrayDeque(listOf(mine, mine))
    val leaving = object : CredentialStore {
      override fun read() = answers.removeFirstOrNull()
      override fun delete() = Unit
    }
    assertEquals(listOf("words" to false, "plain" to true), shows(firstMs = 500, store = leaving) {
      it(Owned("words", "me"))
      firstIsShown.await()
      it(Owned("picture", "me"))
    })
  }

  @Test
  fun `a push that waited takes it off the time of those behind it`() {
    var clock = 0L
    val line = PushLine { clock }
    fun takes(ms: Long): Limits {
      lateinit var given: Limits
      line.next {
        given = it
        clock += ms
      }
      return given
    }
    val all = Limits(3_000, 9_000)
    // Quick ones never use it up.
    repeat(20) { assertEquals(all, takes(300)) }
    assertEquals(all, takes(3_000))
    assertEquals(Limits(1_000, 7_000), takes(8_000))
    assertEquals(Limits(0, 0), takes(0))
    // Nothing was waiting: a new line.
    clock += 1_000
    assertEquals(all, takes(0))
  }
}
