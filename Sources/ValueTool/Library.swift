import Foundation

/// Saved photos: one folder each, holding the untouched original and its settings.
struct Library {
    let root: URL
    private let fm = FileManager.default

    init(root: URL) throws {
        self.root = root
        try fm.createDirectory(at: root, withIntermediateDirectories: true)
    }
    static var standard: URL {
        URL.applicationSupportDirectory.appending(path: "Value Tool/Photos", directoryHint: .isDirectory)
    }
    /// Ids come from the page, so only a real UUID may become a path.
    private func folder(_ id: String) throws -> URL {
        guard let uuid = UUID(uuidString: id) else { throw CocoaError(.fileReadInvalidFileName) }
        return root.appending(path: uuid.uuidString.lowercased(), directoryHint: .isDirectory)
    }
    func list() throws -> [String] {
        try fm.contentsOfDirectory(at: root, includingPropertiesForKeys: nil).compactMap {
            try? String(contentsOf: $0.appending(path: "info.json"), encoding: .utf8)
        }
    }
    func put(id: String, info: String, photo: Data?) throws {
        let dir = try folder(id)
        if let photo {
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            try photo.write(to: dir.appending(path: "photo"), options: .atomic)
        }
        try Data(info.utf8).write(to: dir.appending(path: "info.json"), options: .atomic)
    }
    func photo(_ id: String) throws -> Data { try Data(contentsOf: folder(id).appending(path: "photo")) }
    func delete(_ id: String) throws { try fm.removeItem(at: folder(id)) }
}
