import Foundation
import WebKit

/// 把 App Bundle 内的 WebAssets 目录映射为自定义 scheme `solar://local/...`
///
/// 为什么不用 file:// ：iOS WKWebView 在 file 协议下对脚本、XHR 与
/// canvas.captureStream 有诸多限制；自定义 scheme 由 App 自己提供响应，
/// 资源全部离线、不发任何网络请求，等价于安卓版内置的本地资源服务。
final class LocalSchemeHandler: NSObject, WKURLSchemeHandler {

    private let mime: [String: String] = [
        "html": "text/html; charset=utf-8",
        "js":   "application/javascript; charset=utf-8",
        "css":  "text/css; charset=utf-8",
        "json": "application/json; charset=utf-8",
        "webmanifest": "application/manifest+json; charset=utf-8",
        "png":  "image/png",
        "jpg":  "image/jpeg",
        "jpeg": "image/jpeg",
        "svg":  "image/svg+xml",
        "webm": "video/webm"
    ]

    private func resourceRoot() -> URL {
        // WebAssets 以 folder reference（蓝色文件夹）形式加入工程，
        // 构建后原样位于 .app 根目录。
        return Bundle.main.resourceURL!.appendingPathComponent("WebAssets", isDirectory: true)
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(SchemeError.badURL)
            return
        }

        var rel = url.path
        while rel.hasPrefix("/") { rel.removeFirst() }
        if rel.isEmpty { rel = "index-full.html" }

        // 阻止路径穿越
        let parts = rel.split(separator: "/").map(String.init)
        if parts.contains("..") || parts.contains(".") {
            urlSchemeTask.didFailWithError(SchemeError.badURL)
            return
        }

        let file = resourceRoot().appendingPathComponent(rel)
        guard FileManager.default.fileExists(atPath: file.path) else {
            urlSchemeTask.didFailWithError(SchemeError.notFound)
            return
        }

        do {
            let data = try Data(contentsOf: file, options: [.mappedIfSafe])
            let ext = file.pathExtension.lowercased()
            let type = mime[ext] ?? "application/octet-stream"
            let headers = [
                "Content-Type": type,
                "Content-Length": String(data.count),
                "Cache-Control": "no-store",
                "Access-Control-Allow-Origin": "*"
            ]
            guard let response = HTTPURLResponse(url: url, statusCode: 200,
                                                 httpVersion: "HTTP/1.1",
                                                 headerFields: headers) else {
                urlSchemeTask.didFailWithError(SchemeError.badURL)
                return
            }
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
        } catch {
            urlSchemeTask.didFailWithError(error)
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // 同步一次性返回，无进行中的任务
    }

    enum SchemeError: LocalizedError {
        case badURL, notFound
        var errorDescription: String? {
            switch self {
            case .badURL:   return "非法的本地资源地址"
            case .notFound: return "本地资源不存在"
            }
        }
    }
}
