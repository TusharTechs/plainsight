import SwiftUI
import DeviceCheck
import FirebaseCore
import FirebaseAppCheck
import FirebaseRemoteConfig

@main struct PlainsightApp: App {
    init() {
        #if DEBUG
        // Local development: App Check debug provider. The token is read from the AppCheckDebugToken
        // environment variable and registered in the Firebase console; it is never committed.
        AppCheck.setAppCheckProviderFactory(AppCheckDebugProviderFactory())
        #else
        AppCheck.setAppCheckProviderFactory(PlainsightAppCheckFactory())
        #endif
        FirebaseApp.configure()
        // Remote Config: the cloud model name (shared with the web app) can change without an app update.
        let rc = RemoteConfig.remoteConfig()
        rc.setDefaults(["cloud_model": "gemini-3.5-flash-lite" as NSObject])
        Task { _ = try? await rc.fetchAndActivate() }
    }
    var body: some Scene { WindowGroup { RootView() } }
}

/// Release builds attest with App Attest where the device supports it, otherwise DeviceCheck.
final class PlainsightAppCheckFactory: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? {
        if DCAppAttestService.shared.isSupported { return AppAttestProvider(app: app) }
        return DeviceCheckProvider(app: app)
    }
}
