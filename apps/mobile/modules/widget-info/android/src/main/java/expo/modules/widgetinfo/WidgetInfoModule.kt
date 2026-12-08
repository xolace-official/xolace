package expo.modules.widgetinfo

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.Context
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * What the app may know about its own widget. The Xolace provider is the
 * receiver expo-widgets generates in the app's own package (`XolaceProvider`),
 * whose Kotlin package differs from the dev and preview application ids, so
 * this asks for every provider the app installs rather than naming the class.
 *
 * - `isAnyWidgetPlaced` (#959): any placed widget of ours counts.
 * - `canRequestPin` / `requestPinWidget`: the launcher's own "Add to home
 *   screen" sheet for our widget (Android 8+, and only on launchers that
 *   support it). The app can't place a widget itself; the user confirms.
 */
class WidgetInfoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WidgetInfo")

    AsyncFunction("isAnyWidgetPlaced") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val manager = AppWidgetManager.getInstance(context) ?: return@AsyncFunction false
      ourProviders(context, manager)
        .any { manager.getAppWidgetIds(it.provider).isNotEmpty() }
    }

    Function("canRequestPin") {
      val context = appContext.reactContext ?: return@Function false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@Function false
      val manager = AppWidgetManager.getInstance(context) ?: return@Function false
      manager.isRequestPinAppWidgetSupported && ourProvider(context, manager) != null
    }

    AsyncFunction("requestPinWidget") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@AsyncFunction false
      val manager = AppWidgetManager.getInstance(context) ?: return@AsyncFunction false
      if (!manager.isRequestPinAppWidgetSupported) return@AsyncFunction false
      val provider = ourProvider(context, manager) ?: return@AsyncFunction false
      manager.requestPinAppWidget(provider.provider, null, null)
    }
  }

  private fun ourProviders(
    context: Context,
    manager: AppWidgetManager
  ): List<AppWidgetProviderInfo> =
    manager.installedProviders.filter { it.provider.packageName == context.packageName }

  /** The generated Xolace provider when it's there by name, else our only one. */
  private fun ourProvider(context: Context, manager: AppWidgetManager): AppWidgetProviderInfo? {
    val providers = ourProviders(context, manager)
    return providers.firstOrNull { it.provider.className.endsWith(".XolaceProvider") }
      ?: providers.firstOrNull()
  }
}
