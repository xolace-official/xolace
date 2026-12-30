package expo.modules.chatpush

import android.graphics.Bitmap
import android.os.SystemClock
import com.google.firebase.messaging.RemoteMessage
import expo.modules.chatpush.rules.ChatMessagePush
import expo.modules.chatpush.rules.Owned
import expo.modules.chatpush.rules.PLAIN
import expo.modules.chatpush.rules.PushLine
import expo.modules.chatpush.rules.Shown
import expo.modules.chatpush.rules.previewOf
import expo.modules.chatpush.rules.showInTime
import expo.modules.notifications.service.ExpoFirebaseMessagingService

/** Longer than any push waits (`PushLine`). */
private const val ASK_MS = 10_000L

/** For the whole app: Firebase may make a new service for the next push. */
private val line = PushLine(SystemClock::elapsedRealtime)

/**
 * Shows what a chat message says in its notification (ADR 0020). The push holds only ids
 * (`convex/chat/push.ts`): this asks Xolace for the words. Every other push goes to
 * `expo-notifications`, untouched.
 *
 * It logs nothing.
 */
class ChatMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val push = if (remoteMessage.notification == null) ChatMessagePush.from(remoteMessage.data) else null
    if (push == null) {
      super.onMessageReceived(remoteMessage)
      return
    }
    val store = ChatPush.store(this)
    val server = ChatPush.server(this)
    val notifications = ChatNotifications(this)
    val sentAt = remoteMessage.sentTime.takeIf { it > 0 } ?: System.currentTimeMillis()

    line.next { limits ->
      showInTime<Shown<Bitmap>>(
        PLAIN, store, limits,
        show = { content, isUpdate -> notifications.show(push, content, sentAt, isUpdate) },
        takeBack = { plain -> notifications.takeBack(push, plain, sentAt) }
      ) { keep ->
        val preview = previewOf(push, store) { path, body, kept -> server.ask(path, body, kept, ASK_MS) }
        if (preview != null) {
          val words: Shown<Bitmap> = preview.shown
          keep(Owned(words, preview.owner))
          val picture = if (words.isFromSomeone) preview.picture?.let { senderPicture(it, ASK_MS) } else null
          if (picture != null) {
            keep(Owned(words.copy(picture = picture), preview.owner))
          }
        }
      }
    }
  }
}
