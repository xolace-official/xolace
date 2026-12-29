package expo.modules.chatpush.rules

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** Something to show, and whose it is. */
class Owned<out Content>(val content: Content, val owner: String)

/**
 * Shows something whatever happens: the best that [fill] has kept after [firstMs], or [plain]. What it
 * finds after that, until [lastMs], takes its place (`isUpdate`). Google gives a push only seconds, and
 * a phone may stop the app at any moment, so the first one doesn't wait for a slow server.
 *
 * Whoever it is for is asked again each time: they may have signed out since.
 */
fun <Content> showInTime(
  plain: Content,
  store: CredentialStore,
  firstMs: Long,
  lastMs: Long,
  show: (content: Content, isUpdate: Boolean) -> Unit,
  fill: (keep: (Owned<Content>) -> Unit) -> Unit
) {
  val best = java.util.concurrent.atomic.AtomicReference<Owned<Content>?>(null)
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
  fun now(): Content = best.get()?.takeIf { store.isStill(it.owner) }?.content ?: plain

  done.await(firstMs, TimeUnit.MILLISECONDS)
  val first = now()
  show(first, false)
  done.await(lastMs - firstMs, TimeUnit.MILLISECONDS)
  val last = now()
  if (last != first) {
    show(last, true)
  }
}
