import SwiftUI

private struct HealthRow:Decodable {
    let label, value, level, detail:String
}

private struct HealthGroup:Decodable {
    let title:String
    let checked:Double
    let rows:[HealthRow]
}

private struct HealthReport:Decodable {
    let groups:[HealthGroup]
    let refreshing:Bool
}

struct Health:View {
    let refresh:Int
    @EnvironmentObject var service:Service
    @EnvironmentObject var manager:ManagerStore
    @State private var restart = false
    @State private var stats:[String:Any] = [:]
    @State private var report:HealthReport?
    @State private var offline = false
    @State private var reconnect = 0

    private var listener:HealthRow {
        let state = service.queue.map { $0.running ? "Running" : "Paused" } ?? "Unavailable"
        return HealthRow(label:"Listener",value:state,level:service.queue == nil ? "warn" : "info",detail:"")
    }

    private var toast:HealthRow {
        let check = service.check
        if !service.ready {
            return HealthRow(label:"Toast",value:"Unavailable",level:"warn",detail:"Reconnect to Dash.")
        }
        if let message = check.message {
            let failed = message.hasPrefix("Check failed")
            return HealthRow(label:"Toast",value:failed ? "Check failed" : "Waiting",
                             level:failed ? "warn" : "info",detail:message)
        }
        let last = check.checked.map { Date(timeIntervalSince1970:$0).formatted(date:.abbreviated,time:.shortened) }
        let count = check.unread ?? 0
        return HealthRow(label:"Toast",value:count == 0 ? "No unread alerts" : "\(count) unread",
                         level:"ok",detail:last.map { "Checked " + $0 } ?? "")
    }

    private var summary:String {
        if offline { return "Dash server unavailable" }
        guard let report else { return "Checking connections…" }
        let rows = report.groups.flatMap { $0.rows } + [listener,toast]
        let warnings = rows.filter { $0.level == "warn" }.count
        if warnings > 0 { return warnings == 1 ? "1 check needs attention" : "\(warnings) checks need attention" }
        return report.refreshing ? "Checking connections…" : "No connection errors reported"
    }

    private func line(_ item:HealthRow) -> some View {
        HStack(alignment:.top,spacing:10) {
            Image(systemName:item.level == "warn" ? "exclamationmark.triangle.fill" :
                  item.level == "ok" ? "checkmark.circle.fill" : "circle.fill")
                .font(.system(size:item.level == "info" ? 6 : 14))
                .foregroundStyle(item.level == "warn" ? Color.orange :
                                 item.level == "ok" ? Color.green : manager.palette.ink.opacity(0.35))
                .frame(width:16,height:20)
            VStack(alignment:.leading,spacing:3) {
                HStack(alignment:.firstTextBaseline) {
                    Text(item.label).font(pop(13,"SemiBold"))
                    Spacer(minLength:8)
                    Text(item.value).font(pop(13)).multilineTextAlignment(.trailing)
                }
                if !item.detail.isEmpty {
                    Text(item.detail).font(pop(12)).opacity(0.76).fixedSize(horizontal:false,vertical:true)
                }
            }
        }.padding(.vertical,5).textSelection(.enabled)
    }

    private func group(_ title:String, _ rows:[HealthRow], checked:Double? = nil) -> some View {
        VStack(alignment:.leading,spacing:4) {
            HStack {
                Text(title).font(pop(18,"Bold"))
                Spacer()
                if let checked, checked > 0 {
                    Text(Date(timeIntervalSince1970:checked),style:.time).font(pop(11)).opacity(0.7)
                }
            }
            Divider()
            if rows.isEmpty { Text("Checking…").opacity(0.7) }
            ForEach(rows.indices,id:\.self) { i in line(rows[i]) }
        }
        .padding(14)
        .background(manager.palette.ink.opacity(0.055),in:RoundedRectangle(cornerRadius:16))
    }

    private var metrics:[HealthRow] {
        let fields = [("load1","CPU load · 1 min"),("swapUsedPct","Swap used (%)"),
                      ("servers","Menu servers"),("established","Connections"),("closeWait","Close wait")]
        return fields.map { key, label in
            HealthRow(label:label,value:String(describing:stats[key] ?? "—"),level:"info",detail:"")
        }
    }

    private func poll() async {
        var force = refresh > 0 || reconnect > 0
        var nextStats = Date.distantPast
        while !Task.isCancelled {
            do {
                let data = try await service.request("/api/dash/health" + (force ? "?refresh=1" : ""))
                try Task.checkCancellation()
                report = try JSONDecoder().decode(HealthReport.self,from:data)
                offline = false
                force = false
            } catch {
                if Task.isCancelled { return }
                offline = true
                report = nil
            }
            if Date() >= nextStats {
                let data = try? await service.request("/api/sys")
                stats = data.flatMap { try? JSONSerialization.jsonObject(with:$0) as? [String:Any] } ?? [:]
                nextStats = Date().addingTimeInterval(15)
            }
            try? await Task.sleep(for:.seconds(report?.refreshing == true ? 2 : 15))
        }
    }

    var body:some View {
        ScrollView {
            VStack(alignment:.leading,spacing:14) {
                HStack {
                    Text(summary).font(pop(15,"SemiBold"))
                    Spacer()
                    if report?.refreshing == true { ProgressView().controlSize(.small) }
                }
                if offline {
                    Button("Reconnect"){Task { await service.connect(); reconnect += 1 }}
                }
                ForEach(report?.groups ?? [],id:\.title) { section in
                    group(section.title,section.rows,checked:section.checked)
                }
                group("Menu tools",[listener,toast])
                group("This Mac",metrics)
                HStack {
                    Button("Reconnect"){Task { await service.connect(); reconnect += 1 }}
                    Spacer()
                    Button("Restart Dash server"){restart = true}
                        .alert("Restart the local Toki-Dash server?",isPresented:$restart) {
                            Button("Cancel",role:.cancel){}
                            Button("Restart",role:.destructive){
                                Task {
                                    _ = try? await service.request("/api/sys/restart",body:[:])
                                    try? await Task.sleep(for:.seconds(3))
                                    await service.refresh()
                                    reconnect += 1
                                }
                            }
                        } message:{Text("Only the server on port 8794 will restart.")}
                }
            }.padding(.horizontal,20).padding(.vertical,16)
        }.task(id:[refresh,reconnect]) { await poll() }
    }
}
