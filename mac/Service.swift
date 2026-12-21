import SwiftUI
import UniformTypeIdentifiers

let local = "http://127.0.0.1:8794"

let project = Bundle.main.bundleURL.deletingLastPathComponent()
let turquoise = Color(red:38/255, green:187/255, blue:203/255)
let yellow = Color(red:1, green:249/255, blue:0)

func pop(_ size:CGFloat, _ weight:String = "Regular") -> Font {
    .custom("Poppins-" + weight, fixedSize:size)
}

struct Queue: Decodable { let running:Bool }
func pythonEnvironment() -> [String:String] {
    var env = ProcessInfo.processInfo.environment
    env["PATH"] = "/Library/Frameworks/Python.framework/Versions/3.11/bin:/opt/homebrew/bin:/usr/local/bin:" + (env["PATH"] ?? "/usr/bin:/bin")
    return env
}
struct Change: Decodable, Identifiable {
    let name, kind:String
    let old, new:[Int]
    var id:String { "review.\(name).\(kind).\(old).\(new)" }
    func price(_ data:[Int]) -> String {
        data.isEmpty ? "Unknown" : data.map { String(format:"$%.2f", Double($0)/100) }.joined(separator:" / ")
    }
    var before:String { kind == "New to boards" ? "Absent" : price(old) }
    var after:String { price(new) }
}
struct Check: Decodable {
    var message:String?
    var changes:[Change]?
    var checked:Double?
    var push:Bool?
}
struct Failure:LocalizedError {
    let problem:String
    var errorDescription:String? { problem }
}

@MainActor
final class Service:ObservableObject {
    @Published var check = Check(message:"Connecting to menu server…")
    @Published var queue:Queue?
    @Published var ready = false
    @Published var issue = ""
    var process:Process?
    func request(_ path:String, body:[String:Any]? = nil) async throws -> Data {
        var req = URLRequest(url:URL(string:path.hasPrefix("https://") ? path : local + path)!)
        req.timeoutInterval = body == nil ? 10 : 60
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.setValue("1",forHTTPHeaderField:"X-Toki-Dash")
        if let body {
            req.httpMethod = "POST"
            req.setValue(local,forHTTPHeaderField:"Origin")
            req.setValue("application/json",forHTTPHeaderField:"Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject:body)
        }
        let (data, response) = try await URLSession.shared.data(for:req)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            let result = try? JSONSerialization.jsonObject(with:data) as? [String:Any]
            throw Failure(problem:result?["error"] as? String ?? "Service unavailable")
        }
        return data
    }
    func refresh() async {
        do {
            check = try JSONDecoder().decode(Check.self,from:await request("/api/dash/menu"))
            ready = true
            issue = ""
        } catch {
            ready = false
            issue = "Menu server offline"
        }
        queue = try? JSONDecoder().decode(Queue.self,from:await request("/api/dash/tickets"))
    }
    func connect() async {
        if (try? await request("/api/dash/menu")) == nil && process?.isRunning != true {
            let server = Process()
            server.executableURL = URL(fileURLWithPath:"/usr/bin/env")
            server.currentDirectoryURL = project
            server.environment = pythonEnvironment()
            server.arguments = ["python3","scripts/toki_server.py","--port","8794","--bind","127.0.0.1"]
            do { try server.run(); process = server }
            catch { issue = error.localizedDescription }
            try? await Task.sleep(for:.seconds(1))
        }
        await refresh()
    }
}
