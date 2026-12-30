import XCTest

@testable import ChatPushShared

/// A server in this process. It answers each request with what the test says.
final class FakeServer: URLProtocol {
  static var asked: [URLRequest] = []
  static var bodies: [Data] = []
  static var answer: (URLRequest) -> (Int, [String: String], String) = { _ in (200, [:], "{}") }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() {}
  override func startLoading() {
    Self.asked.append(request)
    Self.bodies.append(request.httpBodyStream.map(read) ?? Data())
    let (status, headers, body) = Self.answer(request)
    let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: headers)!
    if let next = headers["Location"].flatMap(URL.init(string:)) {
      var again = request
      again.url = next
      client?.urlProtocol(self, wasRedirectedTo: again, redirectResponse: response)
    }
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  private func read(_ stream: InputStream) -> Data {
    stream.open()
    defer { stream.close() }
    var all = Data()
    var piece = [UInt8](repeating: 0, count: 1024)
    while case let count = stream.read(&piece, maxLength: piece.count), count > 0 {
      all.append(contentsOf: piece[0..<count])
    }
    return all
  }
}

final class ChatServerTests: XCTestCase {
  func server() -> ChatServer {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [FakeServer.self]
    return ChatServer(configuration: configuration)
  }

  override func setUp() {
    FakeServer.asked = []
    FakeServer.bodies = []
  }

  func testShowsTheCredentialToTheAddressThatCameWithIt() async throws {
    FakeServer.answer = { _ in (200, [:], #"{"result":"sent"}"#) }
    let answer = await server().ask("/chat/push/reply", ["text": "Hé 👋"], mine, timeout: 5)
    XCTAssertEqual(answer?.status, 200)
    XCTAssertEqual(answer?.body["result"] as? String, "sent")
    let asked = try XCTUnwrap(FakeServer.asked.first)
    XCTAssertEqual(asked.url?.absoluteString, "https://xolace.test/chat/push/reply")
    XCTAssertEqual(asked.httpMethod, "POST")
    XCTAssertEqual(asked.value(forHTTPHeaderField: "Authorization"), "Device mine")
    XCTAssertEqual(try JSONDecoder().decode([String: String].self, from: FakeServer.bodies[0]), ["text": "Hé 👋"])
  }

  func testFollowsNoRedirect() async {
    FakeServer.answer = { request in
      request.url?.host == "xolace.test"
        ? (307, ["Location": "https://elsewhere.test/"], "{}") : (200, [:], #"{"result":"sent"}"#)
    }
    let answer = await server().ask("/chat/push/reply", [:], mine, timeout: 5)
    XCTAssertEqual(answer?.body["result"] as? String, nil)
    XCTAssertEqual(FakeServer.asked.map(\.url?.host), ["xolace.test"])
  }

  func testAnAnswerThatIsNotOursIsNone() async {
    FakeServer.answer = { _ in (200, [:], "<html>Sign in to the hotel's Wi-Fi</html>") }
    let answer = await server().ask("/chat/push/reply", [:], mine, timeout: 5)
    XCTAssertNil(answer)
  }

  func testAsksOverHttpsOnly() {
    XCTAssertNil(ChatServer.address("http://xolace.test", "/x"))
    XCTAssertNil(ChatServer.address("http://127.0.0.1:3211", "/x"))
    XCTAssertNil(ChatServer.address("https://", "/x"))
    XCTAssertNil(ChatServer.address("", "/x"))
    XCTAssertEqual(ChatServer.address("https://xolace.test", "/x")?.absoluteString, "https://xolace.test/x")
  }
}
