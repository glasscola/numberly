package app.numberly.mobile;

import android.util.AtomicFile;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;

final class RenameHistory {
    private static final Pattern RECORD_FILE = Pattern.compile(
        "([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\\.(json|deleted|[0-9]+\\.entry)(?:\\.(bak|new))?");
    private final File directory;

    RenameHistory(File files) { directory = new File(files, "rename-history"); }

    JSONObject start(String tree, String folder) throws Exception {
        JSONObject job = new JSONObject().put("id", UUID.randomUUID().toString())
            .put("tree", tree).put("folder", folder).put("date", System.currentTimeMillis())
            .put("changes", new JSONArray());
        write(file(job.getString("id")), new JSONObject().put("id", job.getString("id"))
            .put("tree", tree).put("folder", folder).put("date", job.getLong("date")));
        return job;
    }

    private AtomicFile file(String id) {
        return new AtomicFile(metadataFile(id));
    }

    private File metadataFile(String id) {
        UUID.fromString(id);
        return new File(directory, id + ".json");
    }

    JSONObject read(String id) throws Exception {
        AtomicFile metadata = file(id);
        if (marker(id).exists()) throw new java.io.FileNotFoundException("삭제된 작업 기록이에요.");
        JSONObject job = readObject(metadata);
        JSONArray changes = new JSONArray();
        for (int index=0;;index++) {
            AtomicFile entry = entryFile(id, index);
            if (!entry.getBaseFile().exists()) break;
            JSONObject change = readObject(entry);
            if (!change.has("id")) { job.put("pending", change); break; }
            changes.put(change);
        }
        return job.put("changes", changes);
    }

    void saveChange(JSONObject job, int index, JSONObject change) throws Exception {
        write(entryFile(job.getString("id"), index), change);
    }

    private AtomicFile entryFile(String id, int index) {
        return new AtomicFile(new File(file(id).getBaseFile().getParentFile(), id + "." + index + ".entry"));
    }

    private JSONObject readObject(AtomicFile file) throws Exception {
        return new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8));
    }

    private void write(AtomicFile target, JSONObject value) throws Exception {
        FileOutputStream stream = target.startWrite();
        try {
            stream.write(value.toString().getBytes(StandardCharsets.UTF_8));
            stream.getFD().sync();
        } catch (Exception error) {
            target.failWrite(stream);
            throw error;
        }
        target.finishWrite(stream);
        // AtomicFile logs a failed final rename without throwing on some Android releases.
        if (!value.toString().equals(readObject(target).toString())) {
            throw new java.io.IOException("작업 기록을 저장하지 못했어요.");
        }
    }

    List<JSONObject> jobs() throws Exception {
        List<JSONObject> jobs = new ArrayList<>();
        Map<String, List<File>> groups = recordFiles();
        cleanupDeleted(groups);
        for (String id : groups.keySet()) {
            if (marker(id).exists() || !file(id).getBaseFile().exists()) continue;
            JSONObject job = read(id);
            if (job.getJSONArray("changes").length() > 0 || job.has("pending")) jobs.add(job);
        }
        jobs.sort((a,b) -> Long.compare(b.optLong("date"), a.optLong("date")));
        return jobs;
    }

    private File marker(String id) { return new File(directory, id + ".deleted"); }

    private Map<String, List<File>> recordFiles() throws java.io.IOException {
        Map<String, List<File>> groups = new HashMap<>();
        if (!directory.exists()) return groups;
        File[] children = directory.listFiles();
        if (children == null) throw new java.io.IOException("작업 기록을 읽을 수 없어요.");
        for (File child : children) {
            var match = RECORD_FILE.matcher(child.getName());
            if (match.matches() && child.isFile()) groups.computeIfAbsent(match.group(1), key -> new ArrayList<>()).add(child);
        }
        return groups;
    }

    static final class Deletion {
        int deleted;
        int failed;
        boolean cleanupPending;
    }

    Deletion delete(String id, boolean all) throws Exception {
        if (!all) metadataFile(id); // Validate the ID before building a path.
        Map<String, List<File>> groups = recordFiles();
        Deletion result = new Deletion();
        for (String key : all ? groups.keySet() : Collections.singleton(id)) {
            File metadata = metadataFile(key);
            File deleted = marker(key);
            if (deleted.exists()) continue;
            // Removing metadata from the active namespace first makes deletion restartable.
            File backup = new File(metadata.getPath() + ".bak");
            File source = metadata.exists() ? metadata : backup;
            if (!source.exists()) continue;
            if (source.renameTo(deleted)) result.deleted++;
            else result.failed++;
        }
        result.cleanupPending = !cleanupDeleted(groups);
        return result;
    }

    private boolean cleanupDeleted(Map<String, List<File>> groups) {
        boolean complete = true;
        for (Map.Entry<String, List<File>> group : groups.entrySet()) {
            File deleted = marker(group.getKey());
            if (!deleted.exists()) continue;
            boolean removed = true;
            for (File item : group.getValue()) {
                if (!item.equals(deleted) && item.exists() && !item.delete()) removed = false;
            }
            if (!removed || !deleted.delete()) complete = false;
        }
        return complete;
    }
}
