import SwiftUI
import UserNotifications

struct TicketAlert:Decodable {
    let stem, subtitle, identifier:String
    let created:Double
    var request:UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = subtitle
        content.body = stem.replacingOccurrences(of:"^[0-9]{4}-[0-9]{2}-[0-9]{2} ",with:"",options:.regularExpression)
        content.threadIdentifier = stem
        content.userInfo = ["stem":stem]
        return UNNotificationRequest(identifier:identifier,content:content,trigger:nil)
    }
}

@MainActor final class TicketAlerts:NSObject,NSApplicationDelegate,ObservableObject,UNUserNotificationCenterDelegate {
    @Published var destination:String?
    @Published var authorization:UNAuthorizationStatus = .notDetermined
    private var draining = false
    private let inbox = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0]
        .appendingPathComponent("Toki-Dash/Alerts",isDirectory:true)
    func applicationWillFinishLaunching(_ notification:Notification) {
        UNUserNotificationCenter.current().delegate = self
    }
    func applicationDidFinishLaunching(_ notification:Notification) {
        Task {
            let center = UNUserNotificationCenter.current()
            if await center.notificationSettings().authorizationStatus == .notDetermined {
                _ = try? await center.requestAuthorization(options:[.alert])
            }
            await syncPermission()
            while !Task.isCancelled {
                await drain()
                try? await Task.sleep(for:.seconds(4))
            }
        }
    }
    func applicationDidBecomeActive(_ notification:Notification) {
        Task {await syncPermission()}
    }
    func syncPermission() async {
        authorization = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    }
    private func drain() async {
        guard !draining, let urls = try? FileManager.default.contentsOfDirectory(at:inbox,includingPropertiesForKeys:nil,options:.skipsHiddenFiles), !urls.isEmpty else {return}
        draining = true
        defer {draining = false}
        await syncPermission()
        guard authorization != .notDetermined else {return}
        for url in urls where url.pathExtension == "json" {
            guard let data = try? Data(contentsOf:url), let alert = try? JSONDecoder().decode(TicketAlert.self,from:data) else {continue}
            if authorization != .denied && Date().timeIntervalSince1970 - alert.created < 3600 {
                do {try await UNUserNotificationCenter.current().add(alert.request)}
                catch {continue}
            }
            try? FileManager.default.removeItem(at:url)
        }
    }
    nonisolated func userNotificationCenter(_ center:UNUserNotificationCenter,willPresent notification:UNNotification,withCompletionHandler completionHandler:@escaping (UNNotificationPresentationOptions)->Void) {
        completionHandler([.banner,.list])
    }
    nonisolated func userNotificationCenter(_ center:UNUserNotificationCenter,didReceive response:UNNotificationResponse,withCompletionHandler completionHandler:@escaping ()->Void) {
        let stem = response.notification.request.content.userInfo["stem"] as? String
        Task { @MainActor in
            if let stem {
                self.destination = stem
                NSApp.activate(ignoringOtherApps:true)
                NSApp.windows.first(where:{$0.canBecomeMain})?.makeKeyAndOrderFront(nil)
            }
            completionHandler()
        }
    }
}
