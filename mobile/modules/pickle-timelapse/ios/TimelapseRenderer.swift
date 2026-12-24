import AVFoundation
import CoreImage
import UIKit

/// Builds finished frames: orient, crop, scale, frost the card area, overlay.
final class FrameComposer {
  let size: CGSize
  private let spec: EditSpec
  private let timeline: Timeline
  private let overlay: Overlay
  private let orientation: CGImagePropertyOrientation

  /// `rawScale` is how much smaller the incoming frames are than the master.
  init(spec: EditSpec, timeline: Timeline, maxEdge: CGFloat? = nil) {
    self.spec = spec
    self.timeline = timeline
    orientation = Self.orientation(rotation: timeline.rotation, mirrored: timeline.mirrored)
    var size = Self.outputSize(spec: spec, timeline: timeline)
    if let maxEdge, max(size.width, size.height) > maxEdge {
      let scale = maxEdge / max(size.width, size.height)
      size = CGSize(width: (size.width * scale).rounded(), height: (size.height * scale).rounded())
    }
    self.size = size
    overlay = Overlay(size: size, spec: spec, timeline: timeline)
  }

  static func orientation(rotation: Int, mirrored: Bool) -> CGImagePropertyOrientation {
    switch (rotation, mirrored) {
    case (90, false): return .right
    case (90, true): return .leftMirrored
    case (180, false): return .down
    case (180, true): return .downMirrored
    case (270, false): return .left
    case (270, true): return .rightMirrored
    case (_, true): return .upMirrored
    default: return .up
    }
  }

  static func aspectRatio(_ spec: EditSpec, upright: CGSize) -> CGFloat {
    switch spec.aspect {
    case "9:16": return 9.0 / 16.0
    case "4:5": return 4.0 / 5.0
    case "1:1": return 1
    case "16:9": return 16.0 / 9.0
    case "original": return upright.width / upright.height
    // Vertical for a phone held upright, widescreen when it was on its side.
    default: return upright.width > upright.height ? 16.0 / 9.0 : 9.0 / 16.0
    }
  }

  static func cropSize(spec: EditSpec, upright: CGSize) -> CGSize {
    let ratio = aspectRatio(spec, upright: upright)
    if upright.width / upright.height > ratio {
      return CGSize(width: upright.height * ratio, height: upright.height)
    }
    return CGSize(width: upright.width, height: upright.width / ratio)
  }

  /// Full crop resolution unless a smaller size was chosen. Even dimensions
  /// keep every encoder happy.
  static func outputSize(spec: EditSpec, timeline: Timeline) -> CGSize {
    let sideways = timeline.rotation % 180 != 0
    let upright = CGSize(width: CGFloat(sideways ? timeline.height : timeline.width),
                         height: CGFloat(sideways ? timeline.width : timeline.height))
    var crop = cropSize(spec: spec, upright: upright)
    let limit: CGFloat? = spec.resolution == "2160" ? 2160 : spec.resolution == "1080" ? 1080 : nil
    if let limit, min(crop.width, crop.height) > limit {
      let scale = limit / min(crop.width, crop.height)
      crop = CGSize(width: crop.width * scale, height: crop.height * scale)
    }
    func even(_ value: CGFloat) -> CGFloat { max(2, (value / 2).rounded(.down) * 2) }
    return CGSize(width: even(crop.width), height: even(crop.height))
  }

  func compose(_ raw: CIImage, frame: Int) -> CIImage {
    let oriented = raw.oriented(orientation)
    let upright = oriented.transformed(by: CGAffineTransform(translationX: -oriented.extent.minX, y: -oriented.extent.minY))
    let crop = Self.cropSize(spec: spec, upright: upright.extent.size)
    let origin = CGPoint(x: (upright.extent.width - crop.width) / 2, y: (upright.extent.height - crop.height) / 2)
    var image = upright.cropped(to: CGRect(origin: origin, size: crop))
      .transformed(by: CGAffineTransform(translationX: -origin.x, y: -origin.y))
    let scale = size.width / crop.width
    if abs(scale - 1) > 0.001 {
      image = scale < 1
        ? image.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: scale, kCIInputAspectRatioKey: 1])
        : image.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    }
    let bounds = CGRect(origin: .zero, size: size)
    image = image.cropped(to: bounds)
    if let mask = overlay.blurMask {
      let blurred = image.clampedToExtent().applyingGaussianBlur(sigma: overlay.blurRadius).cropped(to: bounds)
      image = blurred.applyingFilter("CIBlendWithMask", parameters: [
        kCIInputBackgroundImageKey: image,
        kCIInputMaskImageKey: mask,
      ])
    }
    if let static_ = overlay.image { image = static_.composited(over: image) }
    let elapsed = frame == timeline.frames.count - 1 ? timeline.activeSeconds : timeline.frames[frame]
    if let counter = overlay.liveTime(elapsed) {
      image = counter.composited(over: image)
    }
    return image.cropped(to: bounds)
  }
}

enum TimelapseRenderer {
  static let context = CIContext(options: [.cacheIntermediates: false])

  static func outputSeconds(spec: EditSpec, timeline: Timeline) -> Double {
    let seconds = spec.lengthMode == "speed"
      ? timeline.activeSeconds / max(1, spec.speed)
      : spec.targetSeconds
    // A short recording should never be stretched into slow motion.
    return max(1, min(seconds, timeline.activeSeconds, 600))
  }

  /// 60 fps when the session has a fresh frame for each one. Otherwise 30,
  /// since a higher rate would only repeat frames and double the file size.
  static func outputFPS(spec: EditSpec, timeline: Timeline) -> Int32 {
    if spec.fps > 0 { return Int32(min(max(spec.fps, 12), 60)) }
    let needed = outputSeconds(spec: spec, timeline: timeline) * 60
    return Double(timeline.frames.count) >= needed ? 60 : 30
  }

  static func outputFrameCount(spec: EditSpec, timeline: Timeline) -> Int {
    let fps = Double(outputFPS(spec: spec, timeline: timeline))
    return max(1, Int((outputSeconds(spec: spec, timeline: timeline) * fps).rounded()))
  }

  /// One finished frame as a JPEG, for the editor's live preview and thumbnails.
  static func preview(directory: URL, spec: EditSpec, fraction: Double, maxEdge: Int, output: URL) async throws -> [String: Any] {
    let frames = try PreviewFrames(directory: directory, spec: spec, maxEdge: CGFloat(maxEdge))
    let rendered = try await frames.image(at: frames.index(at: fraction))
    guard let data = UIImage(cgImage: rendered).jpegData(compressionQuality: 0.86) else {
      throw TimelapseException("The preview couldn't be drawn.")
    }
    try FileManager.default.createDirectory(at: output.deletingLastPathComponent(), withIntermediateDirectories: true)
    try data.write(to: output, options: .atomic)
    return ["uri": output.absoluteString, "width": rendered.width, "height": rendered.height]
  }

  /// Writes the finished video. Frames are read from the master in order and
  /// picked by capture time, so speed stays even across the whole session.
  static func export(directory: URL, spec: EditSpec, output: URL, cancelled: @escaping () -> Bool,
                     progress: @escaping (Double) -> Void) async throws -> [String: Any] {
    let timeline = try Timeline.read(directory)
    guard timeline.frames.count >= 2 else { throw TimelapseException("This timelapse has no frames.") }
    let composer = FrameComposer(spec: spec, timeline: timeline)
    let fps = outputFPS(spec: spec, timeline: timeline)
    let indices = timeline.frameIndices(count: outputFrameCount(spec: spec, timeline: timeline))

    let asset = AVURLAsset(url: directory.appendingPathComponent("master.mov"))
    guard let track = try await asset.loadTracks(withMediaType: .video).first else {
      throw TimelapseException("The master file is missing its video.")
    }
    let reader = try AVAssetReader(asset: asset)
    let source = AVAssetReaderTrackOutput(track: track, outputSettings: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
    ])
    source.alwaysCopiesSampleData = false
    guard reader.canAdd(source) else { throw TimelapseException("The master file can't be read.") }
    reader.add(source)

    try? FileManager.default.removeItem(at: output)
    try FileManager.default.createDirectory(at: output.deletingLastPathComponent(), withIntermediateDirectories: true)
    let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
    let width = Int(composer.size.width)
    let height = Int(composer.size.height)
    // Generous bitrate: about 0.1 bits per pixel per frame, within 8 to 80 Mbps.
    let bitrate = min(80_000_000, max(8_000_000, Int(Double(width * height) * Double(fps) * 0.1)))
    var settings: [String: Any] = [
      AVVideoCodecKey: AVVideoCodecType.hevc,
      AVVideoWidthKey: width,
      AVVideoHeightKey: height,
      AVVideoColorPropertiesKey: [
        AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
      ],
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: bitrate,
        AVVideoExpectedSourceFrameRateKey: fps,
        AVVideoMaxKeyFrameIntervalKey: Int(fps) * 2,
      ],
    ]
    if !writer.canApply(outputSettings: settings, forMediaType: .video) {
      settings[AVVideoCodecKey] = AVVideoCodecType.h264
    }
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: width,
      kCVPixelBufferHeightKey as String: height,
      kCVPixelBufferIOSurfacePropertiesKey as String: [:],
    ])
    guard writer.canAdd(input) else { throw TimelapseException("This export size isn't supported.") }
    writer.add(input)
    guard reader.startReading() else {
      throw TimelapseException(reader.error?.localizedDescription ?? "The master file can't be read.")
    }
    guard writer.startWriting() else {
      throw TimelapseException(writer.error?.localizedDescription ?? "The export couldn't start.")
    }
    writer.startSession(atSourceTime: .zero)
    let colorSpace = CGColorSpace(name: CGColorSpace.itur_709) ?? CGColorSpaceCreateDeviceRGB()

    var current: CVPixelBuffer?
    var currentIndex = -1
    var lastReported = -1.0
    do {
      for (k, wanted) in indices.enumerated() {
        if cancelled() { throw TimelapseException("Export canceled.") }
        while currentIndex < wanted, let sample = source.copyNextSampleBuffer() {
          guard let pixels = CMSampleBufferGetImageBuffer(sample) else { continue }
          current = pixels
          currentIndex = Int((CMSampleBufferGetPresentationTimeStamp(sample).seconds * Double(timeline.fps)).rounded())
        }
        guard let current, currentIndex >= wanted else {
          throw TimelapseException(reader.error?.localizedDescription ?? "The master file ended early.")
        }
        let frame = autoreleasepool { composer.compose(CIImage(cvPixelBuffer: current), frame: min(currentIndex, timeline.frames.count - 1)) }
        while !input.isReadyForMoreMediaData {
          if cancelled() { throw TimelapseException("Export canceled.") }
          guard writer.status == .writing else {
            throw TimelapseException(writer.error?.localizedDescription ?? "Export stopped unexpectedly.")
          }
          try await Task.sleep(nanoseconds: 2_000_000)
        }
        guard let pool = adaptor.pixelBufferPool else {
          throw TimelapseException(writer.error?.localizedDescription ?? "The export stopped unexpectedly.")
        }
        var target: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pool, &target)
        guard let target else { throw TimelapseException("Ran out of memory while exporting.") }
        context.render(frame, to: target, bounds: CGRect(x: 0, y: 0, width: width, height: height), colorSpace: colorSpace)
        guard adaptor.append(target, withPresentationTime: CMTime(value: CMTimeValue(k), timescale: fps)) else {
          throw TimelapseException(writer.error?.localizedDescription ?? "The export stopped unexpectedly.")
        }
        let done = Double(k + 1) / Double(indices.count)
        if done - lastReported >= 0.01 || k == indices.count - 1 {
          lastReported = done
          progress(done)
        }
      }
    } catch {
      reader.cancelReading()
      if writer.status == .writing { writer.cancelWriting() }
      try? FileManager.default.removeItem(at: output)
      throw error
    }
    reader.cancelReading()
    input.markAsFinished()
    writer.endSession(atSourceTime: CMTime(value: CMTimeValue(indices.count), timescale: fps))
    await writer.finishWriting()
    guard writer.status == .completed else {
      throw TimelapseException(writer.error?.localizedDescription ?? "The export couldn't be saved.")
    }
    let bytes = (try? FileManager.default.attributesOfItem(atPath: output.path)[.size] as? NSNumber)?.intValue ?? 0
    return [
      "uri": output.absoluteString,
      "width": width,
      "height": height,
      "duration": Double(indices.count) / Double(fps),
      "sizeBytes": bytes,
    ]
  }
}

/// An editor and a rendered MP4 share the same crop, overlays and sampling.
/// Decode directly into the view, without a temporary file or a full export.
final class PreviewFrames {
  private let generator: AVAssetImageGenerator
  private let composer: FrameComposer
  private let indices: [Int]
  private let fps: CMTimeScale

  init(directory: URL, spec: EditSpec, maxEdge: CGFloat) throws {
    let timeline = try Timeline.read(directory)
    guard !timeline.frames.isEmpty else { throw TimelapseException("This timelapse has no frames.") }
    fps = CMTimeScale(timeline.fps)
    composer = FrameComposer(spec: spec, timeline: timeline, maxEdge: maxEdge)
    indices = timeline.frameIndices(count: TimelapseRenderer.outputFrameCount(spec: spec, timeline: timeline))
    let asset = AVURLAsset(url: directory.appendingPathComponent("master.mov"))
    generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = false
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero
    let full = FrameComposer.outputSize(spec: spec, timeline: timeline)
    let shrink = min(1, composer.size.width / full.width * 1.15)
    generator.maximumSize = CGSize(width: CGFloat(timeline.width) * shrink, height: CGFloat(timeline.height) * shrink)
  }

  func index(at fraction: Double) -> Int {
    indices[Int((min(1, max(0, fraction)) * Double(indices.count - 1)).rounded())]
  }

  func image(at index: Int) async throws -> CGImage {
    let time = CMTime(value: CMTimeValue(index), timescale: fps)
    let raw = try await generator.image(at: time).image
    let frame = composer.compose(CIImage(cgImage: raw), frame: index)
    guard let image = TimelapseRenderer.context.createCGImage(frame, from: CGRect(origin: .zero, size: composer.size))
      else { throw TimelapseException("Couldn't draw this frame.") }
    return image
  }

  static func draw(previous: PreviewFrames?, directory: URL, spec: EditSpec, fraction: Double)
    async -> Result<(PreviewFrames, Int, CGImage), Error> {
    do {
      let frames = try previous ?? PreviewFrames(directory: directory, spec: spec, maxEdge: 1080)
      let index = frames.index(at: fraction)
      return .success((frames, index, try await frames.image(at: index)))
    } catch {
      return .failure(error)
    }
  }
}
