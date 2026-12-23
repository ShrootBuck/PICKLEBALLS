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
    previewLayer.captureDevicePointConverted(fromLayerPoint: CGPoint(x: x * bounds.width, y: y * bounds.height))
  }
}
