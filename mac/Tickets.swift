import SwiftUI
import QuickLook
import UserNotifications

struct Card: Decodable, Identifiable {
    let id, stem, title, stage, surface, kind, opened, version:String
    let included, paused:Bool
    let scope:[String]
    var closed:Bool {stage == "Closed"}
    var date:String {opened.isEmpty ? String(stem.prefix(10)) : opened}
    var type:String {kind == "feature" ? "Feature" : "Bug"}
    var color:Color {
        switch stage {
        case "Ready for review":return .green
        case "In progress":return .orange
        case "In queue":return turquoise
        default:return .gray
        }
    }
}
struct Pass:Decodable,Identifiable {
    let number:Int
    let body,feedback,display:String
    var id:Int {number}
}
struct Attachment:Decodable,Identifiable {
    let name,path:String
    var id:String {path}
}
struct Record:Decodable {
    let ticket:Card
    let choices:[String:String]
    let report,why,reminder,model,revision:String
    let locked:Bool
    let slot:Int
    let history:[Pass]
    let attachments:[Attachment]
    var draft:Bool { ticket.stage == "Draft" }
    var editable:Bool { !locked && !ticket.closed && (draft || slot > 0) }
    var original:String { draft ? report : history.first?.feedback ?? "" }
}
struct Catalog:Decodable { let rows:[Card]; let surfaces:[String]; var disabled:[String:String] = [:]; var models:[String] = []; var choices:[String:String] = [:]; var retryAt:Double? = nil }
struct BridgeError:Decodable { let error:String }
struct Done:Decodable { let done:Bool }

// Run off the main thread. Both the input and output may include long pass histories.
func vaultCall<T:Decodable>(_ fields:[String:Any],as type:T.Type) async throws -> T {
    let input = try JSONSerialization.data(withJSONObject:fields)
    return try await Task.detached(priority:.userInitiated) {
        let job = Process(), send = Pipe(), receive = Pipe()
        job.currentDirectoryURL = project
        job.executableURL = URL(fileURLWithPath:"/usr/bin/env")
        job.environment = pythonEnvironment()
        job.arguments = ["python3","-B","scripts/dash_tickets.py"]
        job.standardInput = send
        job.standardOutput = receive
        try job.run()
        try send.fileHandleForWriting.write(contentsOf:input)
        try send.fileHandleForWriting.close()
        let data = receive.fileHandleForReading.readDataToEndOfFile()
        job.waitUntilExit()
        if let problem = try? JSONDecoder().decode(BridgeError.self,from:data) {
            throw Failure(problem:problem.error)
        }
        guard job.terminationStatus == 0 else { throw Failure(problem:"Could not read the OliToki vault. Check iCloud and Mac file access.") }
        return try JSONDecoder().decode(type,from:data)
    }.value
}

struct TicketBadge:View {
    let card:Card
    var body:some View {
        HStack(spacing:6) {
            Circle().fill(card.color).frame(width:9,height:9)
            Text(card.paused ? "Paused · ChatGPT limit" : card.stage).font(pop(12,"SemiBold"))
            if card.included && !card.closed {Image(systemName:"ear").help("Included in Listener")}
        }
    }
}

struct Tickets:View {
    @EnvironmentObject var manager:ManagerStore
    @EnvironmentObject var service:Service
    @EnvironmentObject var alerts:TicketAlerts
    @State var catalog = Catalog(rows:[],surfaces:[])
    @State var query = ""
    @State var stage = "All"
    @State var error = ""
    @State var selected:Card?
    @State var creating = false
    @State var loading = true
    var rows:[Card] {
        catalog.rows.filter { t in
            t.closed == (stage == "Closed") && (query.isEmpty || [t.title,t.surface,t.stem,t.type].joined(separator:" ").localizedCaseInsensitiveContains(query))
        }
    }
    func openAlert() async {
        guard let stem = alerts.destination, !creating, selected == nil else {return}
        await reload()
        guard stem == alerts.destination, !creating, selected == nil, !Task.isCancelled else {return}
        alerts.destination = nil
        let matches = catalog.rows.filter{$0.stem == stem}
        if matches.count == 1, let ticket = matches.first {
            stage = ticket.closed ? "Closed":"All"
            query = ""
            selected = ticket
        } else {
            stage = matches.first?.closed == true ? "Closed":"All"
            query = stem
            if matches.isEmpty {error = "This ticket may have moved or been renamed."}
        }
    }
    func reload(kick:Bool = false) async {
        do {
            let result = try await vaultCall(["action":kick ? "kickList":"syncList"],as:Catalog.self)
            if !Task.isCancelled {catalog = result; error = ""}
        } catch {self.error = error.localizedDescription}
        loading = false
    }
    var body:some View {
        VStack(spacing:15) {
            HStack {
                TextField("Search title or surface",text:$query).textFieldStyle(.roundedBorder)
                Button("New Ticket"){creating = true}.buttonStyle(.borderedProminent).disabled(catalog.surfaces.isEmpty)
            }
            if let retry = catalog.retryAt {
                VStack(alignment:.leading,spacing:6) {
                    Label("ChatGPT usage limit reached",systemImage:"pause.circle.fill")
                        .font(pop(15,"Bold")).foregroundStyle(.orange)
                    Text("Codex tickets stay queued. No need to resend.")
                    if retry > Date().timeIntervalSince1970 {
                        HStack {
                            Text("Next retry at \(Date(timeIntervalSince1970:retry),style:.time)")
                            Spacer()
                            Button("Retry now") {
                                Task {
                                    do {
                                        _ = try await vaultCall(["action":"retryCodex"],as:Done.self)
                                        await reload()
                                    } catch { self.error = error.localizedDescription }
                                }
                            }
                        }
                    } else {
                        Text("Waiting for Listener to retry an eligible ticket.")
                    }
                }.font(pop(12)).frame(maxWidth:.infinity,alignment:.leading)
                    .padding(12).background(.orange.opacity(0.12),in:RoundedRectangle(cornerRadius:12))
            }
            if stage != "Closed" {
                HStack(spacing:6) {
                    ForEach(["All","In queue","In progress","Ready for review"],id:\.self) { label in
                        Button {stage = label} label:{
                            VStack(spacing:2) {
                                Text(String(rows.filter{label == "All" || $0.stage == label}.count)).font(pop(20,"Bold"))
                                Text(label).font(pop(11,"SemiBold")).lineLimit(1).minimumScaleFactor(0.75)
                            }.frame(maxWidth:.infinity).padding(.vertical,10)
                            .background(stage == label ? manager.palette.accent : manager.palette.ink.opacity(0.05),in:RoundedRectangle(cornerRadius:14))
                            .foregroundStyle(stage == label ? manager.palette.onAccent : manager.palette.ink)
                        }.buttonStyle(.plain)
                    }
                }
            } else { Text("Closed · \(rows.count)").font(pop(18,"Bold")) }
            if alerts.authorization == .denied {
                Button("Allow ticket alerts in System Settings") {
                    browse("x-apple.systempreferences:com.apple.Notifications-Settings.extension")
                }
            }
            if !error.isEmpty {Text(error).foregroundStyle(.red)}
            if loading {ProgressView()}
            let filtered = rows.filter{stage == "All" || $0.stage == stage}
            ScrollView {
                LazyVStack(alignment:.leading,spacing:14) {
                    if filtered.isEmpty && !loading {Text("No matching tickets")}
                    ForEach(filtered) { ticket in
                        Button {selected = ticket} label:{
                            VStack(alignment:.leading,spacing:6) {
                                Text(ticket.surface+"  /  "+ticket.type+"   ·   "+ticket.date).font(pop(12,"SemiBold")).foregroundStyle(.secondary)
                                Text(ticket.title).font(pop(16,"Bold")).multilineTextAlignment(.leading).fixedSize(horizontal:false,vertical:true)
                                HStack { TicketBadge(card:ticket); Spacer(); Image(systemName:"chevron.right") }
                            }.frame(maxWidth:.infinity,alignment:.leading).contentShape(Rectangle())
                        }.buttonStyle(.plain)
                        Divider()
                    }
                }
            }.id(stage)
            HStack {
                Text(service.queue == nil ? "Listener offline" : service.queue?.running == true ? "Listener running" : "Listener paused").font(pop(12))
                Spacer()
                Button(stage == "Closed" ? "Open tickets" : "Closed"){stage = stage == "Closed" ? "All":"Closed"; query = ""}
                Button {Task{await reload(kick:true)}} label:{Image(systemName:"arrow.clockwise")}.help("Refresh and recover interrupted tickets")
            }
        }.padding(20)
        .task(id:alerts.destination) {await openAlert()}
        .sheet(item:$selected,onDismiss:{Task{await reload();await openAlert()}}) { card in
            TicketEditor(catalog:catalog,card:card,surfaces:catalog.surfaces)
        }
        .sheet(isPresented:$creating,onDismiss:{stage = "All";query = "";Task{await reload();await openAlert()}}) {
            TicketEditor(catalog:catalog,card:nil,surfaces:catalog.surfaces)
        }
        .task {
            while !Task.isCancelled {
                if !creating && selected == nil {await reload()}
                let active = catalog.rows.contains { ["In queue","In progress","Stalled"].contains($0.stage) }
                try? await Task.sleep(for:.seconds(active ? 5 : 30))
            }
        }
    }
}

struct TicketEditor:View {
    @EnvironmentObject var manager:ManagerStore
    let catalog:Catalog
    let card:Card?
    let surfaces:[String]
    @Environment(\.dismiss) var dismiss
    @State var record:Record?
    @State var title = ""
    @State var kind = "ticket"
    @State var surface = "Menu Manager"
    @State var why = ""
    @State var reminder = ""
    @State var model = "Codex"
    @State var scope:Set<String> = []
    @State var text = ""
    @State var error = ""
    @State var notice = ""
    @State var confirm = ""
    @State var files:[URL] = []
    @State var reading = false
    @State var preview:URL?
    @State var busy = false
    var creating:Bool {card == nil && record == nil}
    var dirty:Bool { model != (record?.model ?? "Codex") || text != (record?.original ?? "") || !files.isEmpty || (creating && !(title+why+reminder).isEmpty) }
    @EnvironmentObject var alerts:TicketAlerts
    @State private var syncError = ""

    func display(_ updated:Record) {
        record = updated
        model = updated.model
        text = updated.original
        reading = !updated.draft && !(updated.history.first?.display.isEmpty ?? true)
        files = []
        syncError = ""
    }

    func followListener() async {
        while !Task.isCancelled {
            guard let old = record else {return}
            if alerts.destination == old.ticket.stem { alerts.destination = nil }
            if !busy && confirm.isEmpty && (old.locked || ["In queue","In progress","Stalled"].contains(old.ticket.stage)) {
                do {
                    let next = try await vaultCall(["action":"sync","id":old.ticket.id],as:Record.self)
                    guard !Task.isCancelled else {return}
                    if !busy && confirm.isEmpty && record?.revision == old.revision {
                        syncError = ""
                        if next.revision != old.revision || next.ticket.stage != old.ticket.stage || next.locked != old.locked {
                            if dirty {
                                syncError = "Listener updated this ticket. Copy your edits before reloading."
                            } else {
                                display(next)
                                if next.editable && next.ticket.stage == "Ready for review" {
                                    notice = "Pass \(next.slot) is ready for your feedback."
                                } else {notice = ""}
                            }
                        }
                    }
                } catch {
                    if !Task.isCancelled {syncError = "Couldn’t refresh this ticket. Retrying…"}
                }
            }
            try? await Task.sleep(for:.seconds(4))
        }
    }
    func perform(_ action:String) async {
        guard !busy else {return}
        busy = true; error = ""; notice = ""
        defer {busy = false}
        var req:[String:Any] = ["action":action,"id":record?.ticket.id ?? card?.id ?? "",
            "revision":record?.revision ?? "","files":files.map(\.path)]
        if model != (record?.model ?? "") {req["model"] = model}
        if action == "create" || action == "createQueue" {
            req.merge(["type":kind,"title":title,"surface":surface,"why":why,"report":text,"scope":Array(scope.subtracting([surface])),"reminder":reminder]) {_,v in v}
        } else if record?.draft == true { req["report"] = text }
        else {req["feedback"] = text}
        do {
            if action == "close" || action == "reopen" {
                _ = try await vaultCall(req,as:Done.self)
                dismiss()
            } else {
                let updated = try await vaultCall(req,as:Record.self)
                display(updated)
                if action == "kick" {notice = updated.ticket.stage == "In queue" ? "Queued for Listener" : "Refreshed"}
                else if action != "open" {notice = ["queue","createQueue","includeAndQueue"].contains(action) ? "Queued" : "Saved"}
            }
        } catch {self.error = error.localizedDescription}
    }
    func run(_ action:String) {Task {await perform(action)}}
    func attach() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = true
        if panel.runModal() == .OK {files += panel.urls.filter{!files.contains($0)}}
    }
    func section(_ heading:String,_ content:String) -> some View {
        VStack(alignment:.leading,spacing:6) {
            if !content.isEmpty {
                if !heading.isEmpty { Text(heading).font(pop(13,"Bold")).foregroundStyle(.secondary) }
                TicketMarkup(source:content,attachments:record?.attachments ?? [],preview:$preview)
            }
        }
    }
    var form:some View {
        VStack(alignment:.leading,spacing:14) {
            Picker("Type",selection:$kind){Text("Bug").tag("ticket");Text("Feature").tag("feature")}.pickerStyle(.segmented)
            TextField("Ticket title",text:$title).textFieldStyle(.roundedBorder)
            Picker("Surface",selection:$surface){ForEach(surfaces,id:\.self){Text($0)}}
            DisclosureGroup("Extra scope") {
                ForEach(surfaces.filter{$0 != surface},id:\.self) { name in
                    Toggle(name,isOn:Binding(get:{scope.contains(name)},set:{on in
                        if on {scope.insert(name)} else {scope.remove(name)}
                    }))
                }
            }
            TextField("Why (optional)",text:$why,axis:.vertical)
            TextField("Reminder (optional)",text:$reminder,axis:.vertical)
            Text("Saved as a draft with Listener off.").font(pop(12))
        }
    }
    @ViewBuilder func detail(_ d:Record) -> some View {
        HStack {
            TicketBadge(card:d.ticket)
            Spacer()
            Text(d.ticket.version+" · "+(d.choices[d.model] ?? d.model)).font(pop(12))
        }
        Text(d.ticket.title).font(pop(22,"Bold")).fixedSize(horizontal:false,vertical:true).textSelection(.enabled)
        Text(([d.ticket.surface]+d.ticket.scope).joined(separator:" · ")+"  /  "+d.ticket.date).font(pop(12,"SemiBold"))
        if !d.ticket.closed {
            Button(d.ticket.included ? "Remove from Listener" : "Include in Listener"){confirm = "include"}
                .disabled(d.locked || dirty)
        }
        if !d.ticket.closed { ListenerChat(ticket:d.ticket).id(d.ticket.id) }
        if !d.draft || !d.editable {section(d.ticket.type == "Bug" ? "Report":"Request",d.report)}
        section("Why",d.why)
        if !d.reminder.isEmpty {DisclosureGroup("Reminder"){section("",d.reminder)}}
        if !d.attachments.isEmpty {
            DisclosureGroup("All attachments (\(d.attachments.count))") {
                ForEach(d.attachments) { item in
                    Button {preview = URL(fileURLWithPath:item.path)} label:{Label(item.name,systemImage:"paperclip")}.buttonStyle(.link)
                }
            }
        }
        ForEach(d.history) { pass in
            Divider()
            if pass.id == d.history.first?.id {
                section("Pass \(pass.number)",pass.body).id("latest")
                if !d.editable {section("Feedback \(pass.number)",pass.display)}
            } else {
                DisclosureGroup("Pass \(pass.number)") {
                    VStack(alignment:.leading,spacing:12) {
                        section("Agent",pass.body)
                        section("Feedback \(pass.number)",pass.display)
                    }.frame(maxWidth:.infinity,alignment:.leading)
                }
            }
        }
        if d.locked {Label("Read only while Listener is working",systemImage:"lock.fill")}
    }
    var editor:some View {
        VStack(alignment:.leading,spacing:8) {
            Text(creating || record?.draft == true ? "Report or request" : "Feedback \(record?.slot ?? 0)").font(pop(15,"Bold"))
            Picker("Formatting",selection:$reading) {
                Text("Write").tag(false)
                Text("Preview").tag(true)
            }.pickerStyle(.segmented).labelsHidden()
            if reading {
                let saved = record?.history.first
                let original = record?.draft == false ? saved?.display : nil
                let embeds = original?.components(separatedBy:"\n").filter {
                    let line = $0.trimmingCharacters(in:.whitespaces)
                    return line.hasPrefix("![[") || line.hasPrefix("[[")
                }.joined(separator:"\n") ?? ""
                let rendered = text == saved?.feedback ? original ?? text : text + "\n" + embeds
                TicketMarkup(source:rendered,attachments:record?.attachments ?? [],preview:$preview)
                if text.isEmpty && files.isEmpty && original?.isEmpty != false {Text("Nothing to preview yet.").foregroundStyle(.secondary)}
            } else if #available(macOS 15.0, *) {
                MarkupEditor(text:$text)
            } else {
                TextEditor(text:$text).font(pop(14)).frame(minHeight:135).padding(8)
                    .overlay(RoundedRectangle(cornerRadius:12).stroke(turquoise,lineWidth:2))
            }
            ForEach(files,id:\.self){file in
                Button {preview = file} label:{TicketThumbnail(url:file,name:file.lastPathComponent)}.buttonStyle(.plain)
                Button("Remove "+file.lastPathComponent){files.removeAll{$0 == file}}
            }
            Button("Attach files…",action:attach)
        }
    }
    var modelPicker:some View {
        let options = record?.choices ?? catalog.choices
        return Picker("Model & effort",selection:$model) {
            ForEach(catalog.models,id:\.self) { key in
                let reason = catalog.disabled[key]
                Text((options[key] ?? key) + (reason.map { " · " + $0 } ?? ""))
                    .tag(key).disabled(reason != nil)
            }
        }.disabled(busy)
    }
    var controls:some View {
        HStack {
            if creating {
                Button("Create Draft"){run("create")}.disabled(title.isEmpty || text.isEmpty)
                Spacer()
                Button("Save & Queue"){confirm = "createQueue"}.buttonStyle(.borderedProminent).disabled(title.isEmpty || text.isEmpty)
            } else if let d = record {
                if d.ticket.closed { Button("Reopen"){confirm = "reopen"} }
                else if !d.locked {
                    Button("Close Ticket"){confirm = "close"}.disabled(dirty)
                    Spacer()
                    if d.editable {
                        Button("Save"){run("save")}.keyboardShortcut("s",modifiers:.command)
                        Button("Save & Queue"){confirm = d.ticket.included ? "queue" : "includeAndQueue"}.buttonStyle(.borderedProminent)
                    }
                }
            }
        }
    }
    var body:some View {
        VStack(spacing:0) {
            HStack {
                Button("Back"){if dirty {confirm = "discard"} else {dismiss()}}
                Spacer()
                Text(creating ? "New Ticket":"Ticket").font(pop(16,"Bold"))
                Spacer()
                if !creating {Button {if dirty {confirm = "reload"} else {run("kick")}} label:{Image(systemName:"arrow.clockwise")}.help("Refresh and recover this ticket")}
            }.buttonStyle(.plain).padding(18).background(manager.palette.ink).foregroundStyle(manager.palette.paper)
            ScrollViewReader { reader in
                if let d = record, d.editable && !d.draft {
                    HStack {
                        Button("Latest pass"){withAnimation{reader.scrollTo("latest",anchor:.top)}}
                        Spacer()
                        Button("Feedback \(d.slot) ↓"){withAnimation{reader.scrollTo("editor",anchor:.bottom)}}
                    }.font(pop(13,"SemiBold")).buttonStyle(.plain).padding(.horizontal,20)
                    .frame(height:40).background(manager.palette.accent.opacity(0.14))
                }
                ScrollView {
                    VStack(alignment:.leading,spacing:14) {
                    if creating {form}
                    if let d = record {detail(d)}
                    if creating || record?.editable == true {modelPicker; editor.id("editor")}
                    }.frame(maxWidth:.infinity,alignment:.leading).padding(20)
                }
            }
            Divider()
            if busy {ProgressView().controlSize(.small)}
            if !error.isEmpty {Text(error).foregroundStyle(.red).padding(8)}
            if !syncError.isEmpty {Text(syncError).font(pop(12)).padding(6)}
            if !notice.isEmpty && !dirty {Text(notice).foregroundStyle(.secondary)}
            controls.padding(16)
        }.frame(width:440,height:640).font(pop(14)).background(manager.palette.paper).foregroundStyle(manager.palette.ink).tint(manager.palette.accent).preferredColorScheme(.light)
        .disabled(busy).interactiveDismissDisabled(dirty || busy).quickLookPreview($preview)
        .task(id:record?.ticket.id) {await followListener()}
        .onChange(of:alerts.destination) { _,stem in
            if let stem, stem == record?.ticket.stem {alerts.destination = nil}
        }
        .task {if card != nil && record == nil {await perform("open")}}
        .alert(prompt,isPresented:Binding(get:{!confirm.isEmpty},set:{_ in })) {
            Button("Cancel",role:.cancel){confirm = ""}
            Button("Continue"){
                let action = confirm
                confirm = ""
                if action == "discard" {dismiss()}
                else {run(action == "reload" ? "kick":action)}
            }
        }
    }
    var prompt:String {
        switch confirm {
        case "discard","reload":return "Discard unsaved edits?"
        case "createQueue","includeAndQueue":return "Save this ticket, include it in Listener and queue it for work?"
        case "queue":return "Save and queue this ticket for Listener?"
        case "close":return "Close this ticket and end its Listener session?"
        case "reopen":return "Reopen this ticket?"
        default:return record?.ticket.included == true ? "Remove this ticket from Listener?" : "Include this ticket in Listener?"
        }
    }
}

private struct ListenerChat:View {
    struct Readout:Decodable {
        let live:Bool
        let output:String
        let revision, need:String?
    }
    @EnvironmentObject var manager:ManagerStore
    let ticket:Card
    @State private var expanded:Bool
    @State private var feed:Readout?
    @State private var message = ""
    @State private var problem = ""
    @State private var sending = false

    init(ticket:Card) {
        self.ticket = ticket
        _expanded = State(initialValue:ticket.stage == "In progress")
    }

    private var status:String {
        guard let feed else {return "Connecting…"}
        if !feed.live {return "Offline"}
        if feed.need == "Permission needed" {return "Approve in Terminal"}
        return feed.revision == nil ? "Read only" : "Live"
    }

    private func send() {
        guard status == "Live", let revision = feed?.revision, !sending,
              !message.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {return}
        sending = true
        problem = ""
        Task {
            defer {sending = false}
            do {
                _ = try await vaultCall(["action":"reply","id":ticket.id,"terminalRevision":revision,"message":message],as:Done.self)
                message = ""
            } catch {problem = error.localizedDescription}
        }
    }

    var body:some View {
        let palette = manager.palette
        DisclosureGroup(isExpanded:$expanded) {
            VStack(spacing:9) {
                ScrollViewReader { proxy in
                    ScrollView {
                        Text(feed?.output ?? "Waiting for Listener…")
                            .font(.system(size:12,design:.monospaced)).textSelection(.enabled)
                            .frame(maxWidth:.infinity,alignment:.leading).padding(10)
                        Color.clear.frame(height:1).id("tail")
                    }.frame(height:160).background(palette.paper.opacity(0.09),in:RoundedRectangle(cornerRadius:12))
                    .onChange(of:feed?.output,initial:true) {proxy.scrollTo("tail",anchor:.bottom)}
                }
                if !problem.isEmpty {Text(problem).font(pop(12))}
                HStack {
                    TextField("Message Listener…",text:$message).textFieldStyle(.plain)
                        .onSubmit {send()}.disabled(sending || status != "Live")
                    Button("Send",action:send).buttonStyle(.plain).font(pop(12,"Bold"))
                        .padding(.horizontal,14).padding(.vertical,6)
                        .foregroundStyle(palette.onAccent).background(palette.accent,in:Capsule())
                        .disabled(sending || status != "Live" || message.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                }.padding(6).padding(.leading,8).foregroundStyle(palette.ink).background(palette.paper,in:Capsule())
            }.padding(.top,6)
        } label:{
            HStack {
                Label("Listener chat",systemImage:"bubble.left.and.text.bubble.right.fill").font(pop(14,"Bold"))
                Spacer()
                if expanded {
                    Circle().fill(feed?.live == true ? palette.accent : palette.paper.opacity(0.4)).frame(width:7,height:7)
                    Text(status).font(pop(11,"SemiBold"))
                }
            }
        }.padding(12).foregroundStyle(palette.paper).tint(palette.paper)
        .background(palette.ink,in:RoundedRectangle(cornerRadius:18))
        .task(id:expanded) {
            guard expanded else {feed = nil; return}
            while !Task.isCancelled {
                do {
                    let next = try await vaultCall(["action":"readout","id":ticket.id],as:Readout.self)
                    guard !Task.isCancelled else {return}
                    feed = next
                } catch {
                    guard !Task.isCancelled else {return}
                    feed = Readout(live:false,output:error.localizedDescription,revision:nil,need:nil)
                }
                try? await Task.sleep(for:.seconds(2))
            }
        }
    }
}
