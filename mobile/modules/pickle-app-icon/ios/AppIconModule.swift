import ExpoModulesCore
import UIKit

struct AppIconError: Error, CustomStringConvertible {
  let description: String
}

public final class AppIconModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PickleAppIcon")

    AsyncFunction("isSupported") { () -> Bool in
      UIApplication.shared.supportsAlternateIcons
    }.runOnQueue(.main)

    // nil means the primary icon.
    AsyncFunction("getIconName") { () -> String? in
      UIApplication.shared.alternateIconName
    }.runOnQueue(.main)

    AsyncFunction("setIconName") { (name: String?, promise: Promise) in
      let app = UIApplication.shared
      guard app.supportsAlternateIcons else {
        promise.reject(AppIconError(description: "This device can't change app icons."))
        return
      }
      if app.alternateIconName == name {
        promise.resolve(name)
        return
      }
      app.setAlternateIconName(name) { error in
        if let error {
          promise.reject(error)
        } else {
          promise.resolve(app.alternateIconName)
        }
      }
    }.runOnQueue(.main)
  }
}
