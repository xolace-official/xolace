import ExpoModulesCore
import WidgetKit

/// Whether any Xolace widget is placed (#959): WidgetKit lists the current
/// configurations of this app's own widget kinds, home screen and lock screen
/// alike, so any entry is one of ours. A failed read answers no; the app asks
/// again the next time it comes to the foreground.
public class WidgetInfoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WidgetInfo")

    AsyncFunction("isAnyWidgetPlaced") { (promise: Promise) in
      WidgetCenter.shared.getCurrentConfigurations { result in
        switch result {
        case .success(let widgets):
          promise.resolve(!widgets.isEmpty)
        case .failure:
          promise.resolve(false)
        }
      }
    }
  }
}
