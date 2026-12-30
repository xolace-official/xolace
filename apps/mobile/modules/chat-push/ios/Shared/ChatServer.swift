import Foundation

struct ServerAnswer {
  let status: Int
  let body: [String: Any]
}

/// A route, its body, and the credential to show it. Nil: no answer came, or none that makes sense.
typealias AskXolace = (_ path: String, _ body: [String: String], _ kept: Kept) async -> ServerAnswer?

/// Asks the address that came with the credential, and no other: a redirect counts as an answer,
/// so the credential goes nowhere else. Nothing of it is kept on the phone, or logged.
final class ChatServer: NSObject, URLSessionTaskDelegate {
  private let configuration: URLSessionConfiguration

  init(configuration: URLSessionConfiguration = .ephemeral) {
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    self.configuration = configuration
  }

  func ask(_ path: String, _ body: [String: String], _ kept: Kept, timeout: TimeInterval) async -> ServerAnswer? {
    guard let url = Self.address(kept.url, path), let sent = try? JSONEncoder().encode(body) else {
      return nil
    }
    var request = URLRequest(url: url, timeoutInterval: timeout)
    request.httpMethod = "POST"
    request.httpBody = sent
    request.setValue("Device \(kept.credential)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    guard let configuration = configuration.copy() as? URLSessionConfiguration else {
      return nil
    }
    // `timeoutInterval` starts anew with each byte; this one is for the whole of it.
    configuration.timeoutIntervalForResource = timeout
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    defer { session.finishTasksAndInvalidate() }
    guard let (data, response) = try? await session.data(for: request),
      let status = (response as? HTTPURLResponse)?.statusCode,
      let said = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else {
      return nil
    }
    return ServerAnswer(status: status, body: said)
  }

  static func address(_ base: String, _ path: String) -> URL? {
    guard let url = URL(string: base + path), let host = url.host, !host.isEmpty else {
      return nil
    }
    #if targetEnvironment(simulator)
      // A backend on this Mac.
      if host == "127.0.0.1" {
        return url
      }
    #endif
    return url.scheme == "https" ? url : nil
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}
