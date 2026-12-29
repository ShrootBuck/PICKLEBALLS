import BackgroundTasks
import Foundation
import HealthKit
import UIKit

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask,
                  willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest,
                  completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}

private struct Sample: Encodable {
  private static let zones = Set(TimeZone.knownTimeZoneIdentifiers + ["UTC", "GMT"])
  let id: UUID
  let start: Int64
  let end: Int64
  let stage: String
  let timeZone: String

  init?(_ sample: HKCategorySample) {
    switch HKCategoryValueSleepAnalysis(rawValue: sample.value) {
    case .awake: stage = "awake"
    case .asleepREM: stage = "rem"
    case .asleepCore: stage = "core"
    case .asleepDeep: stage = "deep"
    case .asleepUnspecified: stage = "asleep"
    case .inBed: stage = "inBed"
    default: return nil
    }
    id = sample.uuid
    start = Int64((sample.startDate.timeIntervalSince1970 * 1000).rounded())
    end = Int64((sample.endDate.timeIntervalSince1970 * 1000).rounded())
    guard start >= 0, end > start, end-start <= 172800000, sample.endDate <= Date().addingTimeInterval(120) else { return nil }
    let zone = sample.metadata?[HKMetadataKeyTimeZone] as? String
    if let zone, Self.zones.contains(zone) {
      timeZone = zone
    } else {
      let fallback = TimeZone.current.identifier
      timeZone = Self.zones.contains(fallback) ? fallback : "UTC"
    }
  }
}

private struct Page: Encodable {
  let batch: Int
  let samples: [Sample]
  let deleted: [UUID]
  let done: Bool
}

private struct Receipt: Decodable {
  let batch: Int
}

// All state transitions are serialized on the main queue. Per-run IDs also
// invalidate delayed callbacks after sign-out, expiration, or a new connection.
final class SleepEngine {
  static let shared = SleepEngine()
  private static let refreshID = "com.pickleballs.app.sleep-refresh"
  let store = HKHealthStore()
  let type = HKCategoryType(.sleepAnalysis)
  private let http = URLSession(configuration: .ephemeral, delegate: NoRedirects(), delegateQueue: nil)
  private var observer: HKObserverQuery?
  private var query: HKAnchoredObjectQuery?
  private var upload: URLSessionDataTask?
  private var run: UUID?
  private var pending = false
  private var completions: [(Bool) -> Void] = []
  private var retry: DispatchWorkItem?
  private var lastSuccess = Date.distantPast

  func launch() {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshID, using: .main) { task in
      task.expirationHandler = { DispatchQueue.main.async { self.finish(false) } }
      self.request { success in task.setTaskCompleted(success: success) }
    }
    for event in [UIApplication.protectedDataDidBecomeAvailableNotification, UIApplication.didBecomeActiveNotification] {
      NotificationCenter.default.addObserver(forName: event, object: nil, queue: .main) { _ in
        if self.observer == nil { self.observe() }
        else if -self.lastSuccess.timeIntervalSinceNow > 900 { self.request() }
      }
    }
    observe()
  }

  func observe() {
    guard observer == nil, let device = SleepConnection.read(), HKHealthStore.isHealthDataAvailable() else { return }
    let listener = HKObserverQuery(sampleType: type, predicate: nil) { _, complete, error in
      DispatchQueue.main.async {
        guard SleepConnection.read()?.id == device.id, error == nil else { complete(); return }
        self.request { _ in complete() }
      }
    }
    observer = listener
    store.execute(listener)
    enableDelivery()
    request()
  }

  private func enableDelivery() {
    store.enableBackgroundDelivery(for: type, frequency: .immediate) { ok, _ in
      if !ok {
        DispatchQueue.main.asyncAfter(deadline: .now()+300) {
          if self.observer != nil { self.enableDelivery() }
        }
      }
    }
  }

  func stop(replacing: Bool = false) {
    SleepConnection.clear()
    if let observer { store.stop(observer) }
    observer = nil
    // Disabling is asynchronous and could race the new observer at reconnect.
    if !replacing {
      store.disableBackgroundDelivery(for: type) { _, _ in
        DispatchQueue.main.async {
          if self.observer != nil { self.enableDelivery() }
        }
      }
    }
    BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.refreshID)
    finish(false)
  }

  private func schedule(_ seconds: TimeInterval) {
    let task = BGAppRefreshTaskRequest(identifier: Self.refreshID)
    task.earliestBeginDate = Date().addingTimeInterval(seconds)
    try? BGTaskScheduler.shared.submit(task)
  }

  private func request(_ completion: ((Bool) -> Void)? = nil) {
    if let completion { completions.append(completion) }
    if run != nil { pending = true; return }
    retry?.cancel()
    guard let device = SleepConnection.read() else { finish(false); return }
    let ticket = UUID()
    run = ticket
    schedule(1800)
    fetch(device, ticket)
  }

  private func fetch(_ device: SleepConnection, _ ticket: UUID) {
    var anchor: HKQueryAnchor?
    if let data = device.cursor {
      anchor = try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
      guard anchor != nil else { stop(); return }
    }
    let request = HKAnchoredObjectQuery(type: type, predicate: nil, anchor: anchor, limit: 750) { _, additions, removals, next, error in
      let samples = (additions as? [HKCategorySample] ?? []).compactMap(Sample.init)
      let deleted = (removals ?? []).map(\.uuid)
      let empty = (additions ?? []).isEmpty && deleted.isEmpty
      DispatchQueue.main.async {
        guard self.run == ticket else { return }
        self.query = nil
        guard error == nil, let next,
              let cursor = try? NSKeyedArchiver.archivedData(withRootObject: next, requiringSecureCoding: true)
        else { self.finish(false); return }
        // Drain to an empty query, including deletion-only pages. Never
        // acknowledge an anchor to disk before the server commits that page.
        let page = Page(batch: device.batch+1, samples: samples, deleted: deleted, done: empty)
        self.send(page, cursor, device, ticket)
      }
    }
    query = request
    store.execute(request)
  }

  private func send(_ page: Page, _ cursor: Data, _ device: SleepConnection, _ ticket: UUID) {
    var request = URLRequest(url: device.endpoint, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 18)
    request.httpMethod = "POST"
    request.setValue("Bearer " + device.token, forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpShouldHandleCookies = false
    guard let body = try? JSONEncoder().encode(page) else { finish(false); return }
    request.httpBody = body
    let task = http.dataTask(with: request) { data, response, error in
      DispatchQueue.main.async {
        guard self.run == ticket else { return }
        let status = (response as? HTTPURLResponse)?.statusCode
        if status == 401 || status == 403 { self.stop(); return }
        guard error == nil, status == 200, let data,
              let receipt = try? JSONDecoder().decode(Receipt.self, from: data),
              receipt.batch == page.batch else { self.finish(false); return }
        var updated = device
        updated.cursor = cursor
        updated.batch = page.batch
        guard updated.save() else { self.finish(false); return }
        if page.done && !self.pending { self.finish(true) }
        else {
          self.pending = false
          self.fetch(updated, ticket)
        }
      }
    }
    upload = task
    task.resume()
  }

  private func finish(_ success: Bool) {
    run = nil
    pending = false
    if let query { store.stop(query) }
    query = nil
    upload?.cancel()
    upload = nil
    retry?.cancel()
    if SleepConnection.read() != nil {
      if success {
        lastSuccess = Date()
        schedule(6*3600)
      } else {
        lastSuccess = .distantPast
        schedule(900)
        let item = DispatchWorkItem { self.request() }
        retry = item
        DispatchQueue.main.asyncAfter(deadline: .now()+60, execute: item)
      }
    }
    let callbacks = completions
    completions.removeAll()
    for callback in callbacks { callback(success) }
  }
}
