package app.numberly.mobile;
import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;

public class RenameBatchTest {
    static class FakeStore implements RenameBatch.Store {
        List<RenameBatch.Document> documents=new ArrayList<>();
        int scans=0,writes=0,failAt=-1;
        public List<RenameBatch.Document> list() { scans++; return new ArrayList<>(documents); }
        public RenameBatch.Document rename(RenameBatch.Document source,String name) throws Exception {
            if(writes==failAt)throw new Exception("read only");
            RenameBatch.Document d=new RenameBatch.Document(source.id+"-new",name,source.directory,true,source.size);
            documents.remove(source);documents.add(d);writes++;return d;
        }
        List<RenameBatch.Item> populate(int count) {
            List<RenameBatch.Item> items=new ArrayList<>();
            for(int i=0;i<count;i++) {
                String id="file"+i,name=id+".jpg";
                documents.add(new RenameBatch.Document(id,name,false,true,4));
                items.add(new RenameBatch.Item(id,name,String.format(Locale.ROOT,"%06d.jpg",i)));
            }
            return items;
        }
    }
    @Test public void thousandFilesOnlyScanDirectoryTwice() throws Exception {
        FakeStore store=new FakeStore();List<RenameBatch.Item> items=store.populate(1000);
        RenameBatch.Result result=RenameBatch.run(store,items,(done,total)->{});
        assertEquals(2,store.scans);assertEquals(1000,store.writes);assertEquals(1000,result.changes.size());assertEquals("",result.error);
    }
    @Test public void conflictsDetectedBeforeAnyWrite() throws Exception {
        FakeStore store=new FakeStore();List<RenameBatch.Item> items=store.populate(2);
        items.set(1,new RenameBatch.Item("file1","file1.jpg","000000.jpg"));
        try { RenameBatch.run(store,items,(done,total)->{});fail(); } catch(Exception expected) { assertEquals(0,store.writes); }
    }
    @Test public void partialFailureReportsChangesAndStops() throws Exception {
        FakeStore store=new FakeStore();List<RenameBatch.Item> items=store.populate(4);store.failAt=2;
        RenameBatch.Result result=RenameBatch.run(store,items,(done,total)->{});
        assertEquals(2,result.changes.size());assertEquals(2,store.writes);assertEquals(2,store.scans);assertEquals("read only",result.error);
    }
    @Test public void staleOrUnknownItemNeverMutates() throws Exception {
        FakeStore store=new FakeStore();store.populate(1);
        try { RenameBatch.run(store,List.of(new RenameBatch.Item("file0","old.jpg","001.jpg")),(done,total)->{});fail(); }
        catch(Exception expected) { assertEquals(0,store.writes); }
    }
    @Test public void preservesExtensionAndRejectsReadOnly() throws Exception {
        FakeStore store=new FakeStore();store.populate(1);
        try { RenameBatch.run(store,List.of(new RenameBatch.Item("file0","file0.jpg","001.png")),(done,total)->{});fail(); }
        catch(Exception expected) { assertEquals(0,store.writes); }
        store.documents.set(0,new RenameBatch.Document("file0","file0.jpg",false,false,4));
        try { RenameBatch.run(store,List.of(new RenameBatch.Item("file0","file0.jpg","001.jpg")),(done,total)->{});fail(); }
        catch(Exception expected) { assertEquals(0,store.writes); }
    }
}
