import SwiftUI
import FirebaseCore
import FirebaseAppCheck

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
    }
    var body: some Scene { WindowGroup { RootView() } }
}

/// Release builds attest with App Attest (iOS) / DeviceCheck fallback.
final class PlainsightAppCheckFactory: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? {
        if #available(iOS 14.0, macOS 14.0, *) { return AppAttestProvider(app: app) }
        return DeviceCheckProvider(app: app)
    }
}
