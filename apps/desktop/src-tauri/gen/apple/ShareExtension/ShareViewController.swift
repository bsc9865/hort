// "Share → Hort" (ADR 0087): saves the shared link to the person's Hort server with the session
// the app keeps in the App Group folder. Without a connection the link is queued in that folder
// and the app sends it later (src/store.rs, take_share_queue). Every request carries an
// Idempotency-Key, so a link is never saved twice (ADR 0086).

import SwiftUI
import UIKit
import UniformTypeIdentifiers

private let appGroup = "group.io.github.bsc9865.hort"
private let queueFile = "share-queue.json"

private func text(_ key: String) -> String {
    NSLocalizedString(key, comment: "")
}

/// Where the app stores its server address and session.
private struct Connection {
    let server: URL
    let session: String

    static func load() -> Connection? {
        guard
            let folder = FileManager.default.containerURL(
                forSecurityApplicationGroupIdentifier: appGroup),
            let data = try? Data(contentsOf: folder.appendingPathComponent("settings.json")),
            let settings = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let address = settings["serverUrl"] as? String,
            let server = URL(string: address),
            let session = try? String(
                contentsOf: folder.appendingPathComponent("session"), encoding: .utf8)
        else { return nil }
        let token = session.trimmingCharacters(in: .whitespacesAndNewlines)
        return token.isEmpty ? nil : Connection(server: server, session: token)
    }
}

/// A link waiting for the app: the same shape the web app's queue sends as `POST /bookmarks`.
private struct Waiting: Codable {
    let key: String
    let id: String
    let url: String
    let title: String
    let tags: [String]
    /// The server it was shared to: the app sends it only there (ADR 0092). Older entries
    /// have none and go to the active server.
    var server: String? = nil
}

private enum Outcome {
    case saved
    case queued
    case signedOut
    case failed(String)
}

private func queue(_ item: Waiting) throws {
    guard
        let folder = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroup)
    else { throw CocoaError(.fileNoSuchFile) }
    let file = folder.appendingPathComponent(queueFile)
    var items: [Waiting] = []
    if let data = try? Data(contentsOf: file) {
        items = (try? JSONDecoder().decode([Waiting].self, from: data)) ?? []
    }
    items.append(item)
    try JSONEncoder().encode(items).write(to: file, options: .atomic)
}

private func save(_ item: Waiting, with connection: Connection) async -> Outcome {
    var request = URLRequest(url: connection.server.appendingPathComponent("api/bookmarks"))
    request.httpMethod = "POST"
    request.timeoutInterval = 15
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("hort_session=\(connection.session)", forHTTPHeaderField: "Cookie")
    request.setValue(item.key, forHTTPHeaderField: "Idempotency-Key")
    var body: [String: Any] = ["id": item.id, "url": item.url, "source": "share"]
    if !item.title.isEmpty { body["title"] = item.title }
    if !item.tags.isEmpty { body["tags"] = item.tags }
    request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    do {
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if (200..<300).contains(status) { return .saved }
        if status == 401 { return .signedOut }
        if status >= 500 {
            try? queue(item)
            return .queued
        }
        let message =
            ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])
            .flatMap { $0["error"] as? [String: Any] }
            .flatMap { $0["message"] as? String } ?? "HTTP \(status)"
        return .failed(message)
    } catch {
        // No answer: maybe the server got it, maybe not – the app repeats it with the same key.
        do {
            try queue(item)
            return .queued
        } catch {
            return .failed(error.localizedDescription)
        }
    }
}

/// The first web address among the shared items, and a title if the sharing app gave one.
private func sharedLink(from context: NSExtensionContext?) async -> (URL?, String) {
    let items = (context?.inputItems as? [NSExtensionItem]) ?? []
    let title = items.first?.attributedContentText?.string ?? ""
    for provider in items.flatMap({ $0.attachments ?? [] }) {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
            let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier)
                as? URL,
            url.scheme == "http" || url.scheme == "https"
        {
            return (url, title)
        }
        if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
            let plain = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier)
                as? String,
            let url = firstLink(in: plain)
        {
            return (url, title.isEmpty ? plain.replacingOccurrences(of: url.absoluteString, with: "")
                .trimmingCharacters(in: .whitespacesAndNewlines) : title)
        }
    }
    return (nil, title)
}

private func firstLink(in text: String) -> URL? {
    let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
    let range = NSRange(text.startIndex..., in: text)
    return detector?.matches(in: text, range: range)
        .compactMap { $0.url }
        .first { $0.scheme == "http" || $0.scheme == "https" }
}

@MainActor
private final class Model: ObservableObject {
    @Published var url: URL?
    @Published var title = ""
    @Published var tags = ""
    @Published var loading = true
    @Published var busy = false
    @Published var message: String?
    let connection = Connection.load()
    var done: () -> Void = {}

    func load(_ context: NSExtensionContext?) async {
        let (url, title) = await sharedLink(from: context)
        self.url = url
        self.title = title
        loading = false
    }

    func submit() async {
        guard let url, let connection else { return }
        busy = true
        let names = tags.split(separator: ",")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
        let item = Waiting(
            key: UUID().uuidString.lowercased(), id: UUID().uuidString.lowercased(),
            url: url.absoluteString, title: title.trimmingCharacters(in: .whitespacesAndNewlines),
            tags: names, server: connection.server.absoluteString)
        switch await save(item, with: connection) {
        case .saved:
            message = text("share.saved")
            finishSoon()
        case .queued:
            message = text("share.queued")
            finishSoon()
        case .signedOut:
            message = text("share.signedOut")
            busy = false
        case .failed(let reason):
            message = String(format: text("share.failed"), reason)
            busy = false
        }
    }

    private func finishSoon() {
        Task {
            try? await Task.sleep(nanoseconds: 900_000_000)
            done()
        }
    }
}

private struct ShareView: View {
    @ObservedObject var model: Model
    let cancel: () -> Void

    var body: some View {
        NavigationStack {
            Form {
                if model.connection == nil {
                    Text(text("share.notConnected"))
                } else if model.loading {
                    ProgressView()
                } else if let url = model.url {
                    Section {
                        Text(url.absoluteString).font(.footnote).foregroundStyle(.secondary)
                            .lineLimit(2)
                        TextField(text("share.title"), text: $model.title)
                        TextField(text("share.tags"), text: $model.tags)
                            .textInputAutocapitalization(.never)
                    } footer: {
                        Text(text("share.tagsHint"))
                    }
                } else {
                    Text(text("share.noLink"))
                }
                if let message = model.message {
                    Text(message).accessibilityAddTraits(.updatesFrequently)
                }
            }
            .navigationTitle(text("share.heading"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(text("share.cancel"), action: cancel)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(text("share.save")) { Task { await model.submit() } }
                        .disabled(model.url == nil || model.connection == nil || model.busy)
                }
            }
        }
    }
}

@objc(ShareViewController)
final class ShareViewController: UIViewController {
    private let model = Model()

    override func viewDidLoad() {
        super.viewDidLoad()
        model.done = { [weak self] in
            self?.extensionContext?.completeRequest(returningItems: nil)
        }
        let host = UIHostingController(
            rootView: ShareView(model: model) { [weak self] in
                self?.extensionContext?.cancelRequest(
                    withError: NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError))
            })
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        Task { await model.load(extensionContext) }
    }
}
