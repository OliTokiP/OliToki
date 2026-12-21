import SwiftUI
import WebKit

struct Palette:Codable,Identifiable,Equatable {
    let name,main,secondary,highlight,special:String
    var id:String {name}
    static let base = Palette(name:"Toki Default",main:"#000000",secondary:"#FFFFFF",highlight:"#26BBCB",special:"#FFF900")
    func rgb(_ color:String) -> [Double] {
        let n = Int(color.trimmingCharacters(in:CharacterSet(charactersIn:"#")),radix:16) ?? 0
        return [16,8,0].map {Double((n >> $0) & 255)/255}
    }
    func color(_ hex:String) -> Color {
        let c = rgb(hex)
        return Color(red:c[0],green:c[1],blue:c[2])
    }
    func light(_ hex:String) -> Double {
        let c = rgb(hex)
        return c[0]*0.2126+c[1]*0.7152+c[2]*0.0722
    }
    var ink:Color {color(main)}
    var paper:Color {color(secondary)}
    var accent:Color {color(highlight)}
    var onAccent:Color {light(highlight)>0.72 ? ink:paper}
    var peak:NSImage {
        guard let url = Bundle.main.url(forResource:"TokiPeak",withExtension:"svg"),
              let art = try? String(contentsOf:url,encoding:.utf8) else {return Home.art}
        let svg = art.replacingOccurrences(of:"var(--secondary,#fff)",with:secondary)
            .replacingOccurrences(of:"var(--highlight,#26bbcb)",with:highlight)
        return NSImage(data:Data(svg.utf8)) ?? Home.art
    }
}
struct MenuBoard:Decodable,Identifiable {
    let id,gid,menuTitle:String
    let items:[[String:String]]
    let settings:[String:String]
}
struct ManagerData:Decodable {
    let sheetId:String
    let themes:[Palette]
    let draft:[String:String]
    let boards:[MenuBoard]
}
@MainActor final class ManagerStore:NSObject,ObservableObject,WKNavigationDelegate {
    @Published var data:ManagerData?
    @Published var palette = Palette.base
    @Published var peak = Home.art
    @Published var problem = ""
    @Published var busy = false
    private let loader = WKWebView()
    private var loaded = false
    override init() {
        super.init()
        loader.navigationDelegate = self
        if let cache = UserDefaults.standard.data(forKey:"lastLiveTheme"),
           let saved = try? JSONDecoder().decode(Palette.self,from:cache) {
            palette = saved; peak = saved.peak
        }
    }
    func reload(force:Bool = false) {
        guard !busy else {return}
        busy = true
        if !loaded {
            loader.load(URLRequest(url:URL(string:local+"/manager-model.html")!,cachePolicy:.reloadIgnoringLocalCacheData))
        } else {fetch(force)}
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {loaded = true; fetch(false)}
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error) {busy=false;problem=error.localizedDescription}
    func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error) {busy=false;problem=error.localizedDescription}
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView) {loaded=false;busy=false;problem="Reload Manager"}
    private func fetch(_ force:Bool) {
        Task {
            defer {busy=false}
            do {
                let raw = try await loader.callAsyncJavaScript("""
                const p = await TOKI_MANAGER_SHEET.load({force:refresh});
                const strings = obj => Object.fromEntries(Object.entries(obj).filter(([k,v]) => v!=null && typeof v!=='object').map(([k,v])=>[k,String(v)]));
                return JSON.stringify({sheetId:p.sheetId,themes:p.themes,draft:strings(p.draft),
                  boards:p.boards.map(b=>({id:String(b.id),gid:String(b.gid||''),menuTitle:b.menuTitle||b.title,settings:strings(b),items:(b.items||[]).map(strings)}))});
                """,arguments:["refresh":force],in:nil,contentWorld:.page)
                let model = try JSONDecoder().decode(ManagerData.self,from:Data((raw as? String ?? "").utf8))
                guard let live = model.themes.first(where:{$0.name == model.draft["themeName"]}) else {throw Failure(problem:"Live theme missing from Themes Database")}
                data=model; problem=""
                if palette != live {
                    palette=live;peak=live.peak
                    UserDefaults.standard.set(try JSONEncoder().encode(live),forKey:"lastLiveTheme")
                }
            } catch {problem=error.localizedDescription;loaded=false}
        }
    }
}

struct SharedEditor:NSViewRepresentable {
    let route:String
    func makeNSView(context:Context) -> WKWebView {
        let options = WKWebViewConfiguration()
        if route.contains("sandbox=1") {options.websiteDataStore = .nonPersistent()}
        let view = WKWebView(frame:.zero,configuration:options)
        view.load(URLRequest(url:URL(string:local+"/manager.html"+route)!))
        return view
    }
    func updateNSView(_ view:WKWebView,context:Context) {}
}

struct ManagerScreen:View {
    @EnvironmentObject var manager:ManagerStore
    @State var destination:String?
    @State var preview = ""
    var body:some View {
        VStack(spacing:12) {
            if let destination {
                HStack {
                    Button("‹ Manager"){self.destination=nil}
                    Spacer()
                    Text(destination=="sandbox" ? "Sandbox · Read only":"Live editor").font(pop(13,"SemiBold"))
                }.padding(.horizontal)
                if destination=="sandbox" {
                    Picker("Preview",selection:$preview) {
                        ForEach(manager.data?.themes ?? []) {Text($0.name).tag($0.name)}
                    }.padding(.horizontal)
                    let name = preview.addingPercentEncoding(withAllowedCharacters:.alphanumerics) ?? ""
                    SharedEditor(route:"?sandbox=1&native=1&theme="+name+"#/menu/style").id(preview)
                } else {
                    SharedEditor(route:"?native=1"+destination).onDisappear{manager.reload(force:true)}
                }
            } else {
                ScrollView {
                    VStack(alignment:.leading,spacing:16) {
                        HStack {
                            Text(manager.palette.name).font(pop(22,"Bold"))
                            Spacer()
                            if manager.busy {ProgressView().controlSize(.small)}
                            Button {manager.reload(force:true)} label:{Image(systemName:"arrow.clockwise")}
                        }
                        HStack(spacing:0) {
                            ForEach([manager.palette.main,manager.palette.secondary,manager.palette.highlight,manager.palette.special].indices,id:\.self) { i in
                                manager.palette.color([manager.palette.main,manager.palette.secondary,manager.palette.highlight,manager.palette.special][i])
                            }
                        }.frame(height:28).clipShape(Capsule()).overlay(Capsule().stroke(.gray.opacity(0.3)))
                        if !manager.problem.isEmpty {Text(manager.problem).font(pop(12))}
                        if let data = manager.data {
                            Button("Theme Sandbox"){preview=manager.palette.name;destination="sandbox"}.buttonStyle(Primary())
                            Text("Preview other themes without changing the boards.").font(pop(12))
                            ManagerForm(data:data,mode:"settings",label:"System Settings",values:data.draft)
                            ManagerForm(data:data,mode:"style",label:"Live Theme",values:["theme":manager.palette.name])
                            Button("Style, motion & background"){destination="#/menu/style"}
                            Divider()
                            Text("Menu boards").font(pop(19,"Bold"))
                            if data.boards.isEmpty {Text("Could not load board inventory. Refresh to retry.")}
                            ForEach(data.boards) { b in
                                DisclosureGroup(b.menuTitle) {
                                    VStack(alignment:.leading,spacing:10) {
                                        if ["1","2","3"].contains(b.id) {
                                            ManagerForm(data:data,mode:"board",label:"Board Settings",values:b.settings)
                                            ForEach(b.items.indices,id:\.self) { i in
                                                let item = b.items[i]
                                                if item["row"] != nil {
                                                    ManagerForm(data:data,mode:"item",label:item["name"] ?? "Item",values:item,board:b)
                                                }
                                            }
                                        }
                                        Button(b.id == "4" ? "View announcements" : "Full editor & media"){destination="#/menu/board/"+b.id}
                                    }.padding(.vertical,10)
                                }
                                Divider()
                            }
                        }
                    }.padding(22)
                }
            }
        }.padding(.top,10).onAppear{manager.reload()}
    }
}

struct ManagerForm:View {
    let data:ManagerData
    let mode,label:String
    let values:[String:String]
    var board:MenuBoard?
    @EnvironmentObject var manager:ManagerStore
    @EnvironmentObject var service:Service
    @State private var fields:[String:String] = [:]
    @State private var original:[String:String] = [:]
    @State private var source=""
    @State private var showing=false
    @State private var saving=false
    @State private var asking=false
    @State private var error=""
    private func value(_ key:String) -> Binding<String> {
        Binding(get:{fields[key] ?? ""},set:{fields[key]=$0})
    }
    private func toggle(_ key:String,_ label:String) -> some View {
        Toggle(label,isOn:Binding(get:{fields[key]=="yes"},set:{fields[key]=$0 ? "yes":"no"}))
    }
    private func save() async {
        guard original == values, data.sheetId == source, manager.problem.isEmpty else {
            error="The live data changed or is unavailable. Cancel and reload before saving."
            return
        }
        saving=true
        defer {saving=false}
        var payload:[String:Any] = ["sheetId":data.sheetId]
        switch mode {
        case "settings":
            payload = ["sourceId":values["dataSource"] ?? ""]
            for key in ["requireRestart","refreshTimer","systemFont","limitHeavyFilters","confirmSave","debugMode"] where fields[key] != values[key] {payload[key]=fields[key]}
        case "style":payload["theme"]=fields["theme"]
        case "board":
            payload["gid"]=values["gid"]
            for key in ["menuTitle","familyPortrait","presentation","includeDescriptions"] where fields[key] != values[key] {payload[key]=fields[key]}
        case "item":
            guard let board,let row=Int(values["row"] ?? ""),row>0 else {error="Missing inventory row";return}
            payload["row"]=row;payload["menu"]="board"+board.id;payload["gid"]=board.gid
            payload["snapshot"]=original["snapshot"]
            payload["item"]=fields["name"]
            for key in ["price1","price2","price3","subtitle","description","include","isNew"] {payload[key]=fields[key]}
        default:return
        }
        do {
            let raw = try await service.request("/api/manager/"+mode+(mode == "item" ? "/checked" : ""),body:payload)
            let result = try JSONSerialization.jsonObject(with:raw) as? [String:Any]
            guard result?["ok"] as? Bool == true else {throw Failure(problem:"Save failed")}
            showing=false;manager.reload(force:true)
        } catch {self.error=error.localizedDescription}
    }
    @ViewBuilder var controls:some View {
        switch mode {
        case "settings":
            toggle("requireRestart","Require restart to update")
            if fields["requireRestart"]=="no" {
                Picker("Refresh",selection:value("refreshTimer")) {Text("30 seconds").tag("30 seconds");Text("1 minute").tag("1 minute")}
            }
            Picker("System font",selection:value("systemFont")) {Text("Poppins").tag("poppins");Text("Roboto").tag("roboto")}
            toggle("limitHeavyFilters","Limit heavy filters to 30 FPS")
            toggle("confirmSave","Confirm save")
            toggle("debugMode","Debug mode")
        case "style":
            Picker("Live theme",selection:value("theme")) {
                ForEach(data.themes){Text($0.name).tag($0.name)}
            }
        case "board":
            TextField("Menu title",text:value("menuTitle"))
            toggle("familyPortrait","Family portrait")
            toggle("includeDescriptions","Include descriptions")
            Picker("Presentation",selection:value("presentation")) {
                Text("Ken Burns").tag("kenburns");Text("Slideshow").tag("slideshow");Text("Encore").tag("encore")
            }
        default:
            TextField("Item",text:value("name"))
            TextField("Subtitle",text:value("subtitle"))
            TextField("Description",text:value("description"),axis:.vertical)
            ForEach(1...3,id:\.self){i in TextField("Price "+String(i),text:value("price"+String(i)))}
            toggle("include","Include on board")
            toggle("isNew","New")
        }
    }
    var body:some View {
        Button {
            fields=values;original=values;source=data.sheetId;error="";showing=true
        } label:{
            HStack {Text(label);Spacer();Image(systemName:"chevron.right")}.padding(.vertical,6).contentShape(Rectangle())
        }.buttonStyle(.plain).sheet(isPresented:$showing) {
            VStack(alignment:.leading,spacing:18) {
                Text(label).font(pop(22,"Bold"))
                Form{controls}.formStyle(.grouped).frame(height:mode=="style" ? 120:400)
                if !error.isEmpty {Text(error).foregroundStyle(.red)}
                HStack {
                    Button("Cancel"){showing=false}
                    Spacer()
                    Button("Save to live menu"){asking=true}.disabled(fields==values || manager.busy)
                }
            }.padding(22).frame(width:410).disabled(saving).interactiveDismissDisabled(saving)
            .alert("Save changes to the live workbook?",isPresented:$asking) {
                Button("Cancel",role:.cancel){}
                Button("Save"){Task{await save()}}
            }
        }
    }
}
