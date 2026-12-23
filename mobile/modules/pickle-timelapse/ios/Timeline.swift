import AVFoundation
import ExpoModulesCore
import Foundation

/// Everything needed to rebuild a timelapse from its master file. Written next
/// to `master.mov` and refreshed while recording, so an interrupted session can
/// still be opened.
struct Timeline: Codable {
  var version = 1
  /// Frames sit at this rate on the master's own timeline.
  var fps = 30
  /// Pixel size of the master as stored (sensor orientation).
  var width = 0
  var height = 0
  /// Clockwise degrees that turn a stored frame upright.
  var rotation = 90
  var mirrored = false
  var camera = ""
  /// Unix milliseconds.
  var startedAt: Double = 0
  var endedAt: Double = 0
  /// Recording time, excluding pauses and interruptions.
  var activeSeconds: Double = 0
  var finished = false
  /// Active seconds at which each stored frame was captured.
  var frames: [Double] = []
  /// Unix milliseconds of each stored frame.
  var clock: [Double] = []

  static func read(_ directory: URL) throws -> Timeline {
    let data = try Data(contentsOf: directory.appendingPathComponent("timeline.json"))
    var timeline = try JSONDecoder().decode(Timeline.self, from: data)
    if !timeline.finished {
      // A crash left the session open. Its last frame marks the end.
      timeline.activeSeconds = timeline.frames.last ?? 0
      timeline.endedAt = timeline.clock.last ?? timeline.startedAt
    }
    return timeline
  }

  /// Closes out a session that never finished, keeping only the frames that
  /// made it into the master before it stopped.
  static func recover(_ directory: URL) async throws -> Timeline {
    var timeline = try read(directory)
    if timeline.finished { return timeline }
    let asset = AVURLAsset(url: directory.appendingPathComponent("master.mov"))
    let tracks = (try? await asset.loadTracks(withMediaType: .video)) ?? []
    var readable = 0
    if let track = tracks.first, let range = try? await track.load(.timeRange) {
      readable = Int((range.duration.seconds * Double(timeline.fps)).rounded(.down))
    }
    let count = min(readable, timeline.frames.count)
    guard count >= 2 else { throw TimelapseException("Not enough of this session was saved to recover it.") }
    timeline.frames = Array(timeline.frames.prefix(count))
    timeline.clock = Array(timeline.clock.prefix(count))
    timeline.activeSeconds = timeline.frames.last ?? 0
    timeline.endedAt = timeline.clock.last ?? timeline.startedAt
    timeline.finished = true
    try timeline.write(directory)
    return timeline
  }

  func write(_ directory: URL) throws {
    let data = try JSONEncoder().encode(self)
    try data.write(to: directory.appendingPathComponent("timeline.json"), options: .atomic)
  }

  /// Stored frames whose capture time is closest to evenly spaced moments of
  /// the session. Capture slows down as a session grows, so frames are chosen
  /// by time, not by position.
  func frameIndices(count: Int) -> [Int] {
    guard let first = frames.first, let last = frames.last, count > 0 else { return [] }
    var result: [Int] = []
    result.reserveCapacity(count)
    var index = 0
    for k in 0..<count {
      let target = count == 1 ? first : first + (last - first) * Double(k) / Double(count - 1)
      while index + 1 < frames.count && abs(frames[index + 1] - target) <= abs(frames[index] - target) {
        index += 1
      }
      result.append(index)
    }
    return result
  }

  var summary: [String: Any] {
    [
      "frames": frames.count,
      "activeSeconds": activeSeconds,
      "startedAt": startedAt,
      "endedAt": endedAt,
      "width": rotation % 180 == 0 ? width : height,
      "height": rotation % 180 == 0 ? height : width,
      "camera": camera,
      "finished": finished,
    ]
  }
}

final class TimelapseException: GenericException<String>, @unchecked Sendable {
  override var reason: String { param }
}

func fileURL(_ value: String) -> URL {
  if let url = URL(string: value), url.scheme != nil { return url }
  return URL(fileURLWithPath: value)
}
