import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import XCTest

@testable import ChatPushShared

final class SenderPictureTests: XCTestCase {
  func file(_ data: Data) throws -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try data.write(to: url)
    addTeardownBlock { try? FileManager.default.removeItem(at: url) }
    return url
  }

  func testALargePhotoComesOutSmall() throws {
    let context = CGContext(
      data: nil, width: 2000, height: 1000, bitsPerComponent: 8, bytesPerRow: 0,
      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    let photo = NSMutableData()
    let jpeg = CGImageDestinationCreateWithData(photo, UTType.jpeg.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(jpeg, context.makeImage()!, nil)
    CGImageDestinationFinalize(jpeg)

    let small = try XCTUnwrap(senderPicture(in: try file(photo as Data)))
    let source = try XCTUnwrap(CGImageSourceCreateWithData(small as CFData, nil))
    XCTAssertEqual(CGImageSourceGetType(source) as String?, UTType.png.identifier)
    let image = try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil))
    XCTAssertEqual([image.width, image.height], [192, 96])
  }

  func testAPageThatIsNoPictureIsNone() throws {
    XCTAssertNil(senderPicture(in: try file(Data("<html></html>".utf8))))
  }
}
