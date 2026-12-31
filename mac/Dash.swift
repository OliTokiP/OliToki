import SwiftUI

enum Page:String,CaseIterable {
    case home = "Toki-Dash", manager = "Menu Manager", tickets = "Tickets", deploy = "Deployer", health = "Health", watch = "Menu Watch", wall = "Board Wall"
}

@main struct TokiDash:App {
    @NSApplicationDelegateAdaptor(TicketAlerts.self) private var alerts
    @StateObject var manager = ManagerStore()
    @StateObject var service = Service()
    @State private var watchRefresh = 0
    @State private var healthRefresh = 0
    @State var page:Page = CommandLine.arguments.contains("--manager") ? .manager : (CommandLine.arguments.contains("--tickets") ? .tickets : .home)
    var body:some Scene {
        Window("Toki-Dash",id:"dash") {
            VStack(spacing:0) {
                if page != .home {
                    HStack {
                        Button { page = .home } label:{ Label("Toki-Dash", systemImage:"chevron.left") }
                            .keyboardShortcut("[",modifiers:.command)
                        Spacer()
                        Button {
                            if page == .health { healthRefresh += 1 }
                            else if page == .watch { watchRefresh += 1 }
                            else { manager.reload(force:true) }
                            Task { await service.refresh() }
                        } label:{Image(systemName:"arrow.clockwise")}
                            .keyboardShortcut("r",modifiers:.command)
                    }.buttonStyle(.plain).font(pop(14,"SemiBold")).padding(20)
                    Text(page.rawValue).font(pop(32,"ExtraBold")).frame(maxWidth:.infinity,alignment:.leading).padding(.horizontal,20).padding(.bottom,16)
                }
                Group {
                    switch page {
                    case .home: Home(page:$page)
                    case .tickets: Tickets()
                    case .health: Health(refresh:healthRefresh)
                    case .deploy: Deployer()
                    case .watch: WatchWorkspace(refresh:watchRefresh)
                    case .manager: ManagerScreen { page = .watch }
                    case .wall: EmptyView()
                    }
                }.frame(maxWidth:.infinity,maxHeight:.infinity).background(manager.palette.paper).foregroundStyle(manager.palette.ink)
            }
            .background(manager.palette.ink).foregroundStyle(manager.palette.paper).font(pop(14)).tint(manager.palette.accent)
            .environmentObject(manager).environmentObject(service).environmentObject(alerts).preferredColorScheme(.light)
            .onChange(of:alerts.destination,initial:true) { _,stem in
                if stem != nil {page = .tickets}
            }
            .frame(minWidth:410,maxWidth:page == .watch ? 1450 : 540,minHeight:735,maxHeight:970)
            .task {
                await service.connect()
                manager.reload()
                while !Task.isCancelled {
                    try? await Task.sleep(for:.seconds(20))
                    if !Task.isCancelled { await service.refresh();manager.reload() }
                }
            }
        }.defaultSize(width:470,height:790).windowResizability(.contentSize).windowStyle(.hiddenTitleBar)
        .commands {
            CommandMenu("OliToki") {
                ForEach(Array(Page.allCases.enumerated()),id:\.offset) { index,item in
                    Button(item.rawValue) { navigate(item,&page) }
                        .keyboardShortcut(KeyEquivalent(Character(String(index))),modifiers:.command)
                }
            }
        }
    }
}
func browse(_ address:String) {
    if let url = URL(string:address) { NSWorkspace.shared.open(url) }
}
func navigate(_ item:Page, _ page:inout Page) {
    switch item {
    case .wall: browse(local+"/preview-all.html")
    default: page = item
    }
}
struct Primary:ButtonStyle {
    @EnvironmentObject var manager:ManagerStore
    func makeBody(configuration:Configuration) -> some View {
        configuration.label.font(pop(16,"Bold")).foregroundStyle(manager.palette.onAccent)
            .frame(maxWidth:.infinity,minHeight:48)
            .background(manager.palette.accent,in:RoundedRectangle(cornerRadius:18))
            .brightness(configuration.isPressed ? -0.1 : 0)
            .contentShape(Rectangle())
    }
}
struct Home:View {
    @Binding var page:Page
    @EnvironmentObject var service:Service
    @State var selection = 0
    static let art = Bundle.main.url(forResource:"Peak",withExtension:"png").flatMap{NSImage(contentsOf:$0)} ?? NSImage()
    @EnvironmentObject var manager:ManagerStore
    let entries:[Page] = [.manager,.tickets,.deploy,.health,.wall]
    var body:some View {
        VStack(spacing:0) {
            GeometryReader { geo in
                ZStack(alignment:.bottomLeading) {
                    manager.palette.ink
                    Image(nsImage:manager.peak).resizable().scaledToFill()
                        .frame(width:geo.size.width,height:geo.size.height,alignment:.bottomLeading).clipped()
                    VStack(alignment:.leading,spacing:1) {
                        Text("OliToki").font(pop(geo.size.width*0.102,"ExtraBold")).tracking(-1.4)
                        Text("TOKI-DASH").tracking(4).font(pop(17,"SemiBold")).padding(.top,-8)
                        Button { page = .watch } label:{
                            let count = service.check.unread ?? 0
                            Label(service.ready ? (count > 0 ? "\(count) new alerts · Menu Watch" : "Menu Watch") : service.issue.isEmpty ? "Connecting…" : service.issue,systemImage:count > 0 ? "bell.badge.fill":"list.bullet.clipboard")
                                .font(pop(14,"SemiBold")).foregroundStyle(manager.palette.color(manager.palette.special)).padding(.vertical,9)
                        }.buttonStyle(.plain)
                    }.foregroundStyle(manager.palette.paper).padding(.leading,geo.size.width*0.22).padding(.bottom,geo.size.width*0.28)
                }
            }
            VStack(spacing:12) {
                ForEach(entries.indices,id:\.self) { i in
                    Button { navigate(entries[i],&page) } label:{
                        Text(entries[i].rawValue).overlay(alignment:.leading) {
                            if selection == i { Image(systemName:"play.fill").font(.caption).offset(x:-26) }
                        }
                    }.buttonStyle(Primary())
                }
            }.padding(.horizontal,42).padding(.vertical,26)
        }.onMoveCommand { direction in
            if direction == .down { selection = (selection+1)%entries.count }
            if direction == .up { selection = (selection+entries.count-1)%entries.count }
        }.background(Button("Select"){navigate(entries[selection],&page)}.keyboardShortcut(.return,modifiers:[]).opacity(0))
    }
}
