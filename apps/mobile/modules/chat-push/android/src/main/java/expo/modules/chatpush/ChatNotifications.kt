package expo.modules.chatpush

import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Parcel
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import expo.modules.chatpush.rules.CHAT_MESSAGE
import expo.modules.chatpush.rules.ChatMessagePush
import expo.modules.chatpush.rules.PLAIN
import expo.modules.chatpush.rules.ReplyNotice
import expo.modules.chatpush.rules.Shown
import expo.modules.chatpush.rules.Tray
import expo.modules.notifications.notifications.model.Notification as ExpoNotification
import expo.modules.notifications.notifications.model.NotificationAction
import expo.modules.notifications.notifications.model.NotificationContent
import expo.modules.notifications.notifications.model.NotificationRequest
import expo.modules.notifications.notifications.model.NotificationResponse
import expo.modules.notifications.notifications.presentation.builders.ExpoNotificationBuilder
import expo.modules.notifications.service.NotificationsService
import expo.modules.notifications.service.delegates.ExpoPresentationDelegate
import org.json.JSONObject
import java.util.Date

/** The ones the app makes (`src/lib/push-token.ts`), so what someone chose for them stands. */
private const val CHANNEL = "chat_message"
private const val OTHER_CHANNEL = "default"

/** What `expo-notifications` posts under, beside the identifier: it can then find and clear ours. */
private const val EXPO_ID = 0
private const val NOTICE = "chat-reply-"

/**
 * The notifications of chat messages, and of replies to them. The person, their picture and their words
 * are only in what Android shows: no shortcut, contact or key goes with them, which is what makes a
 * phone suggest someone in its share sheet, search and home screen. A name there can give away that
 * someone uses a support chat.
 */
internal class ChatNotifications(private val context: Context) : Tray {
  private val manager = NotificationManagerCompat.from(context)
  private val expo = ExpoPresentationDelegate(context)

  /** [isUpdate]: in place of what shows of it already, without a sound, or nowhere if they swiped it away. */
  fun show(push: ChatMessagePush, content: Shown<Bitmap>, sentAt: Long, isUpdate: Boolean) {
    if (isInFront(push.conversationId) || (isUpdate && posted(push) == null)) {
      return
    }
    val notification = try {
      messageOf(push, content, sentAt)
    } catch (_: Exception) {
      messageOf(push, PLAIN, sentAt)
    }
    post(push.itemId, notification)
  }

  /** Puts [plain] in place of the words it has just shown, without a sound. */
  fun takeBack(push: ChatMessagePush, plain: Shown<Bitmap>, sentAt: Long) {
    if (posted(push) == null) {
      // Gone already, or so new that Android doesn't list it yet: then it goes, words and all.
      clear(push)
    } else {
      post(push.itemId, messageOf(push, plain, sentAt))
    }
  }

  /**
   * Ends the "sending" that Android shows on a notification once a reply is written on it. With
   * [isTaken] it offers no second one.
   */
  fun settle(push: ChatMessagePush, isTaken: Boolean) {
    if (isTaken) {
      ChatPush.answered += push.itemId
    }
    val there = posted(push) ?: return
    if (isTaken) {
      // On the notification itself: a builder made from it can't take them off.
      there.actions = null
    }
    post(push.itemId, Notification.Builder.recoverBuilder(context, there).setOnlyAlertOnce(true).build())
  }

  override fun show(notice: ReplyNotice, conversationId: String?, key: String) {
    if (conversationId != null && isInFront(conversationId)) {
      // The chat itself says how their message ended.
      return
    }
    val data = JSONObject().put("type", CHAT_MESSAGE).putOpt("conversationId", conversationId)
    val identifier = NOTICE + key
    val builder = builder(identifier, data, System.currentTimeMillis())
      .setContentTitle(PLAIN.title)
      .setContentText(notice.words)
      .setStyle(NotificationCompat.BigTextStyle().bigText(notice.words))
      .setSilent(true)
    if (notice == ReplyNotice.LOCKED) {
      builder.setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
    }
    post(identifier, builder.build())
  }

  override fun clearNotices(keys: List<String>) = keys.forEach { manager.cancel(NOTICE + it, EXPO_ID) }

  fun clearAllNotices() = manager.activeNotifications
    .mapNotNull { it.tag }
    .filter { it.startsWith(NOTICE) }
    .forEach { manager.cancel(it, EXPO_ID) }

  override fun clear(push: ChatMessagePush) = manager.cancel(push.itemId, EXPO_ID)

  override fun clearReadWith(push: ChatMessagePush) = expo.dismissNotifications(
    expo.getAllPresentedNotifications()
      .map { it.notificationRequest }
      .filter { ChatMessagePush.of(it.content.body)?.isReadWith(push) == true }
      .map { it.identifier }
  )

  /** As `suppressedInForeground` has it (`src/lib/notification-suppression.ts`). */
  private fun isInFront(conversationId: String): Boolean =
    ChatPush.openChat == conversationId &&
      ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)

  private fun posted(push: ChatMessagePush): Notification? =
    manager.activeNotifications.find { it.tag == push.itemId && it.id == EXPO_ID }?.notification

  /** Without the permission Android shows nothing, as it does for any push. */
  @SuppressLint("MissingPermission")
  private fun post(identifier: String, notification: Notification) = manager.notify(identifier, EXPO_ID, notification)

  private fun messageOf(push: ChatMessagePush, content: Shown<Bitmap>, sentAt: Long): Notification {
    val builder = builder(push.itemId, push.toJson(), sentAt)
      .setContentTitle(content.title)
      .setContentText(content.body)
      .setPublicVersion(plain(sentAt).build())
    if (content.isFromSomeone) {
      val sender = Person.Builder().setName(content.title)
      // Android shows it once the notification is opened out.
      content.picture?.let { sender.setIcon(IconCompat.createWithBitmap(it)) }
      builder.setStyle(
        // Android asks for a name for the reader too. It would show only beside words of their own.
        NotificationCompat.MessagingStyle(Person.Builder().setName(PLAIN.title).build())
          .addMessage(content.body, sentAt, sender.build())
      )
    }
    if (content.canReply && push.itemId !in ChatPush.answered) {
      builder.addAction(replyTo(push))
    }
    return builder.build()
  }

  /**
   * The intent is only for our own receiver, and holds ids. Android 12 and later has the phone unlocked
   * first; on others the receiver looks (`ReplyReceiver`). No words are suggested: that needs a reader.
   */
  private fun replyTo(push: ChatMessagePush): NotificationCompat.Action {
    val intent = Intent(context, ReplyReceiver::class.java)
      // Only its data tells one message's from another's.
      .setData(Uri.fromParts("xolace-reply", push.itemId, null))
      .putExtra(ReplyReceiver.PUSH, push.toJson().toString())
    // Android writes the reply into it.
    val isMutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    val pending = PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or isMutable)
    return NotificationCompat.Action.Builder(0, "Reply", pending)
      .addRemoteInput(RemoteInput.Builder(ReplyReceiver.TEXT).setLabel("Message").build())
      .setAllowGeneratedReplies(false)
      .setAuthenticationRequired(true)
      .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
      .setShowsUserInterface(false)
      .build()
  }

  /** What every one of ours has. The words are in neither the data nor what a tap hands over. */
  private fun builder(identifier: String, data: JSONObject, at: Long): NotificationCompat.Builder {
    val request = NotificationRequest(identifier, NotificationContent.Builder().setBody(data).build(), null)
    val tapped = NotificationsService.createNotificationResponseIntent(
      context,
      ExpoNotification(request, Date(at)),
      NotificationAction(NotificationResponse.DEFAULT_ACTION_IDENTIFIER, null, true)
    )
    val extras = Bundle()
    extras.putByteArray(ExpoNotificationBuilder.EXTRAS_MARSHALLED_NOTIFICATION_REQUEST_KEY, bytesOf(request))
    return plain(at)
      .addExtras(extras)
      .setAllowSystemGeneratedContextualActions(false)
      .setAutoCancel(true)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setContentIntent(tapped)
      .setDefaults(NotificationCompat.DEFAULT_ALL)
      // On this phone only: a watch gets its copy by way of Google.
      .setLocalOnly(true)
      .setOnlyAlertOnce(true)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
  }

  /** As a locked phone shows it where it hides the rest. */
  private fun plain(at: Long): NotificationCompat.Builder {
    val look = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA).metaData
    val icon = look?.getInt(ExpoNotificationBuilder.META_DATA_DEFAULT_ICON_KEY) ?: 0
    val color = look?.getInt(ExpoNotificationBuilder.META_DATA_DEFAULT_COLOR_KEY) ?: 0
    val builder = NotificationCompat.Builder(context, channel())
      .setContentTitle(PLAIN.title)
      .setContentText(PLAIN.body)
      .setShowWhen(true)
      .setSmallIcon(if (icon == 0) context.applicationInfo.icon else icon)
      .setWhen(at)
    return if (color == 0) builder else builder.setColor(ContextCompat.getColor(context, color))
  }

  private fun channel(): String =
    if (manager.getNotificationChannelCompat(CHANNEL) == null) OTHER_CHANNEL else CHANNEL

  private fun bytesOf(request: NotificationRequest): ByteArray {
    val parcel = Parcel.obtain()
    try {
      request.writeToParcel(parcel, 0)
      return parcel.marshall()
    } finally {
      parcel.recycle()
    }
  }
}
