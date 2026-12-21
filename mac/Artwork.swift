import AppKit

let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let dest = URL(fileURLWithPath: CommandLine.arguments[1])
func asset(_ name: String) -> NSImage {
    let text = try! String(contentsOf: root.appendingPathComponent("assets/\(name).svg"), encoding:.utf8)
        .replacingOccurrences(of:"var(--secondary,#fff)",with:"#fff")
        .replacingOccurrences(of:"var(--highlight,#26bbcb)",with:"#26bbcb")
    return NSImage(data:Data(text.utf8))!
}
func render(_ file:String, _ w:Int, _ h:Int, _ draw:()->Void) {
    let rep = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:w,pixelsHigh:h,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:rep)
    draw()
    NSGraphicsContext.restoreGraphicsState()
    try! rep.representation(using:.png,properties:[:])!.write(to:dest.appendingPathComponent(file))
}
render("Peak.png",1008,1403) {
    asset("TokiPeak").draw(in:NSMakeRect(0,0,1008,1403))
}
let mark = asset("TokiLogoFix")
for size in [16,32,128,256,512] {
    for scale in [1,2] {
        let n = size*scale
        let file = "Dash.iconset/icon_\(size)x\(size)" + (scale==2 ? "@2x" : "") + ".png"
        render(file,n,n) {
            let ctx = NSGraphicsContext.current!.cgContext
            ctx.scaleBy(x:CGFloat(n)/1024,y:CGFloat(n)/1024)
            let shape = NSBezierPath(roundedRect:NSMakeRect(100,100,824,824),xRadius:185,yRadius:185)
            NSColor(calibratedRed:38/255,green:187/255,blue:203/255,alpha:1).setFill()
            shape.fill()
            shape.addClip()
            NSColor.white.setFill()
            NSBezierPath(ovalIn:NSMakeRect(197,197,630,630)).fill()
            mark.draw(in:NSMakeRect(326,269,372,492))
            NSColor.black.setFill()
            NSBezierPath(roundedRect:NSMakeRect(625,176,230,100),xRadius:50,yRadius:50).fill()
            NSColor.yellow.setFill()
            NSBezierPath(roundedRect:NSMakeRect(662,209,156,34),xRadius:17,yRadius:17).fill()
        }
    }
}
// ICNS chunks contain the original PNG at each point size and scale.
func chunk(_ name:String,_ data:Data) -> Data {
    var length = UInt32(data.count+8).bigEndian
    return Data(name.utf8) + Data(bytes:&length,count:4) + data
}
var icons = Data()
for (kind,file) in [("icp4","16x16"),("ic11","16x16@2x"),("icp5","32x32"),("ic12","32x32@2x"),("ic07","128x128"),("ic13","128x128@2x"),("ic08","256x256"),("ic14","256x256@2x"),("ic09","512x512"),("ic10","512x512@2x")] {
    icons.append(chunk(kind,try! Data(contentsOf:dest.appendingPathComponent("Dash.iconset/icon_\(file).png"))))
}
try! chunk("icns",icons).write(to:dest.appendingPathComponent("Dash.icns"))
