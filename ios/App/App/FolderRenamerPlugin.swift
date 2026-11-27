import Foundation
import UIKit
import UniformTypeIdentifiers
import Capacitor

@objc(NumberlyViewController)
class NumberlyViewController: CAPBridgeViewController {
    override func capacitorDidLoad() { bridge?.registerPluginInstance(FolderRenamerPlugin()) }
}

@objc(FolderRenamerPlugin)
public class FolderRenamerPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    public let identifier = "FolderRenamerPlugin"
    public let jsName = "FolderRenamer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pickFolder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "renameBatch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copyBatch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listHistory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteHistory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "undoBatch", returnType: CAPPluginReturnPromise)
    ]
    private var root: URL?
    private var folderToken: String?
    private var scoped = false
    private var pending: CAPPluginCall?
    private var known: [String: URL] = [:]
    private let queue = DispatchQueue(label: "app.numberly.files")

    @objc func pickFolder(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pending == nil else { call.reject("폴더 선택기가 이미 열려 있어요."); return }
            guard let controller = self.bridge?.viewController else { call.reject("파일 탐색기를 열 수 없어요."); return }
            self.pending = call
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
            picker.allowsMultipleSelection = false
            picker.delegate = self
            picker.presentationController?.delegate = nil
            controller.present(picker, animated: true)
        }
    }
    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        pending?.reject("폴더 선택을 취소했어요.", "CANCELLED"); pending = nil
    }
    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = pending, let url = urls.first else { pending?.reject("폴더를 선택하지 못했어요."); pending = nil; return }
        pending = nil
        queue.async {
            let access = url.startAccessingSecurityScopedResource()
            do {
                var snapshot = try self.listing(url)
                if self.scoped { self.root?.stopAccessingSecurityScopedResource() }
                self.root = url
                self.scoped = access
                let token = UUID().uuidString
                self.folderToken = token
                snapshot["folderToken"] = token
                call.resolve(snapshot)
            } catch {
                if access { url.stopAccessingSecurityScopedResource() }
                call.reject("폴더를 읽을 수 없어요. 접근 가능한 폴더를 선택해주세요.", "READ_FAILED", error)
            }
        }
    }
    private func listing(_ folder: URL? = nil) throws -> [String: Any] {
        guard let root = folder ?? self.root else { throw failure("먼저 폴더를 선택해주세요.") }
        let keys: [URLResourceKey] = [.isDirectoryKey, .isSymbolicLinkKey, .fileSizeKey, .contentTypeKey]
        var coordinationError: NSError?
        var operationError: Error?
        var urls: [URL] = []
        NSFileCoordinator().coordinate(readingItemAt: root, options: [], error: &coordinationError) { folder in
            do { urls = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: keys, options: []) }
            catch { operationError = error }
        }
        if let error = coordinationError { throw error }
        if let error = operationError { throw error }
        var result: [[String:Any]] = []
        var nextKnown: [String: URL] = [:]
        for url in urls.sorted(by: { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }) {
            let values = try url.resourceValues(forKeys: Set(keys))
            let id = url.lastPathComponent
            nextKnown[id] = url
            let mime = values.contentType?.preferredMIMEType ?? (values.contentType?.conforms(to: .image) == true ? "image/unknown" : "")
            result.append(["id":id, "name":id, "isDirectory":values.isDirectory ?? false,
                "canRename": !(values.isSymbolicLink ?? false), "copyable": !(values.isSymbolicLink ?? false),
                "mime":mime, "size":values.fileSize ?? 0])
        }
        known = nextKnown
        return ["name":root.lastPathComponent, "entries":result]
    }
    @objc func list(_ call: CAPPluginCall) {
        queue.async {
            do { call.resolve(try self.listing()) }
            catch { call.reject("폴더를 다시 불러올 수 없어요.", "READ_FAILED", error) }
        }
    }
    private func suffix(_ name: String, directory: Bool) -> String {
        guard !directory, let dot = name.lastIndex(of: "."), dot != name.startIndex, name.index(after: dot) != name.endIndex else { return "" }
        return String(name[dot...])
    }

    private func selectedRoot(_ call: CAPPluginCall) throws -> URL {
        guard let root = root, let token = folderToken, token == call.getString("folderToken") else {
            throw failure("작업 폴더가 바뀌었어요. 폴더를 다시 선택해주세요.")
        }
        return root
    }
    private func failure(_ text: String) -> NSError {
        return NSError(domain: "Numberly", code: 2, userInfo: [NSLocalizedDescriptionKey: text])
    }

    private func move(_ source: URL, to destination: URL, identity: String? = nil) throws {
        var coordinationError: NSError?
        var operationError: Error?
        let coordinator = NSFileCoordinator()
        coordinator.coordinate(writingItemAt: source, options: .forMoving, writingItemAt: destination,
                               options: [], error: &coordinationError) { from, to in
            do {
                guard try from.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true,
                      !FileManager.default.fileExists(atPath: to.path),
                      identity == nil || self.identity(from) == identity else {
                    throw self.failure("파일이 변경됐거나 같은 이름이 이미 있어요.")
                }
                coordinator.item(at: from, willMoveTo: to)
                try FileManager.default.moveItem(at: from, to: to)
                coordinator.item(at: from, didMoveTo: to)
            } catch { operationError = error }
        }
        if let error = operationError { throw error }
        if let error = coordinationError { throw error }
    }

    private func identity(_ url: URL) -> String? {
        guard let values = try? FileManager.default.attributesOfItem(atPath: url.path),
              let volume = values[.systemNumber] as? NSNumber, let inode = values[.systemFileNumber] as? NSNumber,
              let date = values[.modificationDate] as? Date, let size = values[.size] as? NSNumber else { return nil }
        return "\(volume):\(inode):\(date.timeIntervalSince1970):\(size)"
    }

    private func historyDirectory() throws -> URL {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                               appropriateFor: nil, create: true)
        var directory = base.appendingPathComponent("RenameHistory", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        return directory
    }

    private func write(_ value: JSObject, to url: URL) throws {
        try JSONSerialization.data(withJSONObject: value).write(to: url, options: .atomic)
    }

    private func read(_ url: URL) throws -> JSObject {
        guard let value = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? JSObject else {
            throw failure("작업 기록을 읽을 수 없어요.")
        }
        return value
    }

    private func startHistory(_ folder: URL) throws -> URL {
        let directory = try historyDirectory().appendingPathComponent(UUID().uuidString, isDirectory: true)
        let bookmark = try folder.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        try write(["folder":folder.lastPathComponent, "bookmark":bookmark.base64EncodedString(),
                   "date":Int(Date().timeIntervalSince1970 * 1000)], to: directory.appendingPathComponent("job.json"))
        return directory
    }

    private func records(_ directory: URL) throws -> [URL] {
        return try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "entry" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }
    @objc func renameBatch(_ call: CAPPluginCall) {
        queue.async {
            do {
                let root = try self.selectedRoot(call)
                guard let items = call.getArray("items", JSObject.self), !items.isEmpty else {
                    throw self.failure("먼저 항목을 선택해주세요.")
                }
                let snapshot = try self.listing()
                let entries = snapshot["entries"] as? [JSObject] ?? []
                let sources = self.known
                var byId: [String: JSObject] = [:]
                var occupied = Set<String>()
                var selectedIds = Set<String>()
                for entry in entries {
                    if let id = entry["id"] as? String, let name = entry["name"] as? String {
                        byId[id] = entry; occupied.insert(name.lowercased())
                    }
                }
                // Validate all targets before writing; never re-enumerate the folder per item.
                for item in items {
                    guard let id = item["id"] as? String, let name = item["name"] as? String,
                        let oldName = item["oldName"] as? String, let entry = byId[id],
                        entry["name"] as? String == oldName, entry["canRename"] as? Bool == true,
                        sources[id] != nil, selectedIds.insert(id).inserted else {
                        throw self.failure("항목이 변경됐거나 이름 변경이 허용되지 않아요. 폴더를 다시 선택해주세요.")
                    }
                    let directory = entry["isDirectory"] as? Bool ?? false
                    guard name.range(of: #"^[0-9]{1,10}(\.[^/\\\x00-\x1F]+)?$"#, options: .regularExpression) != nil,
                        self.suffix(name, directory: directory) == self.suffix(oldName, directory: directory),
                        occupied.insert(name.lowercased()).inserted else {
                        throw self.failure("같은 이름이 이미 있거나 잘못된 이름이에요. 다시 섞어주세요.")
                    }
                }
                var changes: [JSObject] = []
                var message = ""
                var lastProgress = Date.distantPast
                let history = try self.startHistory(root)
                for (index, item) in items.enumerated() {
                    let id = item["id"] as! String, name = item["name"] as! String
                    let source = sources[id]!, destination = root.appendingPathComponent(name)
                    do {
                        let record = history.appendingPathComponent(String(format: "%020lld.entry", Int64(index)))
                        var entryRecord: JSObject = ["oldName":source.lastPathComponent, "name":name, "pending":true]
                        try self.write(entryRecord, to: record)
                        try self.move(source, to: destination)
                        changes.append(["oldId":id, "id":name, "name":name])
                        var entry = byId.removeValue(forKey: id)!
                        entry["id"] = name; entry["name"] = name; byId[name] = entry
                        self.known.removeValue(forKey: id); self.known[name] = destination
                        entryRecord["pending"] = false
                        entryRecord["identity"] = self.identity(destination) ?? ""
                        try self.write(entryRecord, to: record)
                        let now = Date()
                        if changes.count == items.count || now.timeIntervalSince(lastProgress) >= 0.1 {
                            self.notifyListeners("renameProgress", data: ["completed":changes.count, "total":items.count])
                            lastProgress = now
                        }
                    } catch { message = "이름을 변경할 수 없어요. 폴더 권한과 저장소 상태를 확인해주세요."; break }
                }
                var fresh = Array(byId.values())
                do { fresh = try self.listing()["entries"] as? [JSObject] ?? fresh }
                catch { message += " 목록을 다시 읽지 못했어요. 폴더를 다시 선택해주세요." }
                call.resolve(["changes":changes, "entries":fresh, "error":message, "historyId":history.lastPathComponent])
            } catch { call.reject(error.localizedDescription, "RENAME_FAILED", error) }
        }
    }

    @objc func listHistory(_ call: CAPPluginCall) {
        queue.async {
            do {
                let directories = try FileManager.default.contentsOfDirectory(at: self.historyDirectory(), includingPropertiesForKeys: nil)
                _ = self.cleanupDeletedHistory(directories)
                let jobs: [JSObject] = try directories.compactMap { directory in
                    let metadata = directory.appendingPathComponent("job.json")
                    guard UUID(uuidString: directory.lastPathComponent) != nil,
                          FileManager.default.fileExists(atPath: metadata.path) else { return nil }
                    let job = try self.read(metadata)
                    let changes = try self.records(directory).map { try self.read($0) }
                    guard !changes.isEmpty else { return nil }
                    let pending = changes.contains { ($0["pending"] as? Bool) == true || ($0["undoPending"] as? Bool) == true }
                    let remaining = changes.filter { ($0["pending"] as? Bool) != true && ($0["restored"] as? Bool) != true }
                    return ["id":directory.lastPathComponent, "folder":job["folder"] as? String ?? "폴더",
                            "date":job["date"] as? Int ?? 0, "uncertain":pending, "items":remaining]
                }
                call.resolve(["jobs":jobs.sorted { ($0["date"] as? Int ?? 0) > ($1["date"] as? Int ?? 0) }])
            } catch { call.reject("작업 기록을 읽을 수 없어요.", "HISTORY_FAILED", error) }
        }
    }

    private func cleanupDeletedHistory(_ directories: [URL]) -> Bool {
        var complete = true
        for directory in directories where directory.pathExtension == "deleted" {
            guard UUID(uuidString: directory.deletingPathExtension().lastPathComponent) != nil else { continue }
            do { try FileManager.default.removeItem(at: directory) }
            catch { complete = false }
        }
        return complete
    }

    @objc func deleteHistory(_ call: CAPPluginCall) {
        queue.async {
            do {
                let all = call.getBool("all") == true
                let id = call.getString("id")
                guard all != (id != nil), id.map({ UUID(uuidString: $0) != nil }) ?? true else {
                    throw self.failure("삭제할 작업 기록을 선택해주세요.")
                }
                let root = try self.historyDirectory()
                let manager = FileManager.default
                let children = try manager.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)
                var deleted = 0, failed = 0
                var trash = children.filter { $0.pathExtension == "deleted" }
                for child in children {
                    let name = child.lastPathComponent
                    guard UUID(uuidString: name) != nil, all || name == id else { continue }
                    let marker = root.appendingPathComponent(name + ".deleted", isDirectory: true)
                    do {
                        try manager.moveItem(at: child, to: marker)
                        trash.append(marker)
                        deleted += 1
                    } catch { failed += 1 }
                }
                let cleanupPending = !self.cleanupDeletedHistory(trash)
                call.resolve(["deleted":deleted, "failed":failed, "cleanupPending":cleanupPending])
            } catch { call.reject("작업 기록을 삭제할 수 없어요.", "HISTORY_DELETE_FAILED", error) }
        }
    }

    @objc func undoBatch(_ call: CAPPluginCall) {
        queue.async {
            do {
                guard let id = call.getString("id"), UUID(uuidString: id) != nil else { throw self.failure("기록을 찾을 수 없어요.") }
                let directory = try self.historyDirectory().appendingPathComponent(id)
                let job = try self.read(directory.appendingPathComponent("job.json"))
                guard let raw = job["bookmark"] as? String, let data = Data(base64Encoded: raw) else { throw self.failure("폴더를 찾을 수 없어요.") }
                var stale = false
                let folder = try URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
                let access = folder.startAccessingSecurityScopedResource()
                defer { if access { folder.stopAccessingSecurityScopedResource() } }
                let names = try FileManager.default.contentsOfDirectory(atPath: folder.path)
                var occupied = Set(names.map { $0.lowercased() })
                var restored = 0, skipped = 0
                var message = ""
                for record in try self.records(directory).reversed() {
                    do {
                    var item = try self.read(record)
                    guard (item["pending"] as? Bool) != true, (item["restored"] as? Bool) != true else { continue }
                    guard let original = item["oldName"] as? String,
                          let name = item["name"] as? String, let signature = item["identity"] as? String,
                          !signature.isEmpty else { skipped += 1; continue }
                    let source = folder.appendingPathComponent(name), target = folder.appendingPathComponent(original)
                    if (item["undoPending"] as? Bool) == true && self.identity(target) == signature {
                        item["restored"] = true
                        item.removeValue(forKey: "undoPending")
                        restored += 1
                        try self.write(item, to: record)
                        continue
                    }
                    guard !occupied.contains(original.lowercased()), self.identity(source) == signature else { skipped += 1; continue }
                    item["undoPending"] = true
                    try self.write(item, to: record)
                    do { try self.move(source, to: target, identity: signature) }
                    catch {
                        if self.identity(source) == signature { item.removeValue(forKey: "undoPending"); try self.write(item, to: record) }
                        skipped += 1
                        continue
                    }
                    item["restored"] = true
                    item.removeValue(forKey: "undoPending")
                    occupied.remove(name.lowercased()); occupied.insert(original.lowercased()); restored += 1
                    try self.write(item, to: record)
                    } catch {
                        message = "일부 복원 기록을 확인하지 못했어요. 파일 앱에서 결과를 확인해주세요."
                        break
                    }
                }
                var response: JSObject = ["restored":restored, "skipped":skipped, "error":message]
                if folder.standardizedFileURL == self.root?.standardizedFileURL, let snapshot = try? self.listing() {
                    response["entries"] = snapshot["entries"] as? [JSObject]
                }
                call.resolve(response)
            } catch { call.reject("복원하지 못했어요. 폴더 접근 권한과 파일 상태를 확인해주세요.", "UNDO_FAILED", error) }
        }
    }

    @objc func copyBatch(_ call: CAPPluginCall) {
        queue.async {
            var completed = 0, folderName = "", message = ""
            do {
                let root = try self.selectedRoot(call)
                guard let items = call.getArray("items", JSObject.self), !items.isEmpty else { throw self.failure("먼저 파일을 뽑아주세요.") }
                let snapshot = try self.listing()
                let children = snapshot["entries"] as? [JSObject] ?? []
                let files = Set(children.compactMap { entry -> String? in
                    guard (entry["isDirectory"] as? Bool) != true, (entry["canRename"] as? Bool) == true else { return nil }
                    return entry["id"] as? String
                })
                var names = Set<String>(), ids = Set<String>(), copies: [(URL,String)] = []
                for item in items {
                    guard let id = item["id"] as? String, let original = item["oldName"] as? String, id == original,
                          let name = item["name"] as? String, files.contains(id), let source = self.known[id],
                          name.range(of: #"^[0-9]{1,10}(\.[^/\\\x00-\x1F]+)?$"#, options: .regularExpression) != nil,
                          self.suffix(name, directory: false) == self.suffix(original, directory: false),
                          ids.insert(id).inserted, names.insert(name.lowercased()).inserted else {
                        throw self.failure("파일 목록이 바뀌었거나 이름이 겹쳐요. 다시 뽑아주세요.")
                    }
                    copies.append((source,name))
                }
                let occupied = Set(self.known.keys.map { $0.lowercased() })
                var number = 1
                var proposed = String(format: "랜덤 뽑기 %02d", number)
                while occupied.contains(proposed.lowercased()) { number += 1; proposed = String(format: "랜덤 뽑기 %02d", number) }
                let destination = root.appendingPathComponent(proposed, isDirectory: true)
                var directoryError: NSError?, createError: Error?
                NSFileCoordinator().coordinate(writingItemAt: destination, options: [], error: &directoryError) { target in
                    do {
                        guard !FileManager.default.fileExists(atPath: target.path) else { throw self.failure("결과 폴더 이름이 이미 사용 중이에요.") }
                        try FileManager.default.createDirectory(at: target, withIntermediateDirectories: false)
                    } catch { createError = error }
                }
                if let error = directoryError { throw error }
                if let error = createError { throw error }
                folderName = proposed
                var lastProgress = Date.distantPast
                for (source,name) in copies {
                    var coordinationError: NSError?, operationError: Error?
                    let target = destination.appendingPathComponent(name)
                    let temporary = destination.appendingPathComponent("numberly-incomplete-" + UUID().uuidString + self.suffix(name, directory: false))
                    NSFileCoordinator().coordinate(readingItemAt: source, options: [], writingItemAt: temporary,
                                                  options: [], error: &coordinationError) { from, to in
                        do {
                            let values = try from.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
                            guard values.isDirectory != true, values.isSymbolicLink != true else { throw self.failure("원본 파일이 변경됐어요.") }
                            try FileManager.default.copyItem(at: from, to: to)
                        } catch { operationError = error }
                    }
                    do {
                        if let error = operationError { throw error }
                        if let error = coordinationError { throw error }
                        try self.move(temporary, to: target)
                    } catch {
                        try? FileManager.default.removeItem(at: temporary)
                        message = "복사를 완료하지 못했어요. 결과 폴더를 확인해주세요."
                        break
                    }
                    completed += 1
                    let now = Date()
                    if completed == copies.count || now.timeIntervalSince(lastProgress) >= 0.1 {
                        self.notifyListeners("renameProgress", data: ["completed":completed, "total":copies.count])
                        lastProgress = now
                    }
                }
            } catch { message = error.localizedDescription }
            var result: JSObject = ["completed":completed, "folder":folderName, "error":message]
            if !folderName.isEmpty, let snapshot = try? self.listing() { result["entries"] = snapshot["entries"] as? [JSObject] }
            call.resolve(result)
        }
    }
    deinit { if scoped { root?.stopAccessingSecurityScopedResource() } }
}
