// swift-tools-version:5.9
import PackageDescription

/// Only for the tests of `ios/Shared` on a Mac: `bun run test:swift`. The app and the extension
/// compile the same files through the podspec and the config plugin.
let package = Package(
  name: "ChatPush",
  platforms: [.macOS(.v13)],
  targets: [
    .target(name: "ChatPushShared", path: "ios/Shared"),
    .testTarget(name: "ChatPushTests", dependencies: ["ChatPushShared"], path: "Tests"),
  ]
)
