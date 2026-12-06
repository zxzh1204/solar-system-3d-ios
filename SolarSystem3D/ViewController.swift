import UIKit
import WebKit

/// 原生外壳：一个全屏 WKWebView + 本地资源 scheme + 录制文件写出。
/// 页面内的 ☰ / ⓘ / ⇄ / ◐ / ? 工具条由 ios-bridge.js 提供，与 PWA 版共用。
final class ViewController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {

    private var web: WKWebView!
    private var splash: UIView!
    private var currentPage = "index-full.html"
    private var hd = true

    override var prefersStatusBarHidden: Bool { return true }
    override var prefersHomeIndicatorAutoHidden: Bool { return false }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { return [.bottom] }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 3/255, green: 6/255, blue: 13/255, alpha: 1)

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(LocalSchemeHandler(), forURLScheme: "solar")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.suppressesIncrementalRendering = false
        if #available(iOS 14.0, *) {
            config.defaultWebpagePreferences.allowsContentJavaScript = true
        }
        let ucc = WKUserContentController()
        ucc.add(self, name: "solarSave")       // 录制文件 -> 原生写出
        config.userContentController = ucc

        web = WKWebView(frame: .zero, configuration: config)
        web.translatesAutoresizingMaskIntoConstraints = false
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = view.backgroundColor
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.minimumZoomScale = 1.0
        web.scrollView.maximumZoomScale = 1.0
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.topAnchor.constraint(equalTo: view.topAnchor),
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])

        buildSplash()
        loadPage()
    }

    // MARK: - 载入

    private func loadPage() {
        let dpr = hd ? "2" : "1.2"
        if let url = URL(string: "solar://local/" + currentPage + "?dpr=" + dpr) {
            web.load(URLRequest(url: url))
        }
    }

    // MARK: - 启动画面

    private func buildSplash() {
        let v = UIView()
        v.translatesAutoresizingMaskIntoConstraints = false
        v.backgroundColor = view.backgroundColor

        let title = UILabel()
        title.text = "太阳系 3D 观测台"
        title.font = .systemFont(ofSize: 22, weight: .light)
        title.textColor = UIColor(red: 230/255, green: 242/255, blue: 255/255, alpha: 1)
        title.textAlignment = .center

        let sub = UILabel()
        sub.text = "Complete Solar System · Real 1:1 Scale"
        sub.font = .systemFont(ofSize: 11)
        sub.textColor = UIColor(red: 143/255, green: 163/255, blue: 192/255, alpha: 1)
        sub.textAlignment = .center

        let spin = UIActivityIndicatorView(style: .medium)
        spin.color = UIColor(red: 159/255, green: 230/255, blue: 255/255, alpha: 1)
        spin.startAnimating()

        let tip = UILabel()
        tip.text = "正在载入真实天体贴图与轨道数据…"
        tip.font = .systemFont(ofSize: 11)
        tip.textColor = sub.textColor
        tip.textAlignment = .center

        let stack = UIStackView(arrangedSubviews: [title, sub, spin, tip])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        v.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: v.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: v.centerYAnchor)
        ])

        view.addSubview(v)
        NSLayoutConstraint.activate([
            v.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            v.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            v.topAnchor.constraint(equalTo: view.topAnchor),
            v.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        splash = v
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        UIView.animate(withDuration: 0.35, animations: {
            self.splash?.alpha = 0
        }, completion: { _ in
            self.splash?.removeFromSuperview()
            self.splash = nil
        })
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showError(error.localizedDescription)
    }

    func webView(_ webView: WKWebView,
                 decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow); return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == "solar" || scheme == "blob" || scheme == "data" || scheme == "about" {
            decisionHandler(.allow); return
        }
        // 站外链接交给 Safari，不让 WebView 变成浏览器
        if UIApplication.shared.canOpenURL(url) { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loadPage()
    }

    // MARK: - 录制文件写出到「文件」App

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.name == "solarSave",
              let body = message.body as? [String: Any],
              let b64 = body["data"] as? String,
              let data = Data(base64Encoded: b64) else { return }
        let name = (body["name"] as? String) ?? "solar_recording.webm"
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let dir = docs.appendingPathComponent("SolarSystem3D", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let file = dir.appendingPathComponent(name)
        do {
            try data.write(to: file, options: .atomic)
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = view
            present(sheet, animated: true)
        } catch {
            showError("录制文件保存失败：\(error.localizedDescription)")
        }
    }

    private func showError(_ text: String) {
        let a = UIAlertController(title: "载入失败", message: text, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "重新载入", style: .default) { _ in self.loadPage() })
        present(a, animated: true)
    }
}
