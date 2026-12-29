import BackgroundTasks
import ExpoModulesCore
import HealthKit
import UIKit

// Install before React starts, including OS launches with no visible scene.
public final class SleepSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    SleepEngine.shared.launch()
    return false
  }
}

public final class PickleSleepModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PickleSleep")
    AsyncFunction("backgroundRefreshDisabled") { () -> Bool in
      UIApplication.shared.backgroundRefreshStatus == .denied
    }.runOnQueue(.main)
    AsyncFunction("authorize") { (promise: Promise) in
      guard UIDevice.current.userInterfaceIdiom == .phone, HKHealthStore.isHealthDataAvailable() else {
        promise.reject("UNAVAILABLE", "Apple Health is unavailable on this device.")
        return
      }
      let engine = SleepEngine.shared
      engine.store.requestAuthorization(toShare: [], read: [engine.type]) { ok, _ in
        // Apple deliberately does not reveal a read denial. A completed sheet
        // with no samples is handled by the waiting state in the UI.
        if ok { promise.resolve(nil) }
        else { promise.reject("PERMISSION", "Could not request sleep access. Check Health permissions.") }
      }
    }.runOnQueue(.main)

    AsyncFunction("connection") { (user: String) -> String? in
      guard let saved = SleepConnection.read(), saved.user == user else { return nil }
      return saved.id
    }.runOnQueue(.main)

    AsyncFunction("start") { (user: String, origin: String, token: String, id: String, promise: Promise) in
      var valid = origin == "https://pickle-balls.com"
      #if DEBUG
      if let url = URL(string: origin), ["localhost", "127.0.0.1"].contains(url.host ?? "") { valid = true }
      #endif
      guard valid, let url = URL(string: origin + "/api/sleep/sync") else {
        promise.reject("ORIGIN", "This server is unavailable for sleep sync.")
        return
      }
      let engine = SleepEngine.shared
      engine.stop(replacing: true)
      let connection = SleepConnection(user: user, endpoint: url, token: token, id: id)
      guard connection.save() else {
        engine.stop()
        promise.reject("STORAGE", "Could not save your connection. Reconnect Apple Health.")
        return
      }
      engine.observe()
      promise.resolve(nil)
    }.runOnQueue(.main)

    AsyncFunction("reconcile") { (user: String?) in
      if let saved = SleepConnection.read(), saved.user != user { SleepEngine.shared.stop() }
    }.runOnQueue(.main)
    AsyncFunction("disconnect") { (user: String) in
      if SleepConnection.read()?.user == user { SleepEngine.shared.stop() }
    }.runOnQueue(.main)
  }
}
