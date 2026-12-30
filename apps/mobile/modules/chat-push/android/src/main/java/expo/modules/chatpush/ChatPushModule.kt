package expo.modules.chatpush

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What the app and its push code tell each other (`src/ChatPushModule.ts`). */
class ChatPushModule : Module() {
  /** Null in a build without Chat v1, which has nothing of it. */
  private val contextWithChat: Context?
    get() = appContext.reactContext?.applicationContext?.takeIf(ChatPush::isOn)

  override fun definition() = ModuleDefinition {
    Name("ChatPush")

    Events("onReplyEnded")

    OnStartObserving {
      ChatPush.onReplyEnded = { sendEvent("onReplyEnded") }
    }

    OnStopObserving {
      ChatPush.onReplyEnded = null
    }

    OnDestroy {
      ChatPush.onReplyEnded = null
      ChatPush.openChat = null
    }

    Function("showsMessages") {
      contextWithChat != null
    }

    Function("setOpenChat") { conversationId: String? ->
      ChatPush.openChat = conversationId
    }

    Function("repliesLeftBy") { owner: String ->
      contextWithChat?.let { ChatPush.shelf(it).leftBy(owner) }.orEmpty().map {
        mapOf(
          "clientId" to it.clientId,
          "conversationId" to it.conversationId,
          "text" to it.text,
          "writtenAt" to it.writtenAt.toDouble()
        )
      }
    }

    Function("dropReplies") { clientIds: List<String> ->
      contextWithChat?.let { ChatPush.shelf(it).drop(clientIds) }
    }

    Function("clearReplyNotices") { clientIds: List<String> ->
      contextWithChat?.let { ChatNotifications(it).clearNotices(clientIds) }
    }

    Function("wipeReplies") {
      contextWithChat?.let {
        // First: what is being sent then leaves nothing behind.
        ChatPush.shelf(it).wipe()
        ReplyWorker.stopAll(it)
        ChatNotifications(it).clearAllNotices()
      }
    }
  }
}
