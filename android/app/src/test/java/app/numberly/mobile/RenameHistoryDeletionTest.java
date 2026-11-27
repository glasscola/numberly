package app.numberly.mobile;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.util.UUID;

import static org.junit.Assert.*;

public class RenameHistoryDeletionTest {
    @Rule public TemporaryFolder sandbox = new TemporaryFolder();

    @Test public void deletingOneJobKeepsOtherJobsAndOriginalFiles() throws Exception {
        File records = sandbox.newFolder("rename-history");
        String first = UUID.randomUUID().toString(), second = UUID.randomUUID().toString();
        File metadata = create(records, first + ".json");
        File entry = create(records, first + ".0.entry");
        File backup = create(records, first + ".0.entry.bak");
        File other = create(records, second + ".json");
        File original = sandbox.newFile("001234.jpg");
        RenameHistory.Deletion result = new RenameHistory(sandbox.getRoot()).delete(first, false);
        assertEquals(1, result.deleted);
        assertFalse(result.cleanupPending);
        assertFalse(metadata.exists());
        assertFalse(entry.exists());
        assertFalse(backup.exists());
        assertTrue(other.exists());
        assertTrue(original.exists());
    }

    @Test public void clearingHistorySweepsInterruptedDeletionAndKeepsUnrelatedFiles() throws Exception {
        File records = sandbox.newFolder("rename-history");
        String live = UUID.randomUUID().toString(), interrupted = UUID.randomUUID().toString();
        create(records, live + ".json");
        create(records, live + ".0.entry");
        create(records, interrupted + ".deleted");
        create(records, interrupted + ".0.entry.new");
        File unrelated = create(records, "settings.json");
        RenameHistory history = new RenameHistory(sandbox.getRoot());
        RenameHistory.Deletion result = history.delete(null, true);
        assertEquals(1, result.deleted);
        assertFalse(result.cleanupPending);
        assertArrayEquals(new String[]{unrelated.getName()}, records.list());
        assertEquals(0, history.delete(null, true).deleted);
    }

    private static File create(File directory, String name) throws Exception {
        File file = new File(directory, name);
        assertTrue(file.createNewFile());
        return file;
    }
}
