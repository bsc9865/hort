// The native half of Hort's Safari web extension (ADR 0099). Safari requires one; the extension
// itself talks only to the user's Hort server, so there is nothing to answer here.
import SafariServices

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
  func beginRequest(with context: NSExtensionContext) {
    context.completeRequest(returningItems: [], completionHandler: nil)
  }
}
