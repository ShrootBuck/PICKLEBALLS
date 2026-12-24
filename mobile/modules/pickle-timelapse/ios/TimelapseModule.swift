import ExpoModulesCore
import Photos
import UIKit

public final class TimelapseModule: Module {
  private let exportLock = NSLock()
  private var exportCancelled = false

  public func definition() -> ModuleDefinition {
    Name("PickleTimelapse")

    Events("onStatus", "onExportProgress")

    OnCreate {
      TimelapseRecorder.shared.onStatus = { [weak self] body in
        self?.sendEvent("onStatus", body)
      }
    }

    Constant("isSimulator") { TimelapseRecorder.simulator }

    AsyncFunction("requestPermission") { (promise: Promise) in
      TimelapseRecorder.requestPermission { promise.resolve($0) }
    }

    Function("getCameras") { TimelapseRecorder.cameras() }

    AsyncFunction("startPreview") { (cameraId: String?, promise: Promise) in
      TimelapseRecorder.shared.startPreview(cameraId: cameraId) { result in
        switch result {
        case .success(let info): promise.resolve(info)
        case .failure(let error): promise.reject(error)
        }
      }
    }

    AsyncFunction("stopPreview") { (promise: Promise) in
      TimelapseRecorder.shared.stopPreview { promise.resolve(nil) }
    }

    Function("setZoom") { (factor: Double) in TimelapseRecorder.shared.setZoom(factor) }

    Function("setLocks") { (exposure: Bool, focus: Bool) in
      TimelapseRecorder.shared.setLocks(exposure: exposure, focus: focus)
    }

    AsyncFunction("focusAt") { (x: Double, y: Double) in
      guard let view = TimelapsePreviewView.current else { return }
      TimelapseRecorder.shared.focus(at: view.devicePoint(x: x, y: y))
    }.runOnQueue(.main)

    AsyncFunction("startRecording") { (directory: String, baseInterval: Double, stageFrames: Int, promise: Promise) in
      TimelapseRecorder.shared.start(directory: fileURL(directory), baseInterval: baseInterval, stageFrames: stageFrames) { result in
        switch result {
        case .success: promise.resolve(nil)
        case .failure(let error): promise.reject(error)
        }
      }
    }

    AsyncFunction("setPaused") { (paused: Bool, promise: Promise) in
      TimelapseRecorder.shared.setPaused(paused) { result in
        switch result {
        case .success: promise.resolve(nil)
        case .failure(let error): promise.reject(error)
        }
      }
    }

    AsyncFunction("stopRecording") { (promise: Promise) in
      TimelapseRecorder.shared.stop { result in
        switch result {
        case .success(let summary): promise.resolve(summary)
        case .failure(let error): promise.reject(error)
        }
      }
    }

    AsyncFunction("cancelRecording") { (promise: Promise) in
      TimelapseRecorder.shared.cancel { promise.resolve(nil) }
    }

    Function("setDimmed") { (dimmed: Bool) in TimelapseRecorder.shared.setDimmed(dimmed) }

    AsyncFunction("recoverSession") { (directory: String) async throws -> [String: Any] in
      try await Timeline.recover(fileURL(directory)).summary
    }

    AsyncFunction("renderPreview") {
      (directory: String, spec: EditSpec, fraction: Double, maxEdge: Int, output: String) async throws -> [String: Any] in
      try await TimelapseRenderer.preview(directory: fileURL(directory), spec: spec, fraction: fraction,
                                          maxEdge: maxEdge, output: fileURL(output))
    }

    AsyncFunction("exportVideo") { (directory: String, spec: EditSpec, output: String) async throws -> [String: Any] in
      self.setCancelled(false)
      return try await TimelapseRenderer.export(
        directory: fileURL(directory), spec: spec, output: fileURL(output),
        cancelled: { [weak self] in self?.isCancelled() ?? true },
        progress: { [weak self] value in self?.sendEvent("onExportProgress", ["progress": value]) })
    }

    Function("cancelExport") { self.setCancelled(true) }

    AsyncFunction("saveToPhotos") { (uri: String, promise: Promise) in
      PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
        guard status == .authorized || status == .limited else {
          return promise.reject(TimelapseException("Allow Pickle Balls to add to Photos in Settings to save timelapses."))
        }
        PHPhotoLibrary.shared().performChanges({
          PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: fileURL(uri))
        }) { ok, error in
          if ok { promise.resolve(nil) } else {
            promise.reject(TimelapseException(error?.localizedDescription ?? "The video couldn't be saved to Photos."))
          }
        }
      }
    }

    View(TimelapsePreviewView.self) {}

    View(TimelapsePlayerView.self) {
      Events("onReady", "onFailure")
      Prop("directory") { (view, directory: String) in view.directory = fileURL(directory) }
      Prop("spec") { (view, spec: EditSpec) in view.spec = spec }
      Prop("fraction") { (view, fraction: Double) in view.fraction = fraction }
      OnViewDidUpdateProps { view in view.refresh() }
    }
  }

  private func setCancelled(_ value: Bool) {
    exportLock.lock()
    exportCancelled = value
    exportLock.unlock()
  }

  private func isCancelled() -> Bool {
    exportLock.lock()
    defer { exportLock.unlock() }
    return exportCancelled
  }
}
