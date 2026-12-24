import AVFoundation
import CoreImage
import UIKit

/// Owns the camera and writes sparse frames into an HEVC master file.
///
/// The camera runs at 30 fps for a smooth preview, but only one frame per
/// `interval` of active recording is kept. The interval doubles after every
/// `stageFrames` kept frames, so long sessions stay a manageable size while
/// short ones keep enough frames for smooth playback.
final class TimelapseRecorder: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
  static let shared = TimelapseRecorder()

  enum State: String { case idle, previewing, recording, paused }

  let session = AVCaptureSession()
  /// Status updates for JavaScript. Called on the capture queue.
  var onStatus: (([String: Any]) -> Void)?
  /// Upright preview frames, used only where there is no real camera.
  var onSimulatedFrame: ((CGImage) -> Void)?

  private let queue = DispatchQueue(label: "com.pickleballs.timelapse.capture", qos: .userInitiated)
  private let output = AVCaptureVideoDataOutput()
  private var device: AVCaptureDevice?
  private var input: AVCaptureDeviceInput?
  private var observers: [NSObjectProtocol] = []

  // Everything below is only touched on `queue`.
  private var state = State.idle
  private var interrupted = false
  private var backgrounded = false
  private var cameraInterrupted = false
  private var directory: URL?
  private var timeline: Timeline?
  private var writer: AVAssetWriter?
  private var writerInput: AVAssetWriterInput?
  private var adaptor: AVAssetWriterInputPixelBufferAdaptor?
  private var failure: String?
  private var interval = 0.5
  private var stageFrames = 1200
  private var framesInStage = 0
  private var lastKept = -Double.infinity
  private var activeTotal = 0.0
  private var activeSince: CFAbsoluteTime?
  private var rotation = 90
  private var mirrored = false
  private var lastFlush = 0
  private var lastStatus: CFAbsoluteTime = 0
  private var savedBrightness: CGFloat?
  #if targetEnvironment(simulator)
  private var simulatorLandscape = false
  private var simulatorTimer: DispatchSourceTimer?
  private var simulatorPool: CVPixelBufferPool?
  private let simulatorContext = CIContext(options: [.cacheIntermediates: false])
  #endif

  static var simulator: Bool {
    #if targetEnvironment(simulator)
    return true
    #else
    return false
    #endif
  }

  // MARK: Cameras

  static func requestPermission(_ done: @escaping (Bool) -> Void) {
    if simulator { return done(true) }
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized: done(true)
    case .notDetermined: AVCaptureDevice.requestAccess(for: .video, completionHandler: done)
    default: done(false)
    }
  }

  static func cameras() -> [[String: Any]] {
    if simulator {
      return [["id": "simulator", "label": "Simulated", "position": "back", "minZoom": 1.0, "maxZoom": 1.0]]
    }
    let discovery = AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInUltraWideCamera, .builtInWideAngleCamera, .builtInTelephotoCamera],
      mediaType: .video,
      position: .unspecified
    )
    return discovery.devices.map { device in
      let label: String
      switch (device.position, device.deviceType) {
      case (.front, _): label = "Front"
      case (_, .builtInUltraWideCamera): label = "Ultra wide"
      case (_, .builtInTelephotoCamera): label = "Telephoto"
      default: label = "Wide"
      }
      return [
        "id": device.uniqueID,
        "label": label,
        "position": device.position == .front ? "front" : "back",
        "minZoom": Double(device.minAvailableVideoZoomFactor),
        "maxZoom": Double(min(device.maxAvailableVideoZoomFactor, 10)),
      ]
    }
  }

  /// The largest frame the camera can stream, up to about 13 megapixels.
  /// Full-sensor 4:3 formats leave room to crop any aspect ratio later.
  static func bestFormat(_ device: AVCaptureDevice) -> AVCaptureDevice.Format? {
    let limit = 4224 * 3168
    func score(_ format: AVCaptureDevice.Format) -> (Int, Int, Int) {
      let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
      let full = CMFormatDescriptionGetMediaSubType(format.formatDescription) == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
      return (Int(size.width) * Int(size.height), full ? 1 : 0, format.isVideoBinned ? 0 : 1)
    }
    return device.formats
      .filter { format in
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        let subtype = CMFormatDescriptionGetMediaSubType(format.formatDescription)
        return Int(size.width) * Int(size.height) <= limit
          && (subtype == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
            || subtype == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)
          && format.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= 24 }
      }
      .max { score($0) < score($1) }
  }

  // MARK: Preview

  func startPreview(cameraId: String?, completion: @escaping (Result<[String: Any], Error>) -> Void) {
    queue.async {
      if self.state == .recording || self.state == .paused {
        if cameraId == nil || cameraId == self.device?.uniqueID || Self.simulator {
          return completion(.success(self.formatInfo()))
        }
        return completion(.failure(TimelapseException("You can't switch cameras while recording.")))
      }
      do {
        if Self.simulator {
          #if targetEnvironment(simulator)
          self.startSimulator()
          #endif
        } else {
          try self.configure(cameraId: cameraId)
          if !self.session.isRunning { self.session.startRunning() }
        }
        self.observe()
        self.state = .previewing
        self.failure = nil
        self.emit(force: true)
        completion(.success(self.formatInfo()))
      } catch {
        completion(.failure(error))
      }
    }
  }

  func stopPreview(completion: @escaping () -> Void) {
    queue.async {
      defer { completion() }
      guard self.state == .previewing || self.state == .idle else { return }
      self.state = .idle
      if self.session.isRunning { self.session.stopRunning() }
      self.failure = nil
      self.interrupted = false
      self.cameraInterrupted = false
      self.backgrounded = false
      #if targetEnvironment(simulator)
      self.simulatorTimer?.cancel()
      self.simulatorTimer = nil
      #endif
      self.emit(force: true)
    }
  }

  private func configure(cameraId: String?) throws {
    let target = cameraId.flatMap { AVCaptureDevice(uniqueID: $0) }
      ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
    guard let target else { throw TimelapseException("No camera is available.") }
    if device?.uniqueID == target.uniqueID && input != nil && session.outputs.contains(output) { return }
    let next = try AVCaptureDeviceInput(device: target)
    session.beginConfiguration()
    defer { session.commitConfiguration() }
    session.sessionPreset = .inputPriority
    if let input { session.removeInput(input) }
    guard session.canAddInput(next) else {
      if let input, session.canAddInput(input) { session.addInput(input) }
      throw TimelapseException("This camera can't be used right now.")
    }
    session.addInput(next)
    input = next
    device = target
    if !session.outputs.contains(output) {
      output.videoSettings = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
      ]
      output.alwaysDiscardsLateVideoFrames = true
      output.setSampleBufferDelegate(self, queue: queue)
      guard session.canAddOutput(output) else { throw TimelapseException("The camera output is unavailable.") }
      session.addOutput(output)
    }
    try target.lockForConfiguration()
    defer { target.unlockForConfiguration() }
    if let format = Self.bestFormat(target) { target.activeFormat = format }
    if target.activeFormat.videoSupportedFrameRateRanges.contains(where: { $0.minFrameRate <= 30 && $0.maxFrameRate >= 30 }) {
      target.activeVideoMinFrameDuration = CMTime(value: 1, timescale: 30)
      target.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: 30)
    }
    if target.isFocusModeSupported(.continuousAutoFocus) { target.focusMode = .continuousAutoFocus }
    if target.isExposureModeSupported(.continuousAutoExposure) { target.exposureMode = .continuousAutoExposure }
    if target.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) {
      target.whiteBalanceMode = .continuousAutoWhiteBalance
    }
    mirrored = target.position == .front
  }

  private func formatInfo() -> [String: Any] {
    var width = 1512
    var height = 2016
    if let device {
      let size = CMVideoFormatDescriptionGetDimensions(device.activeFormat.formatDescription)
      // Reported upright for a portrait screen.
      width = Int(min(size.width, size.height))
      height = Int(max(size.width, size.height))
    }
    return [
      "cameraId": Self.simulator ? "simulator" : (device?.uniqueID ?? ""),
      "width": width,
      "height": height,
      "zoom": Double(device?.videoZoomFactor ?? 1),
    ]
  }

  // MARK: Camera controls

  func setZoom(_ factor: Double) {
    queue.async {
      guard let device = self.device, (try? device.lockForConfiguration()) != nil else { return }
      device.videoZoomFactor = CGFloat(min(max(factor, Double(device.minAvailableVideoZoomFactor)),
                                           Double(min(device.maxAvailableVideoZoomFactor, 10))))
      device.unlockForConfiguration()
    }
  }

  /// Locking exposure and white balance stops a timelapse from flickering as
  /// light shifts. Focus locks separately.
  func setLocks(exposure: Bool, focus: Bool) {
    queue.async {
      guard let device = self.device, (try? device.lockForConfiguration()) != nil else { return }
      defer { device.unlockForConfiguration() }
      let exposureMode: AVCaptureDevice.ExposureMode = exposure ? .locked : .continuousAutoExposure
      if device.isExposureModeSupported(exposureMode) { device.exposureMode = exposureMode }
      let balance: AVCaptureDevice.WhiteBalanceMode = exposure ? .locked : .continuousAutoWhiteBalance
      if device.isWhiteBalanceModeSupported(balance) { device.whiteBalanceMode = balance }
      let focusMode: AVCaptureDevice.FocusMode = focus ? .locked : .continuousAutoFocus
      if device.isFocusModeSupported(focusMode) { device.focusMode = focusMode }
    }
  }

  /// Focuses and meters at a point given in capture-device coordinates.
  func focus(at point: CGPoint) {
    guard (0...1).contains(point.x), (0...1).contains(point.y) else { return }
    queue.async {
      guard let device = self.device, (try? device.lockForConfiguration()) != nil else { return }
      defer { device.unlockForConfiguration() }
      if device.isFocusPointOfInterestSupported {
        device.focusPointOfInterest = point
        if device.isFocusModeSupported(.autoFocus) { device.focusMode = .autoFocus }
      }
      if device.exposureMode != .locked && device.isExposurePointOfInterestSupported {
        device.exposurePointOfInterest = point
        if device.isExposureModeSupported(.autoExpose) { device.exposureMode = .autoExpose }
      }
    }
  }

  // MARK: Recording

  func start(directory: URL, baseInterval: Double, stageFrames: Int,
             completion: @escaping (Result<Void, Error>) -> Void) {
    queue.async {
      guard self.state == .previewing, !self.interrupted else {
        return completion(.failure(TimelapseException("Open the camera before recording.")))
      }
      do {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      } catch {
        return completion(.failure(error))
      }
      self.directory = directory
      self.interval = max(0.1, baseInterval)
      self.stageFrames = max(60, stageFrames)
      self.framesInStage = 0
      self.lastKept = -Double.infinity
      self.lastFlush = 0
      self.activeTotal = 0
      self.activeSince = self.interrupted ? nil : CFAbsoluteTimeGetCurrent()
      self.rotation = self.captureRotation()
      self.failure = nil
      self.writer = nil
      self.writerInput = nil
      self.adaptor = nil
      var timeline = Timeline()
      timeline.startedAt = Date().timeIntervalSince1970 * 1000
      timeline.camera = Self.simulator ? "Simulated" : (self.device?.localizedName ?? "")
      self.timeline = timeline
      self.state = .recording
      DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = true }
      self.emit(force: true)
      completion(.success(()))
    }
  }

  func setPaused(_ paused: Bool, completion: @escaping (Result<Void, Error>) -> Void) {
    queue.async {
      guard self.state == .recording || self.state == .paused else {
        return completion(.failure(TimelapseException("Nothing is recording.")))
      }
      if paused && self.state == .recording {
        self.settleActive()
        self.state = .paused
        self.setDimmed(false)
        if let directory = self.directory { try? self.timeline?.write(directory) }
      } else if !paused && self.state == .paused {
        self.state = .recording
        if !self.interrupted { self.activeSince = CFAbsoluteTimeGetCurrent() }
      }
      self.emit(force: true)
      completion(.success(()))
    }
  }

  func stop(completion: @escaping (Result<[String: Any], Error>) -> Void) {
    queue.async {
      guard self.state == .recording || self.state == .paused, var timeline = self.timeline,
            let directory = self.directory else {
        return completion(.failure(TimelapseException("Nothing is recording.")))
      }
      self.settleActive()
      self.state = .previewing
      self.timeline = nil
      timeline.endedAt = Date().timeIntervalSince1970 * 1000
      timeline.activeSeconds = self.activeTotal
      // Persist the frame index before finalizing. If the app exits during
      // finishWriting, recovery can still inspect the last playable fragment.
      try? timeline.write(directory)
      timeline.finished = true
      DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
      let writer = self.writer
      let input = self.writerInput
      self.writer = nil
      self.writerInput = nil
      self.adaptor = nil
      let failure = self.failure
      self.failure = nil
      self.directory = nil
      self.emit(force: true)
      self.setDimmed(false)
      // Finalize the frames we did get if a later append failed.
      guard let writer, let input, timeline.frames.count >= 2 else {
        if writer?.status == .writing { writer?.cancelWriting() }
        return completion(.failure(TimelapseException(failure ?? "That was too short to make a timelapse. Record for at least a few seconds.")))
      }
      guard writer.status == .writing else {
        return completion(.failure(TimelapseException(writer.error?.localizedDescription ?? "Recording stopped unexpectedly.")))
      }
      input.markAsFinished()
      writer.endSession(atSourceTime: CMTime(value: CMTimeValue(timeline.frames.count), timescale: CMTimeScale(timeline.fps)))
      writer.finishWriting {
        self.queue.async {
          guard writer.status == .completed else {
            return completion(.failure(TimelapseException(writer.error?.localizedDescription ?? "The recording couldn't be saved.")))
          }
          do {
            try timeline.write(directory)
            completion(.success(timeline.summary))
          } catch {
            completion(.failure(error))
          }
        }
      }
    }
  }

  func cancel(completion: @escaping () -> Void) {
    queue.async {
      defer { completion() }
      guard self.state == .recording || self.state == .paused else { return }
      if self.writer?.status == .writing { self.writer?.cancelWriting() }
      self.setDimmed(false)
      self.writer = nil
      self.writerInput = nil
      self.adaptor = nil
      self.timeline = nil
      self.directory = nil
      self.failure = nil
      self.activeSince = nil
      self.state = .previewing
      DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
      self.emit(force: true)
    }
  }

  /// Dims the screen during long sessions. The previous brightness returns
  /// when dimming ends.
  func setDimmed(_ dimmed: Bool) {
    DispatchQueue.main.async {
      let screen = UIScreen.main
      if dimmed {
        if self.savedBrightness == nil { self.savedBrightness = screen.brightness }
        screen.brightness = 0.02
      } else if let saved = self.savedBrightness {
        screen.brightness = saved
        self.savedBrightness = nil
      }
    }
  }

  private func activeSeconds() -> Double {
    activeTotal + (activeSince.map { CFAbsoluteTimeGetCurrent() - $0 } ?? 0)
  }

  private func settleActive() {
    if let since = activeSince { activeTotal += CFAbsoluteTimeGetCurrent() - since }
    activeSince = nil
  }

  /// Clockwise degrees that turn a sensor frame upright, from how the phone
  /// is held when recording starts.
  private func captureRotation() -> Int {
    #if targetEnvironment(simulator)
    return simulatorLandscape ? 0 : 90
    #else
    if #available(iOS 17.0, *), let device {
      let coordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: nil)
      let angle = Int(coordinator.videoRotationAngleForHorizonLevelCapture.rounded()) % 360
      return (angle + 360) % 360
    }
    let front = device?.position == .front
    let orientation = DispatchQueue.main.sync { UIDevice.current.orientation }
    switch orientation {
    case .landscapeLeft: return front ? 180 : 0
    case .landscapeRight: return front ? 0 : 180
    case .portraitUpsideDown: return 270
    default: return 90
    }
    #endif
  }

  // MARK: Frames

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                     from connection: AVCaptureConnection) {
    guard let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    keep(pixels)
  }

  private func keep(_ pixels: CVPixelBuffer) {
    guard state == .recording, !interrupted, failure == nil, timeline != nil else {
      if state == .recording { emit() }
      return
    }
    let active = activeSeconds()
    guard active - lastKept >= interval else { return emit() }
    if writer == nil {
      do { try makeWriter(for: pixels) } catch {
        failure = error.localizedDescription
        return emit(force: true)
      }
    }
    guard writer?.status == .writing else {
      failure = writer?.error?.localizedDescription ?? "Recording stopped unexpectedly."
      return emit(force: true)
    }
    guard let writerInput, let adaptor, writerInput.isReadyForMoreMediaData,
          let count = timeline?.frames.count else { return emit() }
    let time = CMTime(value: CMTimeValue(count), timescale: 30)
    guard adaptor.append(pixels, withPresentationTime: time) else {
      failure = writer?.error?.localizedDescription ?? "The recording stopped unexpectedly."
      return emit(force: true)
    }
    // Keep a steady cadence even when a frame arrives a little late.
    lastKept = lastKept.isFinite && active - lastKept < interval * 2 ? lastKept + interval : active
    timeline?.frames.append(active)
    timeline?.clock.append(Date().timeIntervalSince1970 * 1000)
    framesInStage += 1
    if framesInStage >= stageFrames {
      framesInStage = 0
      interval *= 2
    }
    if count + 1 - lastFlush >= 30, let directory {
      lastFlush = count + 1
      try? timeline?.write(directory)
    }
    emit(force: true)
  }

  private func makeWriter(for pixels: CVPixelBuffer) throws {
    guard let directory, timeline != nil else { return }
    let width = CVPixelBufferGetWidth(pixels)
    let height = CVPixelBufferGetHeight(pixels)
    let url = directory.appendingPathComponent("master.mov")
    try? FileManager.default.removeItem(at: url)
    let writer = try AVAssetWriter(outputURL: url, fileType: .mov)
    // A crash still leaves a playable file up to the last fragment. The
    // interval is in master time, where a second holds 30 kept frames.
    writer.movieFragmentInterval = CMTime(seconds: 1, preferredTimescale: 600)
    // About 30 Mbps at 12 MP on the 30 fps master timeline, roughly 120 KB a frame.
    let bitrate = min(60_000_000, max(12_000_000, Int(Double(width * height) * 2.5)))
    var settings: [String: Any] = [
      AVVideoCodecKey: AVVideoCodecType.hevc,
      AVVideoWidthKey: width,
      AVVideoHeightKey: height,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: bitrate,
        AVVideoExpectedSourceFrameRateKey: 30,
        AVVideoMaxKeyFrameIntervalKey: 60,
        AVVideoAllowFrameReorderingKey: false,
      ],
    ]
    if !writer.canApply(outputSettings: settings, forMediaType: .video) {
      settings[AVVideoCodecKey] = AVVideoCodecType.h264
    }
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    input.expectsMediaDataInRealTime = true
    input.transform = uprightTransform(width: width, height: height)
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
    guard writer.canAdd(input) else { throw TimelapseException("This camera format can't be recorded.") }
    writer.add(input)
    guard writer.startWriting() else {
      throw TimelapseException(writer.error?.localizedDescription ?? "Recording couldn't start.")
    }
    writer.startSession(atSourceTime: .zero)
    self.writer = writer
    self.writerInput = input
    self.adaptor = adaptor
    timeline?.width = width
    timeline?.height = height
    timeline?.rotation = rotation
    timeline?.mirrored = mirrored
  }

  /// Lets ordinary players show the master upright. Exports orient frames
  /// from the timeline instead.
  private func uprightTransform(width: Int, height: Int) -> CGAffineTransform {
    let w = CGFloat(width)
    let h = CGFloat(height)
    switch rotation {
    case 90: return CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: h, ty: 0)
    case 180: return CGAffineTransform(a: -1, b: 0, c: 0, d: -1, tx: w, ty: h)
    case 270: return CGAffineTransform(a: 0, b: -1, c: 1, d: 0, tx: 0, ty: w)
    default: return .identity
    }
  }

  // MARK: Status

  private func emit(force: Bool = false) {
    let now = CFAbsoluteTimeGetCurrent()
    guard force || now - lastStatus >= 0.25 else { return }
    lastStatus = now
    onStatus?([
      "state": state.rawValue,
      "sessionId": directory?.lastPathComponent as Any,
      "frames": timeline?.frames.count ?? 0,
      "activeSeconds": state == .recording || state == .paused ? activeSeconds() : 0,
      "interval": interval,
      "interrupted": interrupted,
      "error": failure as Any,
    ])
  }

  private func observe() {
    guard observers.isEmpty else { return }
    let center = NotificationCenter.default
    observers.append(center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { [weak self] _ in
      self?.setInterrupted(true, background: true)
    })
    observers.append(center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
      self?.setInterrupted(false, background: true)
    })
    observers.append(center.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: session, queue: nil) { [weak self] _ in
      self?.setInterrupted(true)
    })
    observers.append(center.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: session, queue: nil) { [weak self] _ in
      self?.setInterrupted(false)
    })
    observers.append(center.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: nil) { [weak self] _ in
      guard let self else { return }
      self.queue.async {
        if self.state != .idle && !self.session.isRunning { self.session.startRunning() }
      }
    })
  }

  /// Frames stop while the app is in the background or another app takes the
  /// camera. That time doesn't count toward the session.
  private func setInterrupted(_ interrupted: Bool, background: Bool = false) {
    queue.async {
      guard self.state != .idle else { return }
      if background { self.backgrounded = interrupted } else { self.cameraInterrupted = interrupted }
      let value = self.backgrounded || self.cameraInterrupted
      guard self.interrupted != value else { return }
      self.interrupted = value
      if value {
        self.setDimmed(false)
        self.settleActive()
        if let directory = self.directory { try? self.timeline?.write(directory) }
      } else if self.state == .recording {
        self.activeSince = CFAbsoluteTimeGetCurrent()
      }
      self.emit(force: true)
    }
  }

  // MARK: Simulator

  #if targetEnvironment(simulator)
  /// The simulator has no camera, so a moving test scene stands in for one.
  /// The on-disk sensor buffer is always 2016 by 1512. Exercise both
  /// landscape and portrait capture without rotating a take midway through.
  func setSimulatorLandscape(_ landscape: Bool) {
    queue.async { self.simulatorLandscape = landscape }
  }

  private func startSimulator() {
    guard simulatorTimer == nil else { return }
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now(), repeating: .milliseconds(100))
    timer.setEventHandler { [weak self] in self?.simulatedFrame() }
    timer.resume()
    simulatorTimer = timer
  }

  private func simulatedFrame() {
    let landscape = timeline == nil ? simulatorLandscape : rotation == 0
    let size = landscape ? CGSize(width: 2016, height: 1512) : CGSize(width: 1512, height: 2016)
    let upright = SimulatedScene.image(size: size, time: Date())
    let sensor = landscape ? upright : upright.oriented(.left)
    let stored = sensor.transformed(by: CGAffineTransform(translationX: -sensor.extent.minX, y: -sensor.extent.minY))
    if simulatorPool == nil {
      let attributes: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: 2016,
        kCVPixelBufferHeightKey as String: 1512,
        kCVPixelBufferIOSurfacePropertiesKey as String: [:],
      ]
      CVPixelBufferPoolCreate(nil, nil, attributes as CFDictionary, &simulatorPool)
    }
    var pixels: CVPixelBuffer?
    guard let pool = simulatorPool,
          CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pixels) == kCVReturnSuccess,
          let pixels else { return }
    simulatorContext.render(stored, to: pixels)
    keep(pixels)
    if let onSimulatedFrame {
      let small = upright.transformed(by: CGAffineTransform(scaleX: 0.3, y: 0.3))
      if let image = simulatorContext.createCGImage(small, from: small.extent) { onSimulatedFrame(image) }
    }
  }
  #endif
}

/// A test scene with a slowly shifting background, a moving ball and a clock.
enum SimulatedScene {
  static func image(size: CGSize, time: Date) -> CIImage {
    let t = time.timeIntervalSince1970
    let hue = CGFloat(t.truncatingRemainder(dividingBy: 120) / 120)
    let top = UIColor(hue: hue, saturation: 0.45, brightness: 0.55, alpha: 1)
    let bottom = UIColor(hue: (hue + 0.25).truncatingRemainder(dividingBy: 1), saturation: 0.5, brightness: 0.25, alpha: 1)
    let rect = CGRect(origin: .zero, size: size)
    let background = CIFilter(name: "CILinearGradient", parameters: [
      "inputPoint0": CIVector(x: 0, y: size.height),
      "inputPoint1": CIVector(x: size.width * 0.3, y: 0),
      "inputColor0": CIColor(color: top),
      "inputColor1": CIColor(color: bottom),
    ])!.outputImage!.cropped(to: rect)
    let phase = t.truncatingRemainder(dividingBy: 20) / 20 * 2 * .pi
    let center = CIVector(x: size.width / 2 + cos(phase) * size.width * 0.25,
                          y: size.height * 0.45 + sin(phase * 2) * size.height * 0.12)
    let ball = CIFilter(name: "CIRadialGradient", parameters: [
      "inputCenter": center,
      "inputRadius0": size.width * 0.09,
      "inputRadius1": size.width * 0.1,
      "inputColor0": CIColor(red: 0.96, green: 0.63, blue: 0.81, alpha: 1),
      "inputColor1": CIColor(red: 0, green: 0, blue: 0, alpha: 0),
    ])!.outputImage!.cropped(to: rect)
    let formatter = DateFormatter()
    formatter.dateFormat = "HH:mm:ss"
    var image = ball.composited(over: background)
    for (text, scale, y) in [(formatter.string(from: time), 0.115, 0.66), ("SIMULATED CAMERA", 0.042, 0.59)] {
      guard let label = CIFilter(name: "CITextImageGenerator", parameters: [
        "inputText": text,
        "inputFontName": "Menlo-Bold",
        "inputFontSize": size.width * scale,
        "inputScaleFactor": 1,
      ])?.outputImage else { continue }
      let placed = label.transformed(by: CGAffineTransform(
        translationX: (size.width - label.extent.width) / 2 - label.extent.minX,
        y: size.height * y - label.extent.minY))
      image = placed.composited(over: image)
    }
    return image.cropped(to: rect)
  }
}
