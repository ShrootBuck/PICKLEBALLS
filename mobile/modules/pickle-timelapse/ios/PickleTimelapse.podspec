Pod::Spec.new do |s|
  s.name           = 'PickleTimelapse'
  s.version        = '1.0.0'
  s.summary        = 'Timelapse capture and export for Pickle Balls'
  s.description    = 'Records sparse full-resolution frames and renders styled timelapse videos.'
  s.license        = 'UNLICENSED'
  s.author         = 'Pickle Balls'
  s.homepage       = 'https://pickle-balls.com'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'AVFoundation', 'CoreImage', 'Photos'
  s.source_files   = '**/*.{h,m,swift}'
end
