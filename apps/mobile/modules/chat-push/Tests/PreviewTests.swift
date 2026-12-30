import XCTest

@testable import ChatPushShared

/// The phone's key store, in memory.
final class FakeStore: CredentialStore {
  var kept: Kept?
  init(_ kept: Kept?) { self.kept = kept }
  func read() -> Kept? { kept }
  func delete() { kept = nil }
}

let mine = Kept(credential: "mine", owner: "me", url: "https://xolace.test")
let another = Kept(credential: "another", owner: "me", url: "https://xolace.test")
let push = ChatMessagePush(userInfo: [
  "body": ["type": "chat_message", "conversationId": "river", "itemId": "item", "ordinal": 7]
])!

func answered(_ status: Int = 200, _ body: [String: Any]) -> ServerAnswer {
  ServerAnswer(status: status, body: body)
}

final class PreviewTests: XCTestCase {
  let river: [String: Any] = [
    "result": "preview", "conversationId": "river", "canReply": true,
    "senderName": "River", "avatarUrl": "https://pictures.test/river.png", "text": "Are you there?",
  ]

  func look(_ store: FakeStore, _ answer: ServerAnswer?) async -> MessagePreview? {
    await previewOf(push, store: store) { _, _, _ in answer }
  }

  func testShowsWhatXolaceGivesForTheMessage() async {
    var asked: (String, [String: String], Kept)?
    let preview = await previewOf(push, store: FakeStore(mine)) { path, body, kept in
      asked = (path, body, kept)
      return answered(self.river)
    }
    XCTAssertEqual(asked?.0, "/chat/push/preview")
    XCTAssertEqual(asked?.1, ["itemId": "item"])
    XCTAssertEqual(asked?.2, mine)
    XCTAssertEqual(
      preview,
      MessagePreview(
        canReply: true, owner: "me", picture: URL(string: "https://pictures.test/river.png"),
        senderName: "River", text: "Are you there?"))
  }

  func testAddsNothingToWhatTheirSettingLeavesOut() async {
    let nameOnly = await look(
      FakeStore(mine),
      answered(["result": "preview", "conversationId": "river", "canReply": true, "senderName": "River"]))
    XCTAssertEqual(nameOnly, MessagePreview(canReply: true, owner: "me", picture: nil, senderName: "River", text: nil))
    let nothing = await look(
      FakeStore(mine), answered(["result": "preview", "conversationId": "river", "canReply": false]))
    XCTAssertEqual(nothing, MessagePreview(canReply: false, owner: "me", picture: nil, senderName: nil, text: nil))
  }

  func testNeverShowsAnEmptyNameOrEmptyWords() async {
    var empty = river
    empty["senderName"] = ""
    empty["text"] = " "
    let preview = await look(FakeStore(mine), answered(empty))
    XCTAssertNil(preview?.senderName)
    XCTAssertNil(preview?.text)
    XCTAssertNotNil(preview)
  }

  func testShowsNoNameOnceTheyChoseNone() async {
    let none = await look(FakeStore(mine), answered(["result": "preview", "conversationId": "river", "canReply": true]))
    let words = none?.words(insteadOf: "Sent you a message")
    XCTAssertEqual(words?.title, "Xolace")
    XCTAssertEqual(words?.body, "You have a new message")
  }

  func testShowsWhatThePushSaysUnderANameAlone() async {
    var nameOnly = river
    nameOnly["text"] = nil
    let words = await look(FakeStore(mine), answered(nameOnly))?.words(insteadOf: "Sent you a message")
    XCTAssertEqual(words?.title, "River")
    XCTAssertEqual(words?.body, "Sent you a message")
  }

  func testThePushsOwnWordsStayForAnyOtherAnswer() async {
    var elsewhere = river
    elsewhere["conversationId"] = "ash"
    var fallback = river
    fallback["result"] = "fallback"
    for answer in [
      nil, answered(["result": "fallback"]), answered(fallback), answered(500, river),
      answered(429, ["result": "refused"]), answered(302, river), answered([:]), answered(elsewhere),
    ] {
      let store = FakeStore(mine)
      let preview = await look(store, answer)
      XCTAssertNil(preview)
      XCTAssertEqual(store.kept, mine)
    }
  }

  func testAsksNothingWithoutACredential() async {
    let preview = await previewOf(push, store: FakeStore(nil)) { _, _, _ in
      XCTFail("asked")
      return nil
    }
    XCTAssertNil(preview)
  }

  func testThrowsAwayACredentialXolaceNoLongerTakes() async {
    let store = FakeStore(mine)
    let preview = await look(store, answered(401, ["result": "refused", "code": "unauthorized"]))
    XCTAssertNil(preview)
    XCTAssertNil(store.kept)
  }

  func testKeepsOneTheAppHasPutThereSince() async {
    let store = FakeStore(mine)
    _ = await previewOf(push, store: store) { _, _, _ in
      store.kept = another
      return answered(401, [:])
    }
    XCTAssertEqual(store.kept, another)
  }

  func testShowsNoWordsOnceTheyHaveSignedOut() async {
    let someoneElse = Kept(credential: "theirs", owner: "them", url: "https://xolace.test")
    for now in [nil, someoneElse] {
      let store = FakeStore(mine)
      let preview = await previewOf(push, store: store) { _, _, _ in
        store.kept = now
        return answered(self.river)
      }
      XCTAssertNil(preview)
    }
  }

  func testStillShowsThemWhereOnlyTheCredentialIsNew() async {
    let store = FakeStore(mine)
    let preview = await previewOf(push, store: store) { _, _, _ in
      store.kept = another
      return answered(self.river)
    }
    XCTAssertEqual(preview?.senderName, "River")
  }

  func testLeavesEveryOtherPushAlone() {
    for type in ["chat_request", "chat_accepted", "chat_announcement", "badge", "letter_for_you"] {
      XCTAssertNil(ChatMessagePush(userInfo: ["body": ["type": type, "conversationId": "river", "itemId": "item"]]))
    }
    XCTAssertNil(ChatMessagePush(userInfo: ["body": ["type": "chat_message", "conversationId": "river"]]))
    XCTAssertNil(ChatMessagePush(userInfo: ["body": "chat_message"]))
    XCTAssertNil(ChatMessagePush(userInfo: [:]))
    XCTAssertEqual(push.ordinal, 7)
  }

  func testShowsNoWordsToWhoeverHasThePhoneByThen() {
    let shown = { (kept: Kept?) in
      toShow(("Are you there?", "me"), or: "Sent you a message", store: FakeStore(kept))
    }
    XCTAssertEqual(shown(mine), "Are you there?")
    XCTAssertEqual(shown(another), "Are you there?")
    XCTAssertEqual(shown(nil), "Sent you a message")
    XCTAssertEqual(shown(Kept(credential: "theirs", owner: "them", url: "https://xolace.test")), "Sent you a message")
    XCTAssertEqual(toShow(nil, or: "Sent you a message", store: FakeStore(mine)), "Sent you a message")
  }

  func testAReplyReadsItsChatUpToThatMessage() {
    func message(_ chat: String, _ ordinal: Int?) -> ChatMessagePush {
      ChatMessagePush(userInfo: [
        "body": ["type": "chat_message", "conversationId": chat, "itemId": "x", "ordinal": ordinal as Any]
      ])!
    }
    XCTAssertTrue(message("river", 6).isRead(with: push))
    XCTAssertTrue(message("river", 7).isRead(with: push))
    XCTAssertFalse(message("river", 8).isRead(with: push))
    XCTAssertFalse(message("ash", 6).isRead(with: push))
    XCTAssertFalse(message("river", nil).isRead(with: push))
  }

  func testPicturesComeOverHttpsOnly() async {
    var plain = river
    plain["avatarUrl"] = "http://pictures.test/river.png"
    let preview = await look(FakeStore(mine), answered(plain))
    XCTAssertNil(preview?.picture)
    XCTAssertEqual(preview?.text, "Are you there?")
  }
}
