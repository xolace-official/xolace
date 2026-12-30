import Foundation
import ImageIO
import UniformTypeIdentifiers

private let mostBytes: Int64 = 10 * 1024 * 1024
private let side = 192

/// The picture in this file, small enough for a notification and in a format that iOS shows there
/// (it doesn't take WebP). Read at that size, since an extension has little memory. Nil if it is
/// no picture.
func senderPicture(in file: URL) -> Data? {
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: side,
  ]
  let small = NSMutableData()
  guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
    let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
    let png = CGImageDestinationCreateWithData(small, UTType.png.identifier as CFString, 1, nil)
  else {
    return nil
  }
  CGImageDestinationAddImage(png, image, nil)
  return CGImageDestinationFinalize(png) ? small as Data : nil
}

/// Asked for without the credential, and kept nowhere.
func senderPicture(at url: URL, timeout: TimeInterval) async -> Data? {
  let configuration = URLSessionConfiguration.ephemeral
  configuration.timeoutIntervalForResource = timeout
  configuration.urlCache = nil
  let session = URLSession(configuration: configuration)
  defer { session.finishTasksAndInvalidate() }
  guard let (file, response) = try? await session.download(from: url) else {
    return nil
  }
  defer { try? FileManager.default.removeItem(at: file) }
  let size = (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int64) ?? nil
  guard (response as? HTTPURLResponse)?.statusCode == 200, let size, size <= mostBytes else {
    return nil
  }
  return senderPicture(in: file)
}
