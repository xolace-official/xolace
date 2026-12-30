package expo.modules.chatpush

import android.content.ComponentName
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import expo.modules.chatpush.rules.ChatServer
import expo.modules.chatpush.rules.CredentialStore
import expo.modules.chatpush.rules.ReplyDesk
import expo.modules.chatpush.rules.ReplyShelf
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/** What the push code and the app share while the app runs. */
internal object ChatPush {
  private var shelf: ReplyShelf? = null

  /** The chat in front of them, as the app last said. */
  @Volatile
  var openChat: String? = null

  /** The messages replied to on their notification: the picture may still be on its way to it. */
  val answered: MutableSet<String> = ConcurrentHashMap.newKeySet()

  /** A reply has been sent, or given up on. */
  @Volatile
  var onReplyEnded: (() -> Unit)? = null

  /**
   * Whether this build shows chat messages itself. Only the config plugin
   * (`plugins/with-chat-notification-service.js`) puts the service and the receiver in the manifest.
   */
  fun isOn(context: Context): Boolean = try {
    context.packageManager.getReceiverInfo(ComponentName(context, ReplyReceiver::class.java), 0).enabled
  } catch (_: PackageManager.NameNotFoundException) {
    false
  }

  fun store(context: Context): CredentialStore = SecureStoreCredential(context)

  fun server(context: Context): ChatServer {
    val isDebuggable = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    return ChatServer(allowsLocal = isDebuggable)
  }

  /** One for the whole app: it knows which replies are being sent. */
  @Synchronized
  fun shelf(context: Context): ReplyShelf = shelf
    ?: ReplyShelf(File(context.noBackupFilesDir, "chat-replies"), KeyStoreSealer()).also { shelf = it }

  fun desk(context: Context) = ReplyDesk(
    shelf(context),
    store(context),
    ChatNotifications(context),
    now = System::currentTimeMillis,
    pause = Thread::sleep,
    ask = server(context)::ask,
    ended = { onReplyEnded?.invoke() }
  )
}
