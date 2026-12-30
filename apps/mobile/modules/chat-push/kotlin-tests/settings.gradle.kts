pluginManagement { repositories { gradlePluginPortal(); mavenCentral() } }

dependencyResolutionManagement { repositories { mavenCentral() } }

rootProject.name = "chat-push-rules"

// Not in this folder: what is here is in the app's fingerprint.
gradle.beforeProject { layout.buildDirectory.set(file("../../../node_modules/.cache/chat-push-kotlin")) }
