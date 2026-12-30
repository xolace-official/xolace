import XCTest

@testable import ChatPushShared

final class ReplyTests: XCTestCase {
  let reply = WrittenReply(
    clientId: "key", conversationId: "river", itemId: "item", owner: "me", text: "On my way", writtenAt: 1)
  let checking = answered(["result": "checking"])
  let sent = answered(["result": "sent"])
  func refused(_ code: String, _ status: Int = 200) -> ServerAnswer {
    answered(status, ["result": "refused", "code": code])
  }

  /// Sends it while the server gives these answers in turn, a second apart.
  func send(
    _ answers: [ServerAnswer?], store: FakeStore = FakeStore(mine), seconds: Double = 25
  ) async -> (end: ReplyEnd, asked: [[String: String]]) {
    var left = answers
    var asked: [[String: String]] = []
    var now = 0.0
    let end = await sendReply(
      reply, store: store, timeLeft: { seconds - now },
      pause: { now += $0 }
    ) { path, body, _ in
      XCTAssertEqual(path, "/chat/push/reply")
      asked.append(body)
      now += 1
      return left.isEmpty ? nil : left.removeFirst()
    }
    return (end, asked)
  }

  func testIsSentOnce() async {
    let (end, asked) = await send([sent])
    XCTAssertEqual(end, .sent(badge: nil, openChat: false))
    XCTAssertEqual(asked, [["clientId": "key", "conversationId": "river", "itemId": "item", "text": "On my way"]])
  }

  func testTellsWhatXolaceSaysWithIt() async {
    let (end, _) = await send([answered(["result": "sent", "openChat": true, "badge": 3])])
    XCTAssertEqual(end, .sent(badge: 3, openChat: true))
  }

  func testAsksAgainUnderTheSameKeyWhileItIsChecked() async {
    let (end, asked) = await send([checking, checking, sent])
    XCTAssertEqual(end, .sent(badge: nil, openChat: false))
    XCTAssertEqual(asked.count, 3)
    XCTAssertEqual(Set(asked), [asked[0]])
  }

  func testIsNotSentWhereTheFirstAnswerRefusesIt() async {
    for answer in [
      refused("cant_send"), refused("not_now"), refused("invalid", 400), refused("rate_limited", 429),
      refused("from a later build"),
    ] {
      let (end, asked) = await send([answer, sent])
      XCTAssertEqual(end, .refused)
      XCTAssertEqual(asked.count, 1)
    }
  }

  func testBlockedMeansNotSentAtAnyAsk() async {
    let first = await send([refused("blocked")])
    XCTAssertEqual(first.end, .blocked)
    let later = await send([nil, checking, refused("blocked")])
    XCTAssertEqual(later.end, .blocked)
  }

  func testIsNeverCalledUnsentOnceXolaceMayHaveIt() async {
    for before in [checking, nil, answered(500, ["error": "x"]), answered(["result": "refused"])] {
      for after in [refused("cant_send"), refused("not_now"), refused("rate_limited", 429), refused("unauthorized", 401)] {
        let (end, _) = await send([before, after])
        XCTAssertEqual(end, .unknown)
      }
    }
  }

  func testNobodyKnowsWhereNoAnswerCame() async {
    let (end, asked) = await send([])
    XCTAssertEqual(end, .unknown)
    XCTAssertGreaterThan(asked.count, 1)
  }

  func testAsksNothingWhereItWaitedTooLongForTheOneBefore() async {
    let (end, asked) = await send([sent], seconds: 3)
    XCTAssertEqual(end, .unknown)
    XCTAssertEqual(asked.count, 0)
  }

  func testWaitsForTheOneBeforeToEnd() async {
    let line = ReplyLine()
    let log = Log()
    async let first: Void = line.next {
      await log.add("first asks")
      try? await Task.sleep(nanoseconds: 100_000_000)
      await log.add("first ends")
    }
    try? await Task.sleep(nanoseconds: 30_000_000)
    await line.next { await log.add("second asks") }
    await first
    let lines = await log.lines
    XCTAssertEqual(lines, ["first asks", "first ends", "second asks"])
  }

  func testStartsNoAskThereIsNoTimeFor() async {
    let (end, asked) = await send([checking, sent], seconds: 7)
    XCTAssertEqual(end, .unknown)
    XCTAssertEqual(asked.count, 1)
  }

  func testSaysHowItEnded() {
    XCTAssertEqual(noticeChange(after: .refused), .show(.notSent))
    XCTAssertEqual(noticeChange(after: .blocked), .show(.notSent))
    XCTAssertEqual(noticeChange(after: .sent(badge: nil, openChat: true)), .show(.openChat))
    XCTAssertEqual(noticeChange(after: .sent(badge: 2, openChat: false)), .takeBack)
    XCTAssertEqual(noticeChange(after: .unknown), .leave)
  }

  func testStopsAskingWhenTheAppMustStop() async {
    let line = ReplyLine()
    let sending = Task {
      await line.next { () -> Bool in
        try? await Task.sleep(nanoseconds: 5_000_000_000)
        return Task.isCancelled
      }
    }
    try? await Task.sleep(nanoseconds: 50_000_000)
    sending.cancel()
    let wasStopped = await sending.value
    XCTAssertTrue(wasStopped)
  }

  func testHasStoppedAskingBeforeItSaysThatNobodyKnows() async {
    var now = 0.0
    let timeLeft = { replySeconds - now }
    // At worst its last ask starts just before there is no time for one.
    let end = await sendReply(reply, store: FakeStore(mine), timeLeft: timeLeft, pause: { now += $0 }) { _, _, _ in
      now += timeLeft() > replyAskSeconds ? 0 : askTimeout(timeLeft())
      return nil
    }
    XCTAssertEqual(end, .unknown)
    XCTAssertLessThan(now, unconfirmedAfterSeconds)
  }

  func testThrowsAwayACredentialXolaceNoLongerTakes() async {
    let store = FakeStore(mine)
    let (end, _) = await send([refused("unauthorized", 401)], store: store)
    XCTAssertEqual(end, .refused)
    XCTAssertNil(store.kept)
  }

  func testGoesOutAsNobodyElse() async {
    let (none, asked) = await send([sent], store: FakeStore(nil))
    XCTAssertEqual(none, .refused)
    XCTAssertEqual(asked.count, 0)
    let theirs = FakeStore(Kept(credential: "theirs", owner: "them", url: "https://xolace.test"))
    let (other, askedAsThem) = await send([sent], store: theirs)
    XCTAssertEqual(other, .refused)
    XCTAssertEqual(askedAsThem.count, 0)
  }

  func testStopsOnceTheyHaveSignedOutWhileItWasChecked() async {
    let store = FakeStore(mine)
    var asks = 0
    let end = await sendReply(reply, store: store, timeLeft: { 25 }, pause: { _ in store.kept = nil }) { _, _, _ in
      asks += 1
      return self.checking
    }
    XCTAssertEqual(end, .unknown)
    XCTAssertEqual(asks, 1)
  }
}

func answered(_ body: [String: Any]) -> ServerAnswer { answered(200, body) }

private actor Log {
  var lines: [String] = []

  func add(_ line: String) {
    lines.append(line)
  }
}
