package expo.modules.chatpush.rules

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread

/** Something to show, and whose it is. */
class Owned<out Content>(val content: Content, val owner: String)

/** How long a push may wait for its words, and for what comes after them. */
data class Limits(val firstMs: Long, val lastMs: Long)

/** Google gives a push about 10 seconds. */
private val MOST = Limits(firstMs = 3_000, lastMs = 9_000)

/** What a push takes where the server is quick. */
private const val USUAL_MS = 1_000L
private const val STRAIGHT_AFTER_MS = 500L

/**
 * Firebase hands over one push at a time, so each one that waits holds up all behind it, requests and
 * announcements too. What they have waited in a row comes off the next one's time: once the server
 * is slow, the rest show at once with what the phone has.
 */
class PushLine(private val now: () -> Long) {
  private var waited = 0L
  private var endedAt: Long? = null

  @Synchronized
  fun next(show: (Limits) -> Unit) {
    val began = now()
    if (endedAt?.let { began - it > STRAIGHT_AFTER_MS } != false) {
      waited = 0
    }
    try {
      show(Limits(maxOf(0, MOST.firstMs - waited), maxOf(0, MOST.lastMs - waited)))
    } finally {
      val end = now()
      waited += maxOf(0, end - began - USUAL_MS)
      endedAt = end
    }
  }
}

/**
 * Shows something whatever happens: the best that [fill] has kept after the first limit, or [plain].
 * What it finds after that, until the last, takes its place (`isUpdate`). A phone may stop the app at
 * any moment, so the first one doesn't wait for a slow server.
 *
 * Whoever it is for is asked again each time: they may have signed out since.
 */
fun <Content> showInTime(
  plain: Content,
  store: CredentialStore,
  limits: Limits,
  show: (content: Content, isUpdate: Boolean) -> Unit,
  takeBack: (plain: Content) -> Unit,
  fill: (keep: (Owned<Content>) -> Unit) -> Unit
) {
  val best = AtomicReference<Owned<Content>?>(null)
  val done = CountDownLatch(1)
  thread(isDaemon = true, name = "chat-push") {
    try {
      fill(best::set)
    } catch (_: Throwable) {
      // What there is by now shows.
    } finally {
      done.countDown()
    }
  }
  /** What it showed, or null where they signed out meanwhile and it took the words back. */
  fun showBest(isUpdate: Boolean, before: Content? = null): Content? {
    val found = best.get()?.takeIf { store.isStill(it.owner) }
    val content = found?.content ?: plain
    if (content != before) {
      show(content, isUpdate)
    }
    // Asked again once it is there: a sign-out before this may have missed it, and one after finds it.
    // Something still shows: a key store that fails for a moment looks the same.
    if (found != null && !store.isStill(found.owner)) {
      takeBack(plain)
      return null
    }
    return content
  }

  done.await(limits.firstMs, TimeUnit.MILLISECONDS)
  val first = showBest(isUpdate = false) ?: return
  done.await(limits.lastMs - limits.firstMs, TimeUnit.MILLISECONDS)
  showBest(isUpdate = true, before = first)
}
