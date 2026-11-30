package expo.modules.widgetinfo

import android.appwidget.AppWidgetManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Whether any Xolace widget is placed (#959). The Xolace provider is the
 * receiver expo-widgets generates in the app's own package (`XolaceProvider`),
 * whose Kotlin package differs from the dev and preview application ids, so
 * this asks for every provider the app installs rather than naming the class:
 * any placed widget of ours counts.
 */
class WidgetInfoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WidgetInfo")

    AsyncFunction("isAnyWidgetPlaced") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val manager = AppWidgetManager.getInstance(context) ?: return@AsyncFunction false
      manager.installedProviders
        .filter { it.provider.packageName == context.packageName }
        .any { manager.getAppWidgetIds(it.provider).isNotEmpty() }
    }
  }
}
