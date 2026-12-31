"""Forward the existing Dash website to one phone on Tailscale."""
import ipaddress
import sys
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Phone(BaseHTTPRequestHandler):
    def forward(self):
        host = "%s:%d" % self.server.server_address
        origin = "http://" + host
        if (self.client_address[0] not in self.server.allowed
                or self.headers.get("Host") != host
                or self.headers.get("Origin", origin) != origin
                or self.headers.get("Sec-Fetch-Site", "none") not in ("same-origin", "none")
                or (self.command == "POST" and self.headers.get("Origin") != origin)):
            return self.send_error(403)
        length = self.headers.get("Content-Length", "0")
        if not length.isdecimal() or len(length) > 9 or self.headers.get("Transfer-Encoding"):
            return self.send_error(400)
        if int(length) > 32 * 1024 * 1024:
            return self.send_error(413)
        path = self.path
        if path.partition("?")[0] == "/":
            path = "/suite.html" + path[1:]
        headers = {k: v for k, v in self.headers.items() if k.lower() in {
            "host", "origin", "content-type", "x-toki-dash", "sec-fetch-site",
            "accept", "range", "if-modified-since", "if-none-match", "cookie"}}
        upstream = HTTPConnection("127.0.0.1", 8794, timeout=120)
        try:
            upstream.request(self.command, path, self.rfile.read(int(length)), headers)
            response = upstream.getresponse()
        except (HTTPException, OSError):
            upstream.close()
            return self.send_error(502, "Open Toki-Dash on the Mac")
        try:
            self.send_response(response.status)
            for key, value in response.getheaders():
                if key.lower() not in {"connection", "transfer-encoding", "server", "date"}:
                    self.send_header(key, value)
            self.send_header("X-Frame-Options", "SAMEORIGIN")
            self.send_header("Referrer-Policy", "same-origin")
            self.end_headers()
            while chunk := response.read(65536):
                self.wfile.write(chunk)
        finally:
            upstream.close()

    do_GET = do_HEAD = do_POST = forward


if __name__ == "__main__":
    mac, phone = sys.argv[1:]
    for addr in (mac, phone):
        if ipaddress.ip_address(addr) not in ipaddress.ip_network("100.64.0.0/10"):
            sys.exit("Expected Tailscale addresses")
    with ThreadingHTTPServer((mac, 8795), Phone) as server:
        server.allowed = {mac, phone}
        server.serve_forever()
