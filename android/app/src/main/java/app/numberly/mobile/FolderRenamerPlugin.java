package app.numberly.mobile;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "FolderRenamer")
public class FolderRenamerPlugin extends Plugin {
    private Uri tree;
    private String folderToken;
    private RenameHistory history() { return new RenameHistory(getContext().getNoBackupFilesDir()); }
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    @PluginMethod public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(call, intent, "folderSelected");
    }
    @ActivityCallback private void folderSelected(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("폴더 선택을 취소했어요.", "CANCELLED"); return;
        }
        Uri selected = result.getData().getData();
        int flags = result.getData().getFlags();
        worker.execute(() -> {
            try {
                JSObject snapshot = listing(selected);
                persistFolderAccess(selected, flags);
                tree = selected;
                folderToken = UUID.randomUUID().toString();
                call.resolve(snapshot.put("folderToken", folderToken));
            } catch (Exception error) {
                call.reject("폴더를 읽을 수 없어요. 접근 가능한 폴더를 다시 선택해주세요.", "READ_FAILED", error);
            }
        });
    }

    private void persistFolderAccess(Uri folder, int flags) {
        var resolver = getContext().getContentResolver();
        boolean read = (flags & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0;
        boolean write = (flags & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != 0;
        try {
            if (read && write) resolver.takePersistableUriPermission(folder, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            else if (read) resolver.takePersistableUriPermission(folder, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            else if (write) resolver.takePersistableUriPermission(folder, Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException ignored) { /* Session access can still work. */ }
    }

    private void checkFolder(PluginCall call) throws Exception {
        if (tree == null || folderToken == null || !folderToken.equals(call.getString("folderToken"))) {
            throw new Exception("작업 폴더가 바뀌었어요. 폴더를 다시 선택해주세요.");
        }
    }
    private String[] columns() {
        return new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_FLAGS,
            DocumentsContract.Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED};
    }
    private JSObject listing() throws Exception { return listing(tree); }
    private JSObject listing(Uri folder) throws Exception {
        if (folder == null) throw new Exception("먼저 폴더를 선택해주세요.");
        String parent = DocumentsContract.getTreeDocumentId(folder);
        Uri root = DocumentsContract.buildDocumentUriUsingTree(folder, parent);
        String title = "선택한 폴더";
        try (Cursor c = getContext().getContentResolver().query(root, columns(), null, null, null)) {
            if (c != null && c.moveToFirst()) title = c.getString(1);
        }
        JSArray entries = new JSArray();
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(folder, parent);
        try (Cursor c = getContext().getContentResolver().query(children, columns(), null, null, null)) {
            if (c == null) throw new Exception("이 저장소의 폴더 목록을 읽을 수 없어요.");
            while (c.moveToNext()) {
                JSObject e = new JSObject(); String id = c.getString(0), name = c.getString(1);
                e.put("id", id); e.put("name", name);
                String mime = c.getString(2);
                int flags = c.getInt(3);
                e.put("isDirectory", Document.MIME_TYPE_DIR.equals(mime));
                e.put("mime", mime);
                e.put("canRename", (flags & Document.FLAG_SUPPORTS_RENAME) != 0);
                e.put("copyable", supportsCopyStream(flags));
                if (!c.isNull(4)) e.put("size", c.getLong(4));
                entries.put(e);
            }
        }
        JSObject result = new JSObject(); result.put("name", title); result.put("entries", entries); return result;
    }

    private static boolean supportsCopyStream(int flags) {
        if ((flags & Document.FLAG_VIRTUAL_DOCUMENT) != 0) return false;
        return android.os.Build.VERSION.SDK_INT < 29 || (flags & Document.FLAG_PARTIAL) == 0;
    }
    @PluginMethod public void list(PluginCall call) {
        worker.execute(() -> resolveListing(call));
    }
    private void resolveListing(PluginCall call) {
        try { call.resolve(listing()); }
        catch (Exception e) { call.reject("폴더를 읽을 수 없어요. 접근 가능한 폴더를 다시 선택해주세요.", "READ_FAILED", e); }
    }
    @PluginMethod public void renameBatch(PluginCall call) {
        worker.execute(() -> {
            try {
                checkFolder(call);
                JSArray input = call.getArray("items");
                if (tree == null || input == null || input.length() == 0) throw new Exception("먼저 항목을 선택해주세요.");
                List<RenameBatch.Item> items = new ArrayList<>();
                for (int i=0;i<input.length();i++) {
                    org.json.JSONObject item=input.getJSONObject(i);
                    items.add(new RenameBatch.Item(item.getString("id"),item.getString("oldName"),item.getString("name")));
                }
                final long[] lastProgress = {0};
                RenameHistory journal = history();
                final JSONObject[] job = {null};
                final String[] folderTitle = {"선택한 폴더"};
                final boolean[] journalFailed = {false};
                RenameBatch.Result batch = RenameBatch.run(new RenameBatch.Store() {
                    public List<RenameBatch.Document> list() throws Exception {
                        JSObject snapshot = listing();
                        folderTitle[0] = snapshot.getString("name");
                        org.json.JSONArray array=snapshot.getJSONArray("entries");
                        List<RenameBatch.Document> documents=new ArrayList<>();
                        for(int i=0;i<array.length();i++) {
                            org.json.JSONObject e=array.getJSONObject(i);
                            documents.add(new RenameBatch.Document(e.getString("id"), e.getString("name"),
                                e.getBoolean("isDirectory"), e.getBoolean("canRename"), e.optLong("size", 0),
                                e.optString("mime", ""), e.optBoolean("copyable", true)));
                        }
                        return documents;
                    }
                    public RenameBatch.Document rename(RenameBatch.Document source,String name) throws Exception {
                        if (journalFailed[0]) throw new Exception("작업 기록을 저장하지 못해 변경을 멈췄어요.");
                        if (job[0] == null) job[0] = journal.start(tree.toString(), folderTitle[0]);
                        Uri doc=DocumentsContract.buildDocumentUriUsingTree(tree,source.id);
                        // Check this document only, never enumerate the folder inside the loop.
                        try(Cursor c=getContext().getContentResolver().query(doc,columns(),null,null,null)) {
                            if(c==null || !c.moveToFirst() || !source.name.equals(c.getString(1))) throw new Exception("파일이 다른 앱에서 변경됐어요. 폴더를 다시 선택해주세요.");
                        }
                        JSONObject change = new JSONObject().put("oldName", source.name).put("requestedName", name);
                        int index = job[0].getJSONArray("changes").length();
                        journal.saveChange(job[0], index, change);
                        Uri renamed=DocumentsContract.renameDocument(getContext().getContentResolver(),doc,name);
                        if(renamed==null) throw new Exception("저장소가 이름 변경을 거절했어요.");
                        String actual=name;
                        // A failed metadata refresh must not hide a completed rename.
                        long modified = -1, size = -1;
                        try(Cursor c=getContext().getContentResolver().query(renamed,columns(),null,null,null)) {
                            if(c!=null && c.moveToFirst()) {
                                actual=c.getString(1);
                                modified=c.isNull(5) ? -1 : c.getLong(5);
                                size=c.isNull(4) ? -1 : c.getLong(4);
                            }
                        } catch(Exception ignored) { }
                        String newId = DocumentsContract.getDocumentId(renamed);
                        change.put("id", newId).put("name", actual).put("modified", modified).put("size", size);
                        job[0].getJSONArray("changes").put(change);
                        try { journal.saveChange(job[0], index, change); } catch (Exception error) { journalFailed[0] = true; }
                        return new RenameBatch.Document(newId,actual,source.directory,source.writable,source.size,source.mime,source.copyable);
                    }
                },items,(completed,total) -> {
                    long now=android.os.SystemClock.elapsedRealtime();
                    if(completed==0 || completed==total || now-lastProgress[0]>=100) {
                        JSObject progress=new JSObject(); progress.put("completed",completed); progress.put("total",total);
                        notifyListeners("renameProgress",progress); lastProgress[0]=now;
                    }
                });
                JSObject output=new JSObject(); JSArray changes=new JSArray(), entries=new JSArray();
                for(RenameBatch.Change change:batch.changes) {
                    JSObject e=new JSObject(); e.put("oldId",change.oldId); e.put("id",change.document.id); e.put("name",change.document.name); changes.put(e);
                }
                for(RenameBatch.Document document:batch.documents) {
                    entries.put(new JSObject().put("id", document.id).put("name", document.name)
                        .put("isDirectory", document.directory).put("canRename", document.writable).put("size", document.size)
                        .put("mime", document.mime).put("copyable", document.copyable));
                }
                output.put("changes",changes); output.put("entries",entries);
                if (job[0] != null) output.put("historyId", job[0].getString("id"));
                output.put("error",batch.error + (journalFailed[0] ? " 일부 작업 기록을 저장하지 못했어요." : ""));
                call.resolve(output);
            } catch(Exception e) { call.reject(e.getMessage()==null?"이름을 변경할 수 없어요.":e.getMessage(),"RENAME_FAILED",e); }
        });
    }

    @PluginMethod public void listHistory(PluginCall call) {
        worker.execute(() -> {
            try {
                JSArray items = new JSArray();
                for (JSONObject job : history().jobs()) {
                    JSONArray changes = job.getJSONArray("changes");
                    JSArray remaining = new JSArray();
                    boolean uncertain = job.has("pending");
                    for (int i=0; i<changes.length(); i++) {
                        JSONObject item = changes.getJSONObject(i);
                        uncertain |= item.optBoolean("undoPending");
                        if (!item.optBoolean("restored")) remaining.put(new JSObject()
                            .put("name", item.getString("name")).put("oldName", item.getString("oldName")));
                    }
                    items.put(new JSObject().put("id", job.getString("id")).put("folder", job.getString("folder"))
                        .put("date", job.getLong("date")).put("items", remaining).put("uncertain", uncertain));
                }
                call.resolve(new JSObject().put("jobs", items));
            } catch (Exception error) { call.reject("작업 기록을 읽을 수 없어요.", "HISTORY_FAILED", error); }
        });
    }

    @PluginMethod public void deleteHistory(PluginCall call) {
        worker.execute(() -> {
            try {
                boolean all = Boolean.TRUE.equals(call.getBoolean("all"));
                String id = call.getString("id");
                if (all == (id != null)) throw new IllegalArgumentException("삭제할 작업 기록을 선택해주세요.");
                RenameHistory.Deletion result = history().delete(id, all);
                call.resolve(new JSObject().put("deleted", result.deleted).put("failed", result.failed)
                    .put("cleanupPending", result.cleanupPending));
            } catch (Exception error) { call.reject("작업 기록을 삭제할 수 없어요.", "HISTORY_DELETE_FAILED", error); }
        });
    }

    @PluginMethod public void undoBatch(PluginCall call) {
        worker.execute(() -> {
            try {
                RenameHistory journal = history();
                JSONObject job = journal.read(call.getString("id"));
                Uri folder = Uri.parse(job.getString("tree"));
                JSONArray children = listing(folder).getJSONArray("entries");
                Map<String, JSONObject> byId = new HashMap<>();
                Set<String> occupied = new HashSet<>();
                for (int i=0; i<children.length(); i++) {
                    JSONObject child = children.getJSONObject(i);
                    byId.put(child.getString("id"), child);
                    occupied.add(nameKey(child.getString("name")));
                }
                JSONArray changes = job.getJSONArray("changes");
                int restored = 0, skipped = 0;
                String errorMessage = "";
                for (int i=changes.length()-1; i>=0; i--) {
                    try {
                    JSONObject item = changes.getJSONObject(i);
                    if (item.optBoolean("restored")) continue;
                    String id = item.getString("id"), name = item.getString("name"), original = item.getString("oldName");
                    JSONObject current = byId.get(id);
                    Uri source = DocumentsContract.buildDocumentUriUsingTree(folder, id);
                    if (item.optBoolean("undoPending")) {
                        // A provider may retain the document ID across a rename. If it changed,
                        // never assume a different document found by name is the original.
                        if (current != null && original.equals(current.getString("name")) && matchesHistory(source, item, original)) {
                            item.put("restored", true).remove("undoPending");
                            restored++;
                            journal.saveChange(job, i, item);
                            continue;
                        }
                        if (!matchesHistory(source, item, name)) { skipped++; continue; }
                    }
                    if (current == null || !name.equals(current.getString("name")) || !current.getBoolean("canRename")
                        || occupied.contains(nameKey(original))) { skipped++; continue; }
                    if (!matchesHistory(source, item, name)) { skipped++; continue; }
                    item.put("undoPending", true);
                    journal.saveChange(job, i, item);
                    Uri result;
                    try { result = DocumentsContract.renameDocument(getContext().getContentResolver(), source, original); }
                    catch (Exception error) { result = null; }
                    if (result == null) {
                        if (matchesHistory(source, item, name)) item.remove("undoPending");
                        journal.saveChange(job, i, item); skipped++; continue;
                    }
                    String actual = displayName(result);
                    if (actual != null) occupied.add(nameKey(actual));
                    if (original.equals(actual)) {
                        item.remove("undoPending");
                        item.put("restored", true);
                        occupied.remove(nameKey(name));
                        restored++;
                    } else { skipped++; }
                    journal.saveChange(job, i, item);
                    } catch (Exception error) {
                        errorMessage = "일부 복원 기록을 확인하지 못했어요. 파일 관리자에서 결과를 확인해주세요.";
                        break;
                    }
                }
                JSObject response = new JSObject().put("restored", restored).put("skipped", skipped).put("error", errorMessage);
                if (folder.equals(tree)) {
                    try { response.put("entries", listing(folder).getJSONArray("entries")); } catch (Exception ignored) { }
                }
                call.resolve(response);
            } catch (Exception error) { call.reject("복원하지 못했어요. 기록에 나온 폴더를 다시 선택하거나 파일 관리자에서 결과를 확인해주세요.", "UNDO_FAILED", error); }
        });
    }

    private boolean matchesHistory(Uri source, JSONObject item, String expectedName) {
        try (Cursor c = getContext().getContentResolver().query(source, columns(), null, null, null)) {
            if (c == null || !c.moveToFirst() || !expectedName.equals(c.getString(1))) return false;
            long modified = item.optLong("modified", -1), size = item.optLong("size", -1);
            return modified > 0 && !c.isNull(5) && modified == c.getLong(5)
                && (size < 0 || (!c.isNull(4) && size == c.getLong(4)));
        } catch (Exception error) { return false; }
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, columns(), null, null, null)) {
            return c != null && c.moveToFirst() ? c.getString(1) : null;
        } catch (Exception error) { return null; }
    }

    private static String nameKey(String name) { return name.toLowerCase(Locale.ROOT); }

    @PluginMethod public void copyBatch(PluginCall call) {
        worker.execute(() -> {
            int completed = 0;
            String folderName = "", message = "";
            try {
                checkFolder(call);
                JSONArray requested = call.getArray("items");
                if (tree == null || requested == null || requested.length() == 0) throw new Exception("먼저 파일을 뽑아주세요.");
                JSONArray children = listing().getJSONArray("entries");
                Map<String, JSONObject> byId = new HashMap<>();
                Set<String> occupied = new HashSet<>(), names = new HashSet<>(), ids = new HashSet<>();
                for (int i=0; i<children.length(); i++) {
                    JSONObject child = children.getJSONObject(i);
                    byId.put(child.getString("id"), child);
                    occupied.add(nameKey(child.getString("name")));
                }
                for (int i=0; i<requested.length(); i++) {
                    JSONObject item = requested.getJSONObject(i);
                    String id = item.getString("id"), name = item.getString("name"), prior = item.getString("oldName");
                    JSONObject source = byId.get(id);
                    if (source == null || source.getBoolean("isDirectory") || !source.optBoolean("copyable", true) || !prior.equals(source.getString("name"))
                        || !ids.add(id) || !RenameBatch.VALID_NAME.matcher(name).matches() || !names.add(nameKey(name))
                        || !suffix(prior).equals(suffix(name))) throw new Exception("파일 목록이 바뀌었거나 이름이 겹쳐요. 다시 뽑아주세요.");
                }
                Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                var resolver = getContext().getContentResolver();
                int number = 1;
                String proposed;
                do { proposed = String.format(Locale.ROOT, "랜덤 뽑기 %02d", number++); }
                while (occupied.contains(nameKey(proposed)));
                Uri destination = DocumentsContract.createDocument(resolver, root, Document.MIME_TYPE_DIR, proposed);
                if (destination == null) throw new Exception("이 폴더에 새 폴더를 만들 수 없어요.");
                String actualFolder = displayName(destination);
                folderName = actualFolder == null ? proposed : actualFolder;
                byte[] buffer = new byte[128 * 1024];
                long lastProgress = 0;
                for (int i=0; i<requested.length(); i++) {
                    JSONObject item = requested.getJSONObject(i);
                    Uri source = DocumentsContract.buildDocumentUriUsingTree(tree, item.getString("id"));
                    Uri target = null;
                    try {
                        if (!item.getString("oldName").equals(displayName(source))) throw new Exception("원본 이름이 바뀌었어요.");
                        String mime = resolver.getType(source);
                        try (InputStream input = resolver.openInputStream(source)) {
                            if (input == null) throw new Exception("원본을 읽을 수 없어요.");
                            target = DocumentsContract.createDocument(resolver, destination,
                                mime == null ? "application/octet-stream" : mime, "numberly-incomplete-" + UUID.randomUUID() + suffix(item.getString("name")));
                            if (target == null) throw new Exception("임시 복사본을 만들 수 없어요.");
                            try (OutputStream output = resolver.openOutputStream(target, "wt")) {
                                if (output == null) throw new Exception("복사본을 열 수 없어요.");
                                int read;
                                while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
                            }
                        }
                        Uri committed = DocumentsContract.renameDocument(resolver, target, item.getString("name"));
                        if (committed == null) throw new Exception("이 저장소에서 복사본의 최종 이름을 설정할 수 없어요.");
                        target = committed;
                        if (!item.getString("name").equals(displayName(target))) throw new Exception("저장소가 요청한 파일 이름을 사용할 수 없어요.");
                    } catch (Exception error) {
                        boolean cleaned = target == null;
                        if (target != null) try { cleaned = DocumentsContract.deleteDocument(resolver, target); } catch (Exception ignored) { }
                        message = (error.getMessage() == null ? "파일 복사에 실패했어요." : error.getMessage())
                            + (cleaned ? "" : " 결과 폴더에 불완전한 복사본이 남았을 수 있어요.");
                        break;
                    }
                    completed++;
                    long now = android.os.SystemClock.elapsedRealtime();
                    if (completed == requested.length() || now - lastProgress >= 100) {
                        notifyListeners("renameProgress", new JSObject().put("completed", completed).put("total", requested.length()));
                        lastProgress = now;
                    }
                }
            } catch (Exception error) { message = error.getMessage() == null ? "파일 복사를 완료하지 못했어요." : error.getMessage(); }
            JSObject result = new JSObject().put("completed", completed).put("folder", folderName).put("error", message);
            if (!folderName.isEmpty()) try { result.put("entries", listing().getJSONArray("entries")); } catch (Exception ignored) { }
            call.resolve(result);
        });
    }

    private static String suffix(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 && dot < name.length() - 1 ? name.substring(dot) : "";
    }
}
