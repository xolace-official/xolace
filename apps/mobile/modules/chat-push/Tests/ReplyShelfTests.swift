import XCTest

@testable import ChatPushShared

final class ReplyShelfTests: XCTestCase {
  var folder: URL!

  override func setUp() {
    folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  }
  override func tearDown() {
    try? FileManager.default.removeItem(at: folder)
  }

  func reply(_ key: String, _ owner: String = "me", at writtenAt: Double = 1) -> WrittenReply {
    WrittenReply(
      clientId: key, conversationId: "river", itemId: "item", owner: owner, text: "Words \(key)",
      writtenAt: writtenAt)
  }
  func keys(_ shelf: ReplyShelf, _ owner: String = "me") -> [String] {
    shelf.left(by: owner).map(\.clientId)
  }

  func testIsThereAfterTheAppWasKilled() {
    ReplyShelf(folder: folder).start(reply("a"))
    XCTAssertEqual(ReplyShelf(folder: folder).left(by: "me"), [reply("a")])
  }

  func testGivesThemInTheOrderTheyWereWritten() {
    let before = ReplyShelf(folder: folder)
    before.start(reply("b", at: 2))
    before.start(reply("c", at: 3))
    before.start(reply("a", at: 1))
    XCTAssertEqual(keys(ReplyShelf(folder: folder)), ["a", "b", "c"])
  }

  func testTheAppDoesNotTakeOneThatIsStillBeingSent() {
    let shelf = ReplyShelf(folder: folder)
    shelf.start(reply("a"))
    XCTAssertEqual(keys(shelf), [])
    shelf.end("a", isDone: false)
    XCTAssertEqual(keys(shelf), ["a"])
  }

  func testIsGoneOnceXolaceHasIt() {
    let shelf = ReplyShelf(folder: folder)
    shelf.start(reply("a"))
    shelf.end("a", isDone: true)
    XCTAssertEqual(keys(shelf), [])
    XCTAssertEqual(keys(ReplyShelf(folder: folder)), [])
  }

  func testIsGoneOnceTheAppHasIt() {
    ReplyShelf(folder: folder).start(reply("a"))
    let shelf = ReplyShelf(folder: folder)
    shelf.drop(["a"])
    XCTAssertEqual(keys(shelf), [])
  }

  func testGivesNobodyElsesAndDeletesThem() {
    ReplyShelf(folder: folder).start(reply("a", "them"))
    let shelf = ReplyShelf(folder: folder)
    XCTAssertEqual(keys(shelf, "me"), [])
    XCTAssertEqual(keys(shelf, "them"), [])
  }

  func testNothingIsLeftOnceTheySignOut() throws {
    let shelf = ReplyShelf(folder: folder)
    XCTAssertEqual(keys(shelf), [])
    shelf.start(reply("a"))
    XCTAssertTrue(shelf.isStill("a"))
    shelf.wipe()
    XCTAssertFalse(shelf.isStill("a"))
    XCTAssertNil(shelf.owner)
    // What is still being sent then leaves nothing either.
    shelf.end("a", isDone: false)
    XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path))
  }

  func testKnowsWhoseItIsWithoutACredential() {
    XCTAssertNil(ReplyShelf(folder: folder).owner)
    _ = ReplyShelf(folder: folder).left(by: "me")
    XCTAssertEqual(ReplyShelf(folder: folder).owner, "me")
  }

  func testIsNotInTheBackupOfThePhone() throws {
    ReplyShelf(folder: folder).start(reply("a"))
    let values = try folder.resourceValues(forKeys: [.isExcludedFromBackupKey])
    XCTAssertEqual(values.isExcludedFromBackup, true)
  }

  func testAKeyCannotLeaveTheFolder() {
    let shelf = ReplyShelf(folder: folder)
    shelf.drop(["../\(folder.lastPathComponent)"])
    shelf.start(reply("a"))
    shelf.drop([""])
    XCTAssertTrue(FileManager.default.fileExists(atPath: folder.path))
  }

  /// A file is where the folder should be, so nothing can be written.
  func full() throws -> ReplyShelf {
    try Data().write(to: folder)
    return ReplyShelf(folder: folder)
  }

  func testTheAppStillGetsOneThatThePhoneCouldNotSave() throws {
    let shelf = try full()
    shelf.start(reply("b", at: 2))
    shelf.start(reply("a", at: 1))
    XCTAssertEqual(keys(shelf), [])
    shelf.end("a", isDone: false)
    shelf.end("b", isDone: false)
    XCTAssertEqual(shelf.left(by: "me"), [reply("a", at: 1), reply("b", at: 2)])
  }

  func testOneThatCouldNotBeSavedGoesAsAnyOther() throws {
    let shelf = try full()
    for key in ["sent", "taken", "left"] {
      shelf.start(reply(key))
      shelf.end(key, isDone: key == "sent")
    }
    XCTAssertEqual(Set(keys(shelf)), ["taken", "left"])
    shelf.drop(["taken"])
    XCTAssertEqual(keys(shelf), ["left"])
    shelf.wipe()
    XCTAssertEqual(keys(shelf), [])
    shelf.start(reply("theirs", "them"))
    shelf.end("theirs", isDone: false)
    XCTAssertEqual(keys(shelf, "me"), [])
    XCTAssertEqual(keys(shelf, "them"), [])
  }

  func testABrokenOneIsPassedOver() throws {
    let shelf = ReplyShelf(folder: folder)
    shelf.start(reply("a"))
    shelf.end("a", isDone: false)
    try Data("{".utf8).write(to: folder.appendingPathComponent("b.reply"))
    XCTAssertEqual(keys(shelf), ["a"])
  }
}
