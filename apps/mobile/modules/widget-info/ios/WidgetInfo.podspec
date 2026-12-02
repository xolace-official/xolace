Pod::Spec.new do |s|
  s.name           = 'WidgetInfo'
  s.version        = '1.0.0'
  s.summary        = 'Says whether a Xolace widget is placed'
  s.description    = 'Reads WidgetKit current configurations for the app widget kinds.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '15.1'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WidgetKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
