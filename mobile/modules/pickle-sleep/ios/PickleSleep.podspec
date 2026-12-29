Pod::Spec.new do |s|
  s.name = 'PickleSleep'
  s.version = '1.0.0'
  s.summary = 'Opt-in Apple Health sleep synchronization'
  s.license = 'UNLICENSED'
  s.author = 'Pickle Balls'
  s.homepage = 'https://pickle-balls.com'
  s.platforms = { :ios => '16.4' }
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'HealthKit', 'BackgroundTasks', 'Security'
  s.source_files = '**/*.swift'
end
