import Foundation

/// A reply written on a notification.
struct WrittenReply: Codable, Equatable {
  /// Made once for it, and the same wherever it is sent from.
  let clientId: String
  let conversationId: String
  /// The message it was written under.
  let itemId: String
  /// The Clerk user who wrote it.
  let owner: String
  let text: String
  /// In milliseconds.
  let writtenAt: Double
}

/**
 Replies that Xolace isn't known to have, until the app's outbox takes them over. Each is on disk
 before it is sent, so one the phone kills halfway isn't lost. They are someone's private words: a
 file each, which a locked phone can write but not read, in no backup, and gone with their chats
 (`resetChatLocalData`). One that couldn't be written, on a full phone, is kept while the app runs.
 */
final class ReplyShelf {
  private let folder: URL
  private let lock = NSLock()
  /// Being sent by this run of the app.
  private var going: Set<String> = []
  private var unwritten: [String: WrittenReply] = [:]

  init(folder: URL) {
    self.folder = folder
  }

  /// Whose chats this phone has, as the app last said.
  var owner: String? {
    locked { try? String(contentsOf: ownerFile, encoding: .utf8) }
  }

  func start(_ reply: WrittenReply) {
    locked {
      going.insert(reply.clientId)
      do {
        try write(JSONEncoder().encode(reply), to: file(reply.clientId))
      } catch {
        unwritten[reply.clientId] = reply
      }
    }
  }

  /// `isDone`: Xolace has it, so the app needn't send it.
  func end(_ clientId: String, isDone: Bool) {
    locked {
      going.remove(clientId)
      if isDone {
        delete(clientId)
      }
    }
  }

  /// False once whoever wrote it has left the phone.
  func isStill(_ clientId: String) -> Bool {
    locked { going.contains(clientId) }
  }

  /// Those for the app to send, now that these are `person`'s chats. Anyone else's are deleted.
  func left(by person: String) -> [WrittenReply] {
    locked {
      try? write(Data(person.utf8), to: ownerFile)
      let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
      let all = files.filter { $0.pathExtension == Self.ending }
        .compactMap { try? JSONDecoder().decode(WrittenReply.self, from: Data(contentsOf: $0)) } + unwritten.values
      for other in all where other.owner != person {
        delete(other.clientId)
      }
      return all.filter { $0.owner == person && !going.contains($0.clientId) }
        .sorted { $0.writtenAt < $1.writtenAt }
    }
  }

  func drop(_ clientIds: [String]) {
    locked { clientIds.forEach(delete) }
  }

  func wipe() {
    locked {
      going = []
      unwritten = [:]
      try? FileManager.default.removeItem(at: folder)
    }
  }

  private static let ending = "reply"
  private var ownerFile: URL { folder.appendingPathComponent("owner") }

  private func file(_ clientId: String) -> URL {
    folder.appendingPathComponent(clientId).appendingPathExtension(Self.ending)
  }

  private func delete(_ clientId: String) {
    unwritten[clientId] = nil
    try? FileManager.default.removeItem(at: file(clientId))
  }

  private func write(_ data: Data, to file: URL) throws {
    var kept = folder
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? FileManager.default.createDirectory(at: kept, withIntermediateDirectories: true)
    try? kept.setResourceValues(values)
    try data.write(to: file, options: [.atomic, .completeFileProtectionUnlessOpen])
  }

  private func locked<T>(_ work: () -> T) -> T {
    lock.lock()
    defer { lock.unlock() }
    return work()
  }
}
