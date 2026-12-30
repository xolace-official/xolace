package expo.modules.chatpush

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import expo.modules.chatpush.rules.ChatMessagePush
import org.json.JSONException
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * Takes a reply written on a notification: keeps it on the phone and starts its job (`ReplyWorker`),
 * since Android gives a receiver only seconds.
 */
class ReplyReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(TEXT)?.toString() ?: return
    val push = try {
      ChatMessagePush.of(JSONObject(intent.getStringExtra(PUSH) ?: return))
    } catch (_: JSONException) {
      null
    } ?: return
    // Before Android 12 a phone may send one while it is locked. Any other way in is held to it too.
    val isLocked = context.getSystemService(KeyguardManager::class.java)?.isDeviceLocked != false

    val app = context.applicationContext
    val pending = goAsync()
    thread(name = "chat-reply") {
      var isTaken = false
      try {
        isTaken = ChatPush.desk(app).take(text, push, isLocked) { ReplyWorker.start(app, it) }
      } catch (_: Exception) {
        // It stays on the notification's own terms: they can write it again.
      } finally {
        try {
          ChatNotifications(app).settle(push, isTaken)
        } catch (_: Exception) {
          // Nothing of it is left to settle.
        }
        pending.finish()
      }
    }
  }

  companion object {
    const val PUSH = "push"
    const val TEXT = "reply"
  }
}
