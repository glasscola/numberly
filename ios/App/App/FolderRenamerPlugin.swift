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
        CAPPluginMethod(name: "renameBatch", returnType: CAPPluginReturnPromise)
    ]
    private var root: URL?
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
            if self.scoped { self.root?.stopAccessingSecurityScopedResource() }
            self.root = url
            self.scoped = url.startAccessingSecurityScopedResource()
            self.known.removeAll()
            do { call.resolve(try self.listing()) }
            catch { call.reject("폴더를 읽을 수 없어요. 접근 가능한 폴더를 선택해주세요.", "READ_FAILED", error) }
        }
    }
    private func listing() throws -> [String: Any] {
        guard let root = root else { throw NSError(domain: "Numberly", code: 1, userInfo: [NSLocalizedDescriptionKey:"먼저 폴더를 선택해주세요."]) }
        var coordinationError: NSError?
        var operationError: Error?
        var urls: [URL] = []
        NSFileCoordinator().coordinate(readingItemAt: root, options: [], error: &coordinationError) { folder in
            do { urls = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey, .fileSizeKey], options: []) }
            catch { operationError = error }
        }
        if let error = coordinationError { throw error }
        if let error = operationError { throw error }
        var result: [[String:Any]] = []
        known.removeAll()
        for url in urls.sorted(by: { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }) {
            let values = try url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey, .fileSizeKey])
            let id = url.lastPathComponent
            known[id] = url
            result.append(["id":id, "name":id, "isDirectory":values.isDirectory ?? false,
                "canRename": !(values.isSymbolicLink ?? false), "size":values.fileSize ?? 0])
        }
        return ["name":root.lastPathComponent, "entries":result]
    }
    @objc func list(_ call: CAPPluginCall) {
        queue.async {
            do { call.resolve(try self.listing()) }
            catch { call.reject("폴더를 다시 불러올 수 없어요.", "READ_FAILED", error) }
        }
    }
    private func suffix(_ name: String, directory: Bool) -> String {
        guard !directory, let dot = name.lastIndex(of: "."), dot != name.startIndex else { return "" }
        return String(name[dot...])
    }
    private func failure(_ text: String) -> NSError {
        return NSError(domain: "Numberly", code: 2, userInfo: [NSLocalizedDescriptionKey: text])
    }
    @objc func renameBatch(_ call: CAPPluginCall) {
        queue.async {
            do {
                guard let root = self.root, let items = call.getArray("items", JSObject.self), !items.isEmpty else {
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
                for item in items {
                    let id = item["id"] as! String, name = item["name"] as! String
                    let source = sources[id]!, destination = root.appendingPathComponent(name)
                    do {
                        guard !FileManager.default.fileExists(atPath: destination.path) else {
                            throw self.failure("같은 이름이 이미 있어요. 다시 섞어주세요.")
                        }
                        var coordinationError: NSError?
                        var operationError: Error?
                        let coordinator = NSFileCoordinator()
                        coordinator.coordinate(writingItemAt: source, options: .forMoving, writingItemAt: destination, options: [], error: &coordinationError) { from, to in
                            do {
                                coordinator.item(at: from, willMoveTo: to)
                                try FileManager.default.moveItem(at: from, to: to)
                                coordinator.item(at: from, didMoveTo: to)
                            } catch { operationError = error }
                        }
                        if let error = coordinationError { throw error }
                        if let error = operationError { throw error }
                        changes.append(["oldId":id, "id":name, "name":name])
                        var entry = byId.removeValue(forKey: id)!
                        entry["id"] = name; entry["name"] = name; byId[name] = entry
                        self.known.removeValue(forKey: id); self.known[name] = destination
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
                call.resolve(["changes":changes, "entries":fresh, "error":message])
            } catch { call.reject(error.localizedDescription, "RENAME_FAILED", error) }
        }
    }
    deinit { if scoped { root?.stopAccessingSecurityScopedResource() } }
}
