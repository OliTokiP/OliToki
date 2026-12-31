import SwiftUI
import UniformTypeIdentifiers
import WebKit

struct WatchWorkspace: View {
    let refresh: Int
    @State private var setup = false
    @State private var revision = 0
    var body: some View {
        VStack(spacing: 4) {
            HStack {
                Text("Build & preview").font(pop(14,"SemiBold"))
                Spacer()
                Button("Toast setup") { setup = true }
            }.padding(.horizontal,18)
            WatchDraft().id(refresh + revision)
        }.sheet(isPresented:$setup) {
            ToastSetup { revision += 1 }
        }
    }
}

private struct WatchDraft: NSViewRepresentable {
    final class Coordinator: NSObject, WKUIDelegate {
        func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
            guard frame.isMainFrame, let window = webView.window else { completionHandler(nil); return }
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.png, .jpeg, .webP]
            panel.allowsMultipleSelection = false
            panel.canChooseDirectories = false
            panel.beginSheetModal(for:window) { response in
                completionHandler(response == .OK ? panel.urls : nil)
            }
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeNSView(context: Context) -> WKWebView {
        let view = WKWebView()
        view.uiDelegate = context.coordinator
        view.load(URLRequest(url: URL(string: local + "/menu-watch.html?dash=1")!,
                             cachePolicy: .reloadIgnoringLocalCacheData))
        return view
    }
    func updateNSView(_ view: WKWebView, context: Context) {}
}

private struct DeploymentReceipt:Decodable {
    let id, target, stage, message, runUrl:String
    let sha, warning:String?
    let done, dry:Bool
}

struct Deployer:View {
    @EnvironmentObject var service:Service
    @State var target = "testing"
    @State var ship = "both"
    @State var source = "main"
    @State var pin = "auto"
    @State var dry = true
    @State var confirm = false
    @State var notes = ""
    @State var asking = false
    @State var busy = false
    @State var result = ""
    @AppStorage("deploy.pending") private var pending = ""
    @State private var runURL:URL?
    func submit(resume:Bool = false) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        let endpoint = "/api/deploy/requests"
        result = "Preparing · Checking the source version…"
        runURL = nil
        do {
            var response:Data
            if resume {
                response = try await service.request(endpoint+"?id="+pending)
            } else {
                let id = UUID().uuidString
                pending = id
                let payload:[String:Any] = ["requestId":id,"target":target,"ship":ship,"source":source,"pin":pin,"promote":target=="restaurant" && source=="testing","dry":dry,"confirm":confirm,"notes":notes]
                response = try await service.request(endpoint,body:payload)
            }
            while true {
                let receipt = try JSONDecoder().decode(DeploymentReceipt.self,from:response)
                pending = receipt.done ? "" : receipt.id
                runURL = URL(string:receipt.runUrl)
                let version = receipt.sha.map { " · " + String($0.prefix(7)) } ?? ""
                result = [receipt.target.capitalized + (receipt.dry ? " dry run" : "") + version,
                          receipt.stage + " · " + receipt.message, receipt.warning]
                    .compactMap{$0}.joined(separator:"\n")
                if receipt.done { return }
                try await Task.sleep(nanoseconds:3_000_000_000)
                response = try await service.request(endpoint+"?id="+receipt.id)
            }
        } catch is CancellationError {
            return
        } catch {
            if error is Failure { pending = "" }
            result = error.localizedDescription + " Check GitHub Actions before retrying."
            if runURL == nil { runURL = URL(string:"https://github.com/OliTokiP/OliToki/actions") }
        }
    }
    var body:some View {
        VStack(alignment:.leading,spacing:20) {
            Group {
                Picker("Destination",selection:$target) {
                    Text("Testing").tag("testing")
                    Text("Restaurant").tag("restaurant")
                }.pickerStyle(.segmented).onChange(of:target){_,_ in confirm = false; dry = true}
                Picker("Ship",selection:$ship) {
                    Text("Website and API").tag("both")
                    Text("Website").tag("website")
                    Text("API").tag("api")
                }
                TextField("Source branch or commit",text:$source).textFieldStyle(.roundedBorder)
                if target == "restaurant" { Button("Promote testing"){source = "testing"} }
                Picker("Workbook",selection:$pin) {
                    ForEach(["auto","alpha","restaurant"],id:\.self){Text($0.capitalized).tag($0)}
                }
                TextField("Notes",text:$notes).textFieldStyle(.roundedBorder)
                Toggle("Dry run",isOn:$dry)
                if target == "restaurant" {Toggle("I am shipping to the dining room",isOn:$confirm)}
            }.disabled(busy || !pending.isEmpty)
            Text(result).textSelection(.enabled)
            if let runURL { Link("View GitHub Actions",destination:runURL) }
            Spacer()
            Button(busy ? "Tracking…" : (pending.isEmpty ? "Review Request" : "Check status")){
                if pending.isEmpty { asking = true } else { Task { await submit(resume:true) } }
            }.buttonStyle(Primary())
                .disabled(busy || (pending.isEmpty && (source.isEmpty || (target=="restaurant" && !confirm))))
        }.padding(24)
        .task { if !pending.isEmpty { await submit(resume:true) } }
        .alert("File GitHub deployment request?",isPresented:$asking) {
            Button("Cancel",role:.cancel){}
            Button("File request"){Task{await submit()}}
        } message:{Text("\(dry ? "Dry run" : "Deploy") · \(source) → \(target) · \(ship) · workbook \(pin)")}
    }
}

private struct ToastMenu: Decodable {
    let name, guid:String
}
private struct ToastResult: Decodable {
    var clientId, restaurantGuid:String?
    var saved:Bool?
    var selected:[String]?
    var menus:[ToastMenu]?
}

private struct ToastSetup:View {
    @Environment(\.dismiss) var dismiss
    var onSave:()->Void
    @State private var client = ""
    @State private var secret = ""
    @State private var restaurant = ""
    @State private var saved = false
    @State private var menus:[ToastMenu] = []
    @State private var selected:Set<String> = []
    @State private var busy = false
    @State private var error = ""

    func run(_ action:String) async {
        busy = true
        error = ""
        defer { busy = false }
        do {
            let input = try JSONSerialization.data(withJSONObject:[
                "action":action,"clientId":client,"clientSecret":secret,
                "restaurantGuid":restaurant,"selected":Array(selected).sorted()
            ] as [String:Any])
            let result = try await Task.detached {
                let proc = Process(), stdin = Pipe(), stdout = Pipe()
                proc.executableURL = URL(fileURLWithPath:"/usr/bin/env")
                proc.arguments = ["python3",project.appendingPathComponent("scripts/dash_setup.py").path]
                proc.environment = pythonEnvironment()
                proc.standardInput = stdin
                proc.standardOutput = stdout
                try proc.run()
                try stdin.fileHandleForWriting.write(contentsOf:input)
                try stdin.fileHandleForWriting.close()
                let data = stdout.fileHandleForReading.readDataToEndOfFile()
                proc.waitUntilExit()
                return try JSONDecoder().decode(ToastResult.self,from:data)
            }.value
            if action == "read" {
                client = result.clientId ?? ""
                restaurant = result.restaurantGuid ?? ""
                saved = result.saved == true
                selected = Set(result.selected ?? [])
            } else if action == "test" {
                menus = result.menus ?? []
                selected.formIntersection(menus.map(\.guid))
                if menus.isEmpty { error = "Toast returned no menus for this restaurant." }
            } else {
                onSave()
                dismiss()
            }
        } catch {
            self.error = action == "test" ? "Couldn’t load menus. Check your connection, credentials and Toast Menus access." : "Couldn’t access ~/.toki-dash/config.json. Check file permissions and JSON."
        }
    }

    var body:some View {
        VStack(alignment:.leading,spacing:14) {
            Text("Connect Toast").font(pop(21,"Bold"))
            Text("Ask your administrator for read-only Toast Menus API access and these three values.").fixedSize(horizontal:false,vertical:true)
            Grid(alignment:.leading,verticalSpacing:12) {
                GridRow { Text("Client ID"); TextField("Client ID",text:$client) }
                GridRow { Text("Client secret"); SecureField(saved ? "Leave blank to keep saved secret" : "Client secret",text:$secret) }
                GridRow { Text("Restaurant GUID"); TextField("Restaurant GUID",text:$restaurant) }
            }.textFieldStyle(.roundedBorder)
            .onChange(of:[client,secret,restaurant]) { menus = [] }
            HStack {
                Button("Test connection & load menus"){ Task { await run("test") } }
                    .disabled(client.isEmpty || restaurant.isEmpty || (!saved && secret.isEmpty))
                if busy { ProgressView().controlSize(.small) }
            }
            if !menus.isEmpty {
                Text("Choose online menus to compare with the boards").bold()
                ScrollView {
                    VStack(alignment:.leading) {
                        ForEach(menus,id:\.guid) { menu in
                            Toggle(menu.name,isOn:Binding(get:{selected.contains(menu.guid)},set:{ enabled in
                                if enabled { selected.insert(menu.guid) } else { selected.remove(menu.guid) }
                            })).toggleStyle(.checkbox)
                        }
                    }.frame(maxWidth:.infinity,alignment:.leading)
                }.frame(height:130)
            }
            if !error.isEmpty { Text(error).foregroundStyle(.red).fixedSize(horizontal:false,vertical:true) }
            Text("Credentials are saved in a private, unencrypted file on this Mac at ~/.toki-dash/config.json.").font(.callout).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
            HStack {
                Spacer()
                Button("Cancel"){dismiss()}.keyboardShortcut(.cancelAction)
                Button("Save connection"){ Task { await run("save") } }
                    .disabled(menus.isEmpty || selected.isEmpty).buttonStyle(.borderedProminent)
            }
        }.padding(24).frame(width:510).disabled(busy).interactiveDismissDisabled(busy)
        .task { await run("read") }
    }
}
