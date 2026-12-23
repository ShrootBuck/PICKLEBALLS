Pod::Spec.new do |s|
  s.name           = 'PickleAppIcon'
  s.version        = '1.0.0'
  s.summary        = 'Alternate app icons for Pickle Balls'
  s.description    = 'Reads and switches the home screen icon between the bundled alternates.'
  s.license        = 'UNLICENSED'
  s.author         = 'Pickle Balls'
  s.homepage       = 'https://pickle-balls.com'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '**/*.{h,m,swift}'
end
