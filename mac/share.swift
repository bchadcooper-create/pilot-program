import UIKit
import UniformTypeIdentifiers

// MARK: - FCFShare: "Log a Meal" from the Photos share sheet (build 11)
//
// Xcode: File > New > Target > Share Extension, product name FCFShare.
// Replace the generated ShareViewController.swift with this file, delete
// the generated MainInterface.storyboard, and in the FCFShare Info.plist:
//   - remove NSExtensionMainStoryboard
//   - add  NSExtensionPrincipalClass = $(PRODUCT_MODULE_NAME).ShareViewController
//   - under NSExtensionAttributes > NSExtensionActivationRule (Dictionary):
//       NSExtensionActivationSupportsImageWithMaxCount = 1
//   - CFBundleDisplayName = Log a Meal
// Add Shared/FCFShared.swift to the target and turn on App Groups
// (group.fit.flightcrew.app).
//
// What it does: takes the one photo, writes a JPEG into the App Group
// container, sets a "pending" flag, and tries to open the app. The app
// (ViewController.checkSharedMeal) picks the photo up on the next
// foreground and opens Log a Meal with it. Nothing is uploaded from here.

final class ShareViewController: UIViewController {

    private let card = UIView()
    private let label = UILabel()
    private let spinner = UIActivityIndicatorView(style: .medium)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.black.withAlphaComponent(0.35)
        card.backgroundColor = UIColor(red: 0x14 / 255, green: 0x1e / 255, blue: 0x30 / 255, alpha: 1)
        card.layer.cornerRadius = 18
        card.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(card)
        label.textColor = .white
        label.numberOfLines = 0
        label.textAlignment = .center
        label.font = .systemFont(ofSize: 15, weight: .semibold)
        label.text = "Sending to Flight Crew Fitness…"
        label.translatesAutoresizingMaskIntoConstraints = false
        spinner.color = UIColor(red: 0xe9 / 255, green: 0xc4 / 255, blue: 0x6a / 255, alpha: 1)
        spinner.translatesAutoresizingMaskIntoConstraints = false
        spinner.startAnimating()
        card.addSubview(label); card.addSubview(spinner)
        NSLayoutConstraint.activate([
            card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            card.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            card.widthAnchor.constraint(equalToConstant: 280),
            spinner.topAnchor.constraint(equalTo: card.topAnchor, constant: 22),
            spinner.centerXAnchor.constraint(equalTo: card.centerXAnchor),
            label.topAnchor.constraint(equalTo: spinner.bottomAnchor, constant: 14),
            label.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 18),
            label.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -18),
            label.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -22),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        handleShare()
    }

    private func handleShare() {
        guard let item = (extensionContext?.inputItems as? [NSExtensionItem])?.first,
              let provider = item.attachments?.first(where: { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }) else {
            finish(message: "No photo found.", ok: false); return
        }
        provider.loadItem(forTypeIdentifier: UTType.image.identifier, options: nil) { [weak self] data, _ in
            var image: UIImage?
            if let url = data as? URL, let d = try? Data(contentsOf: url) { image = UIImage(data: d) }
            else if let d = data as? Data { image = UIImage(data: d) }
            else if let img = data as? UIImage { image = img }
            DispatchQueue.main.async { self?.save(image) }
        }
    }

    private func save(_ image: UIImage?) {
        guard let image = image, let url = FCFShared.sharedMealImageURL else {
            finish(message: "Could not read that photo.", ok: false); return
        }
        // Long side 1600 px keeps the file small; the app sends it to the
        // food recogniser at that size anyway.
        let resized = image.fcfResized(maxSide: 1600)
        guard let jpeg = resized.jpegData(compressionQuality: 0.85) else { finish(message: "Could not read that photo.", ok: false); return }
        do {
            try jpeg.write(to: url, options: .atomic)
            FCFShared.defaults?.set(Date().timeIntervalSince1970, forKey: FCFShared.sharedMealPendingKey)
        } catch {
            finish(message: "Could not save the photo.", ok: false); return
        }
        openApp()
        finish(message: "Saved. Open Flight Crew Fitness to log it.", ok: true)
    }

    // Extensions are not allowed to open URLs directly; walking the
    // responder chain to the host app's UIApplication is the usual way
    // and works on current iOS. If it does not, the message above tells
    // the member what to do and the app still finds the photo.
    private func openApp() {
        guard let url = URL(string: "\(FCFShared.urlScheme)://open?tab=logmeal&shared=1") else { return }
        var responder: UIResponder? = self
        while let r = responder {
            if let app = r as? UIApplication {
                app.open(url, options: [:], completionHandler: nil)
                return
            }
            responder = r.next
        }
    }

    private func finish(message: String, ok: Bool) {
        spinner.stopAnimating()
        label.text = message
        DispatchQueue.main.asyncAfter(deadline: .now() + (ok ? 0.9 : 1.6)) { [weak self] in
            self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
        }
    }
}

private extension UIImage {
    func fcfResized(maxSide: CGFloat) -> UIImage {
        let longest = max(size.width, size.height)
        guard longest > maxSide else { return self }
        let scale = maxSide / longest
        let newSize = CGSize(width: size.width * scale, height: size.height * scale)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        return UIGraphicsImageRenderer(size: newSize, format: format).image { _ in
            draw(in: CGRect(origin: .zero, size: newSize))
        }
    }
}
