package app.candidatures.scrape;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import app.candidatures.common.Json;

/** Historique des recherches d'offres (table search_runs). On garde les {@value #KEEP} dernières par utilisateur. */
@Repository
public class SearchHistory {

    private static final int KEEP = 100;
    private static final String TS = "YYYY-MM-DD HH24:MI:SS";

    private final JdbcClient db;
    private final Json json;

    public SearchHistory(JdbcClient db, Json json) {
        this.db = db;
        this.json = json;
    }

    /** Recherches restées « en cours » lors d'un arrêt du serveur : elles ne reprendront pas. */
    @EventListener(ApplicationReadyEvent.class)
    void markInterrupted() {
        db.sql("UPDATE search_runs SET status = 'interrupted', finished_at = LOCALTIMESTAMP WHERE status = 'running'").update();
    }

    public long start(long userId, Map<String, Object> params, int steps) {
        long id = db.sql("INSERT INTO search_runs (user_id, params, steps) VALUES (?, ?, ?) RETURNING id")
                .params(userId, json.write(params), steps).query(Long.class).single();
        db.sql("""
                DELETE FROM search_runs WHERE user_id = ? AND id NOT IN
                    (SELECT id FROM search_runs WHERE user_id = ? ORDER BY started_at DESC, id DESC LIMIT ?)""")
                .params(userId, userId, KEEP).update();
        return id;
    }

    /** Compteurs mis à jour au fil de la recherche (l'historique reste juste même si le serveur s'arrête). */
    public void progress(long id, int found, int added, int excluded, int errors) {
        db.sql("UPDATE search_runs SET found = ?, added = ?, excluded = ?, errors = ? WHERE id = ?")
                .params(found, added, excluded, errors, id).update();
    }

    public void finish(long id, boolean stopped) {
        db.sql("UPDATE search_runs SET status = ?, finished_at = LOCALTIMESTAMP WHERE id = ?").params(stopped ? "stopped" : "done", id).update();
    }

    public List<Map<String, Object>> list(long userId) {
        return db.sql("SELECT id, to_char(started_at, '" + TS + "') AS started_at, to_char(finished_at, '" + TS + "') AS finished_at, "
                + "status, params, steps, found, added, excluded, errors FROM search_runs WHERE user_id = ? ORDER BY started_at DESC, id DESC")
                .param(userId).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("started_at", rs.getString("started_at"));
                    m.put("finished_at", rs.getString("finished_at"));
                    m.put("status", rs.getString("status"));
                    m.put("params", json.map(rs.getString("params")));
                    for (String key : List.of("steps", "found", "added", "excluded", "errors")) {
                        m.put(key, rs.getInt(key));
                    }
                    return m;
                }).list();
    }

    public void delete(long userId, long id) {
        db.sql("DELETE FROM search_runs WHERE user_id = ? AND id = ? AND status <> 'running'").params(userId, id).update();
    }

    public void clear(long userId) {
        db.sql("DELETE FROM search_runs WHERE user_id = ? AND status <> 'running'").param(userId).update();
    }
}
