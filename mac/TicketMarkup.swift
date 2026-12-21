import SwiftUI
import ImageIO

struct TicketMarkup:View {
    let source:String
    let attachments:[Attachment]
    @Binding var preview:URL?
    private static let embeds = try! NSRegularExpression(pattern: #"!?(?:\[\[([^\]\n]+)\]\])|!\[([^\]\n]*)\]\(([^\n)]+)\)"#)
    private static let detector = try? NSDataDetector(types:NSTextCheckingResult.CheckingType.link.rawValue)
    private static let accent = Color(red:0.0,green:0.43,blue:0.48)
    private enum Block {
        case line(String), code(String), media(String,String)
    }
    private var blocks:[Block] {
        var result:[Block] = []
        var code:[String] = []
        var fenced = false
        for raw in source.components(separatedBy:"\n") {
            let line = raw.trimmingCharacters(in:.whitespacesAndNewlines)
            if line.hasPrefix("```") {
                if fenced {result.append(.code(code.joined(separator:"\n"))); code = []}
                fenced.toggle()
                continue
            }
            if fenced {code.append(raw); continue}
            if line.isEmpty { continue }
            let str = line as NSString
            var cursor = 0
            for hit in Self.embeds.matches(in:line,range:NSRange(location:0,length:str.length)) {
                let before = str.substring(with:NSRange(location:cursor,length:hit.range.location-cursor))
                if !before.isEmpty && before != "> " {result.append(.line(before))}
                if hit.range(at:1).location != NSNotFound {
                    let parts = str.substring(with:hit.range(at:1)).components(separatedBy:"|")
                    result.append(.media(parts[0],parts.count > 1 ? parts[1]:""))
                } else {
                    result.append(.media(str.substring(with:hit.range(at:3)),str.substring(with:hit.range(at:2))))
                }
                cursor = NSMaxRange(hit.range)
            }
            if cursor < str.length {result.append(.line(str.substring(from:cursor)))}
        }
        if !code.isEmpty {result.append(.code(code.joined(separator:"\n")))}
        return result
    }
    static func formatted(_ source:String) -> AttributedString {
        var text = (try? AttributedString(markdown:source,options:.init(interpretedSyntax:.inlineOnlyPreservingWhitespace))) ?? AttributedString(source)
        let plain = String(text.characters)
        for match in detector?.matches(in:plain,range:NSRange(plain.startIndex...,in:plain)) ?? [] {
            guard let range = Range(match.range,in:plain), let r = Range(range,in:text),
                  text[r].runs.allSatisfy({$0.link == nil && $0.inlinePresentationIntent?.contains(.code) != true}) else {continue}
            text[r].link = match.url
        }
        for run in Array(text.runs) {
            let r = run.range
            if let link = run.link {
                if ["http","https","mailto"].contains(link.scheme?.lowercased() ?? "") {
                    text[r].foregroundColor = accent
                    text[r].underlineStyle = .single
                } else {text[r].link = nil}
            }
            let style = run.inlinePresentationIntent ?? []
            if style.contains(.code) {
                text[r].font = .system(size:13,design:.monospaced)
                text[r].backgroundColor = Color.black.opacity(0.06)
            } else if style.contains(.emphasized) || style.contains(.stronglyEmphasized) {
                let bold = style.contains(.stronglyEmphasized)
                text[r].font = pop(14,style.contains(.emphasized) ? (bold ? "BoldItalic":"Italic") : "Bold")
            }
        }
        return text
    }
    @ViewBuilder private func line(_ value:String) -> some View {
        let hashes = value.prefix(while:{$0 == "#"}).count
        if hashes > 0 && hashes <= 6 && value.dropFirst(hashes).first == " " {
            Text(Self.formatted(String(value.dropFirst(hashes+1)))).font(pop(hashes == 1 ? 21 : 17,"Bold"))
        } else if value.hasPrefix("> ") {
            Text(Self.formatted(String(value.dropFirst(2)))).padding(.leading,12)
                .overlay(alignment:.leading){Rectangle().fill(turquoise).frame(width:3)}
        } else if ["- ","* ","+ "].contains(String(value.prefix(2))) {
            let check = String(value.dropFirst(2).prefix(4)).lowercased()
            let task = check == "[x] " || check == "[ ] "
            HStack(alignment:.firstTextBaseline,spacing:8) {
                Image(systemName:task ? (check == "[x] " ? "checkmark.square.fill":"square") : "circle.fill")
                    .font(.system(size:task ? 14 : 6)).foregroundStyle(Self.accent)
                Text(Self.formatted(String(value.dropFirst(task ? 6:2))))
            }
        } else if value == "---" {Divider()}
        else {Text(Self.formatted(value))}
    }
    @ViewBuilder private func media(_ ref:String,_ caption:String) -> some View {
        let key = ((ref.removingPercentEncoding ?? ref) as NSString).lastPathComponent
        if let item = attachments.first(where:{($0.path as NSString).lastPathComponent == key}) ?? attachments.first(where:{$0.name == key}) {
            let url = URL(fileURLWithPath:item.path)
            Button {preview = url} label:{
                TicketThumbnail(url:url,name:item.name)
            }.buttonStyle(.plain).help("Quick Look · "+item.name)
        } else if let url = URL(string:ref),url.scheme == "https" || url.scheme == "http" {
            Link(destination:url){Label(caption.isEmpty ? "Open image":caption,systemImage:"photo")}
        } else {
            Label(caption.isEmpty ? key:caption,systemImage:"doc.text").font(pop(13)).foregroundStyle(.secondary)
        }
    }
    var body:some View {
        VStack(alignment:.leading,spacing:10) {
            ForEach(Array(blocks.enumerated()),id:\.offset) { _,block in
                switch block {
                case .line(let value):line(value).textSelection(.enabled).fixedSize(horizontal:false,vertical:true)
                case .code(let value):
                    Text(verbatim:value).font(.system(size:13,design:.monospaced)).textSelection(.enabled)
                        .padding(10).background(.black.opacity(0.05),in:RoundedRectangle(cornerRadius:8))
                case .media(let ref,let caption):media(ref,caption)
                }
            }
        }.font(pop(14)).frame(maxWidth:.infinity,alignment:.leading)
    }
}

struct TicketThumbnail:View {
    let url:URL
    let name:String
    @State private var image:NSImage?
    var body:some View {
        VStack(alignment:.leading,spacing:5) {
            if let image {
                Image(nsImage:image).resizable().scaledToFit()
                    .frame(maxWidth:min(400,320 * image.size.width / max(1,image.size.height)))
                    .clipShape(RoundedRectangle(cornerRadius:10))
            }
            Label(name,systemImage:image == nil ? "paperclip":"arrow.up.left.and.arrow.down.right")
                .font(pop(12,"SemiBold")).foregroundStyle(.secondary).lineLimit(2)
        }.task(id:url) {
            image = nil
            let cg = await Task.detached(priority:.utility) { [url] () -> CGImage? in
                guard let source = CGImageSourceCreateWithURL(url as CFURL,nil) else {return nil}
                return CGImageSourceCreateThumbnailAtIndex(source,0,[
                    kCGImageSourceCreateThumbnailFromImageAlways:true,
                    kCGImageSourceCreateThumbnailWithTransform:true,
                    kCGImageSourceThumbnailMaxPixelSize:960
                ] as CFDictionary)
            }.value
            if let cg, !Task.isCancelled {image = NSImage(cgImage:cg,size:.zero)}
        }
    }
}

@available(macOS 15.0, *)
struct MarkupEditor:View {
    @Binding var text:String
    @State private var selection:TextSelection?
    @FocusState private var focused:Bool
    private func wrap(_ left:String,_ right:String,_ example:String) {
        var range = text.endIndex..<text.endIndex
        if let selection, case .selection(let selected) = selection.indices {range = selected}
        let highlighted = range.isEmpty ? example : String(text[range])
        let prefix = text[..<range.lowerBound] + left
        let tail = text[range.upperBound...]
        text = String(prefix) + highlighted + right + tail
        let start = text.index(text.startIndex,offsetBy:prefix.count)
        selection = TextSelection(range:start..<text.index(start,offsetBy:highlighted.count))
        focused = true
    }
    private func tool(_ icon:String,_ name:String,_ left:String,_ right:String,_ sample:String) -> some View {
        Button {wrap(left,right,sample)} label:{Image(systemName:icon).frame(width:24,height:23)}
            .help(name).accessibilityLabel(name)
    }
    var body:some View {
        VStack(alignment:.leading,spacing:6) {
            HStack(spacing:9) {
                tool("bold","Bold","**","**","bold")
                tool("italic","Italic","*","*","italic")
                tool("strikethrough","Strikethrough","~~","~~","removed")
                tool("chevron.left.forwardslash.chevron.right","Code","`","`","code")
                tool("link","Link","[","](https://)","link title")
                tool("list.bullet","Bullet","- ","","item")
                tool("checklist","Checklist","- [ ] ","","task")
                tool("text.quote","Quote","> ","","quote")
            }.buttonStyle(.plain)
            TextEditor(text:$text,selection:$selection).focused($focused).font(pop(14))
                .frame(height:155).padding(8)
                .overlay(RoundedRectangle(cornerRadius:12).stroke(turquoise,lineWidth:2))
        }
    }
}
