package app.numberly.mobile;

import java.util.*;
import java.util.regex.Pattern;

/** Two directory scans per operation, independent of the number of renames. */
final class RenameBatch {
    static final Pattern VALID_NAME = Pattern.compile("[0-9]{1,10}(\\.[^/\\\\\\x00-\\x1F]+)?");
    static final class Document {
        final String id, name;
        final boolean directory, writable;
        final long size;
        final String mime;
        final boolean copyable;
        Document(String id, String name, boolean directory, boolean writable, long size) {
            this(id, name, directory, writable, size, "", true);
        }
        Document(String id, String name, boolean directory, boolean writable, long size, String mime, boolean copyable) {
            this.id=id; this.name=name; this.directory=directory; this.writable=writable; this.size=size;
            this.mime = mime;
            this.copyable = copyable;
        }
    }
    static final class Item {
        final String id, oldName, name;
        Item(String id, String oldName, String name) { this.id=id; this.oldName=oldName; this.name=name; }
    }
    static final class Change {
        final String oldId;
        final Document document;
        Change(String oldId, Document document) { this.oldId=oldId; this.document=document; }
    }
    static final class Result {
        final List<Change> changes = new ArrayList<>();
        List<Document> documents;
        String error = "";
    }
    interface Store {
        List<Document> list() throws Exception;
        Document rename(Document source, String name) throws Exception;
    }
    interface Progress { void update(int completed, int total); }

    static Result run(Store store, List<Item> items, Progress progress) throws Exception {
        List<Document> documents = store.list();
        Map<String,Document> byId = new HashMap<>();
        Set<String> occupied = new HashSet<>(), selectedIds = new HashSet<>();
        for (Document document:documents) { byId.put(document.id,document); occupied.add(key(document.name)); }
        // Validate the entire plan before the first write.
        for (Item item:items) {
            Document source = byId.get(item.id);
            if (source == null || !Objects.equals(source.name,item.oldName)) throw new Exception("항목이 변경됐어요. 폴더를 다시 선택해주세요.");
            if (!source.writable) throw new Exception("이 저장소는 이름 변경을 허용하지 않아요.");
            if (item.name == null || !VALID_NAME.matcher(item.name).matches() || !suffix(source.name,source.directory).equals(suffix(item.name,source.directory))) throw new Exception("잘못된 이름 또는 확장자예요.");
            if (!selectedIds.add(item.id)) throw new Exception("같은 항목이 두 번 선택됐어요.");
            if (!occupied.add(key(item.name))) throw new Exception("같은 이름이 이미 있어요. 다시 섞어주세요.");
        }
        Result result = new Result();
        result.documents = documents;
        progress.update(0,items.size());
        for (Item item:items) {
            try {
                Document renamed = store.rename(byId.get(item.id),item.name);
                result.changes.add(new Change(item.id,renamed));
                byId.remove(item.id); byId.put(renamed.id,renamed);
                progress.update(result.changes.size(),items.size());
            } catch (Exception error) {
                result.error = error.getMessage() == null ? "저장소가 이름 변경을 거절했어요." : error.getMessage();
                break;
            }
        }
        try { result.documents = store.list(); }
        catch (Exception error) {
            result.documents = new ArrayList<>(byId.values());
            result.error += " 목록을 다시 읽지 못했어요. 폴더를 다시 선택해주세요.";
        }
        return result;
    }
    private static String key(String name) { return name.toLowerCase(Locale.ROOT); }
    private static String suffix(String name, boolean directory) {
        int dot=name.lastIndexOf('.');
        return !directory && dot>0 && dot<name.length()-1 ? name.substring(dot) : "";
    }
}
