// The rules of `android/`, which need no Android, tested without building the app: `bun run test:kotlin`.
plugins { kotlin("jvm") version "2.2.21" }

sourceSets {
  main { kotlin.setSrcDirs(listOf("../android/src/main/java/expo/modules/chatpush/rules")) }
  test { kotlin.setSrcDirs(listOf("../android/src/test/java")) }
}

dependencies {
  // What Android has built in.
  implementation("org.json:json:20180813")
  testImplementation("junit:junit:4.13.2")
}

tasks.test {
  testLogging {
    events("failed")
    exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
  }
  afterSuite(
    KotlinClosure2<TestDescriptor, TestResult, Unit>({ suite, result ->
      if (suite.parent == null) println("${result.testCount} tests, ${result.failedTestCount} failed")
    })
  )
}
