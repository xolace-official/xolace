import ExpoModulesCore

extension ReplyShelf {
  static let shared = ReplyShelf(
    folder: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("chat-replies"))
}

/// What the app takes over of the replies written on notifications (`src/ChatPushModule.ts`).
public class ChatPushModule: Module {
  private var watching: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("ChatPush")

    Events("onReplyEnded")

    OnStartObserving {
      self.watching = NotificationCenter.default.addObserver(forName: .chatReplyEnded, object: nil, queue: nil) {
        [weak self] _ in self?.sendEvent("onReplyEnded")
      }
    }

    OnStopObserving {
      self.watching.map(NotificationCenter.default.removeObserver)
      self.watching = nil
    }

    Function("repliesLeftBy") { (owner: String) -> [[String: Any]] in
      ReplyShelf.shared.left(by: owner).map {
        [
          "clientId": $0.clientId,
          "conversationId": $0.conversationId,
          "text": $0.text,
          "writtenAt": $0.writtenAt,
        ]
      }
    }

    Function("dropReplies") { (clientIds: [String]) in
      ReplyShelf.shared.drop(clientIds)
    }

    Function("clearReplyNotices") { (clientIds: [String]) in
      ReplyNotices.clear(clientIds)
    }

    Function("wipeReplies") {
      ReplyShelf.shared.wipe()
      ReplyNotices.clearAll()
    }
  }
}
