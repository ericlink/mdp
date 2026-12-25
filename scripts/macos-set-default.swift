import AppKit
import UniformTypeIdentifiers

let arguments = CommandLine.arguments
guard arguments.count >= 3 else {
    fputs("usage: macos-set-default.swift <app.app> <extension>...\n", stderr)
    exit(2)
}

let appURL = URL(fileURLWithPath: arguments[1])
let extensions = Array(arguments.dropFirst(2))

guard FileManager.default.fileExists(atPath: appURL.path) else {
    fputs("App not found: \(appURL.path)\n", stderr)
    exit(1)
}

guard let wantedBundleID = Bundle(url: appURL)?.bundleIdentifier else {
    fputs("No bundle identifier in \(appURL.path)\n", stderr)
    exit(1)
}

let application = NSApplication.shared
application.setActivationPolicy(.accessory)

final class ResultBox: @unchecked Sendable {
    var failures: [String] = []
}

let results = ResultBox()
let group = DispatchGroup()

for extensionName in extensions {
    guard let contentType = UTType(filenameExtension: extensionName) else {
        results.failures.append("No content type for .\(extensionName)")
        continue
    }

    group.enter()
    NSWorkspace.shared.setDefaultApplication(at: appURL, toOpen: contentType) { error in
        defer {
            group.leave()
        }

        if let error = error {
            results.failures.append(".\(extensionName): \(error.localizedDescription)")
            return
        }

        guard let currentURL = NSWorkspace.shared.urlForApplication(toOpen: contentType) else {
            results.failures.append(".\(extensionName) has no default app")
            return
        }

        let currentBundleID = Bundle(url: currentURL)?.bundleIdentifier ?? currentURL.path
        if currentBundleID != wantedBundleID {
            results.failures.append(".\(extensionName) opens with \(currentBundleID)")
            return
        }

        fputs(".\(extensionName) opens with mdp\n", stdout)
    }
}

group.notify(queue: .main) {
    if !results.failures.isEmpty {
        for failure in results.failures {
            fputs(failure + "\n", stderr)
        }
        exit(1)
    }

    exit(0)
}

application.run()
