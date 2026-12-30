Pod::Spec.new do |s|
  s.name           = 'ChatPush'
  s.version        = '1.0.0'
  s.summary        = 'Sends a reply written on a chat notification'
  s.description    = 'The app half of chat notifications. The extension half is added by plugins/with-chat-notification-service.js.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.dependency 'ExpoNotifications'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '{App,Shared}/**/*.swift'
end
