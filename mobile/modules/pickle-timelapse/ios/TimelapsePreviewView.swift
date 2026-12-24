import AVFoundation
import ExpoModulesCore
import UIKit

/// The live camera image from the shared recorder's session.
///
/// React can create more than one instance of this view, and not all of them
/// end up on screen. Only an instance in a window holds the session, so a
/// hidden copy never takes the camera's preview away from the visible one.
final class TimelapsePreviewView: ExpoView {
  static weak var current: TimelapsePreviewView?
  /// On-screen previews, which the simulator's test scene draws into.
  private static let visible = NSHashTable<TimelapsePreviewView>.weakObjects()

  private let previewLayer = AVCaptureVideoPreviewLayer()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    previewLayer.videoGravity = .resizeAspectFill
    layer.addSublayer(previewLayer)
    if TimelapseRecorder.simulator {
      // There's no camera feeding the layer, so the test scene is drawn instead.
      previewLayer.isHidden = true
      layer.contentsGravity = .resizeAspectFill
      TimelapseRecorder.shared.onSimulatedFrame = { image in
        DispatchQueue.main.async {
          for view in Self.visible.allObjects { view.layer.contents = image }
        }
      }
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    previewLayer.frame = bounds
    CATransaction.commit()
    rotatePreview()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      Self.visible.add(self)
      Self.current = self
      if !TimelapseRecorder.simulator && previewLayer.session == nil {
        previewLayer.session = TimelapseRecorder.shared.session
      }
      rotatePreview()
    } else {
      Self.visible.remove(self)
      if Self.current === self { Self.current = Self.visible.allObjects.first }
      previewLayer.session = nil
    }
  }

  /// Keeps the preview upright for the screen's orientation, like a window.
  private func rotatePreview() {
    #if targetEnvironment(simulator)
    if window != nil, !bounds.isEmpty {
      TimelapseRecorder.shared.setSimulatorLandscape(bounds.width > bounds.height)
    }
    #endif
    guard let connection = previewLayer.connection else { return }
    let orientation = window?.windowScene?.interfaceOrientation ?? .portrait
    let angle: CGFloat
    switch orientation {
    case .landscapeRight: angle = 0
    case .landscapeLeft: angle = 180
    case .portraitUpsideDown: angle = 270
    default: angle = 90
    }
    if #available(iOS 17.0, *) {
      if connection.isVideoRotationAngleSupported(angle) { connection.videoRotationAngle = angle }
    } else if connection.isVideoOrientationSupported,
              let value = AVCaptureVideoOrientation(rawValue: orientation.rawValue) {
      connection.videoOrientation = value
    }
  }

  /// Converts a tap, as fractions of this view, into camera coordinates.
  func devicePoint(x: Double, y: Double) -> CGPoint {
    guard previewLayer.connection != nil else { return CGPoint(x: 0.5, y: 0.5) }
    return previewLayer.captureDevicePointConverted(fromLayerPoint: CGPoint(x: x * bounds.width, y: y * bounds.height))
  }
}

/// Keep one decode in flight. A drag (or playback on a slow device) replaces
/// the pending seek instead of building a queue of obsolete frames.
final class TimelapsePlayerView: ExpoView {
  let onReady = EventDispatcher()
  let onFailure = EventDispatcher()
  var directory: URL? { didSet { reset() } }
  var spec: EditSpec? { didSet { reset() } }
  var fraction = 0.0
  private var frames: PreviewFrames?
  private var version = 0
  private var drawing = false
  private var lastIndex: Int?

  private func reset() {
    version += 1
    frames = nil
    lastIndex = nil
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      refresh()
    } else {
      reset()
    }
  }

  func refresh() {
    guard !drawing, window != nil, let directory, let spec else { return }
    let version = self.version
    let fraction = self.fraction
    let frames = self.frames
    if let frames, lastIndex == frames.index(at: fraction) { return }
    drawing = true
    Task { [weak self] in
      let result = await PreviewFrames.draw(previous: frames, directory: directory, spec: spec, fraction: fraction)
      guard let self else { return }
      self.drawing = false
      guard version == self.version else { return self.refresh() }
      switch result {
      case .success(let (source, index, image)):
        self.frames = source
        self.lastIndex = index
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        self.layer.contentsGravity = .resizeAspect
        self.layer.contents = image
        CATransaction.commit()
        if frames == nil { self.onReady([:]) }
        if fraction != self.fraction { self.refresh() }
      case .failure(let error):
        self.onFailure(["message": error.localizedDescription])
      }
    }
  }
}
