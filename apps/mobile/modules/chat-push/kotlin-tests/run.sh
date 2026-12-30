# React Native's own Gradle, so there is no other to keep up to date.
gradle=$(node -p "require('path').dirname(require.resolve('@react-native/gradle-plugin/package.json', { paths: [require.resolve('react-native/package.json')] }))")
exec sh "$gradle/gradlew" --project-dir modules/chat-push/kotlin-tests \
  --project-cache-dir "$PWD/node_modules/.cache/chat-push-gradle" --no-daemon --quiet test "$@"
