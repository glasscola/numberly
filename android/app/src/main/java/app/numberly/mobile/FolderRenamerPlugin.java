package app.numberly.mobile;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "FolderRenamer")
public class FolderRenamerPlugin extends Plugin {
    private Uri tree;
    private final Map<String, String> known = new HashMap<>();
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
        worker.execute(() -> {
            tree = selected;
            known.clear();
            resolveListing(call);
        });
    }
    private String[] columns() {
        return new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_FLAGS, DocumentsContract.Document.COLUMN_SIZE};
    }
    private JSObject listing() throws Exception {
        if (tree == null) throw new Exception("먼저 폴더를 선택해주세요.");
        String parent = DocumentsContract.getTreeDocumentId(tree);
        Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, parent);
        String title = "선택한 폴더";
        try (Cursor c = getContext().getContentResolver().query(root, columns(), null, null, null)) {
            if (c != null && c.moveToFirst()) title = c.getString(1);
        }
        JSArray entries = new JSArray();
        Map<String,String> fresh = new HashMap<>();
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parent);
        try (Cursor c = getContext().getContentResolver().query(children, columns(), null, null, null)) {
            if (c == null) throw new Exception("이 저장소의 폴더 목록을 읽을 수 없어요.");
            while (c.moveToNext()) {
                JSObject e = new JSObject(); String id = c.getString(0), name = c.getString(1);
                e.put("id", id); e.put("name", name);
                e.put("isDirectory", DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2)));
                e.put("canRename", (c.getInt(3) & DocumentsContract.Document.FLAG_SUPPORTS_RENAME) != 0);
                if (!c.isNull(4)) e.put("size", c.getLong(4));
                entries.put(e); fresh.put(id, name);
            }
        }
        known.clear(); known.putAll(fresh);
        JSObject result = new JSObject(); result.put("name", title); result.put("entries", entries); return result;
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
                JSArray input = call.getArray("items");
                if (tree == null || input == null || input.length() == 0) throw new Exception("먼저 항목을 선택해주세요.");
                List<RenameBatch.Item> items = new ArrayList<>();
                for (int i=0;i<input.length();i++) {
                    org.json.JSONObject item=input.getJSONObject(i);
                    items.add(new RenameBatch.Item(item.getString("id"),item.getString("oldName"),item.getString("name")));
                }
                final long[] lastProgress = {0};
                RenameBatch.Result batch = RenameBatch.run(new RenameBatch.Store() {
                    public List<RenameBatch.Document> list() throws Exception {
                        org.json.JSONArray array=listing().getJSONArray("entries");
                        List<RenameBatch.Document> documents=new ArrayList<>();
                        for(int i=0;i<array.length();i++) {
                            org.json.JSONObject e=array.getJSONObject(i);
                            documents.add(new RenameBatch.Document(e.getString("id"),e.getString("name"),e.getBoolean("isDirectory"),e.getBoolean("canRename"),e.optLong("size",0)));
                        }
                        return documents;
                    }
                    public RenameBatch.Document rename(RenameBatch.Document source,String name) throws Exception {
                        Uri doc=DocumentsContract.buildDocumentUriUsingTree(tree,source.id);
                        // Check this document only, never enumerate the folder inside the loop.
                        try(Cursor c=getContext().getContentResolver().query(doc,columns(),null,null,null)) {
                            if(c==null || !c.moveToFirst() || !source.name.equals(c.getString(1))) throw new Exception("파일이 다른 앱에서 변경됐어요. 폴더를 다시 선택해주세요.");
                        }
                        Uri renamed=DocumentsContract.renameDocument(getContext().getContentResolver(),doc,name);
                        if(renamed==null) throw new Exception("저장소가 이름 변경을 거절했어요.");
                        String actual=name;
                        // A failed metadata refresh must not hide a completed rename.
                        try(Cursor c=getContext().getContentResolver().query(renamed,columns(),null,null,null)) {
                            if(c!=null && c.moveToFirst()) actual=c.getString(1);
                        } catch(Exception ignored) { }
                        return new RenameBatch.Document(DocumentsContract.getDocumentId(renamed),actual,source.directory,source.writable,source.size);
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
                    JSObject e=new JSObject(); e.put("id",document.id); e.put("name",document.name); e.put("isDirectory",document.directory); e.put("canRename",document.writable); e.put("size",document.size); entries.put(e);
                }
                output.put("changes",changes); output.put("entries",entries); output.put("error",batch.error); call.resolve(output);
            } catch(Exception e) { call.reject(e.getMessage()==null?"이름을 변경할 수 없어요.":e.getMessage(),"RENAME_FAILED",e); }
        });
    }
}
