package app.candidatures.jobs;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import app.candidatures.common.ApiException;
import app.candidatures.common.Values;

/** Tâches (« à faire ») et rendez-vous de l'utilisateur, éventuellement rattachés à une offre. */
@Service
public class Tasks {

    public static final Set<String> KINDS = Set.of("task", "meeting");
    private static final int MAX_TITLE = 300;
    /** Tâches terminées renvoyées avec les autres, pour pouvoir les décocher. */
    private static final int DONE_KEPT_DAYS = 7;
    private static final String SELECT = """
            SELECT id, job_id, kind, title, to_char(due_date, 'YYYY-MM-DD') AS due_date, due_time,
                   to_char(done_at, 'YYYY-MM-DD HH24:MI:SS') AS done_at, to_char(created_at, 'YYYY-MM-DD HH24:MI:SS') AS created_at
            FROM tasks""";

    private final JdbcClient db;

    public Tasks(JdbcClient db) {
        this.db = db;
    }

    /** Tâches ouvertes, et celles terminées ces derniers jours. */
    public List<Map<String, Object>> list(long userId) {
        return db.sql(SELECT + " WHERE user_id = ? AND (done_at IS NULL OR done_at > LOCALTIMESTAMP - make_interval(days => ?))"
                + " ORDER BY due_date NULLS LAST, due_time NULLS LAST, id")
                .param(userId).param(DONE_KEPT_DAYS).query(Tasks::row).list();
    }

    public List<Map<String, Object>> all(long userId) {
        return db.sql(SELECT + " WHERE user_id = ? ORDER BY id").param(userId).query(Tasks::row).list();
    }

    public Map<String, Object> create(long userId, Map<String, Object> data) {
        Fields f = fields(userId, data, true);
        long id = db.sql("INSERT INTO tasks (user_id, job_id, kind, title, due_date, due_time) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
                .param(userId).param(f.jobId).param(f.kind).param(f.title).param(f.dueDate).param(f.dueTime).query(Long.class).single();
        return find(userId, id);
    }

    public Map<String, Object> update(long userId, long id, Map<String, Object> data) {
        find(userId, id);
        Fields f = fields(userId, data, false);
        Map<String, Object> set = new LinkedHashMap<>();
        if (data.containsKey("title")) set.put("title", f.title);
        if (data.containsKey("kind")) set.put("kind", f.kind);
        if (data.containsKey("job_id")) set.put("job_id", f.jobId);
        if (data.containsKey("due_date")) set.put("due_date", f.dueDate);
        if (data.containsKey("due_time")) set.put("due_time", f.dueTime);
        for (Map.Entry<String, Object> e : set.entrySet()) {
            db.sql("UPDATE tasks SET " + e.getKey() + " = ? WHERE id = ? AND user_id = ?").param(e.getValue()).param(id).param(userId).update();
        }
        if (data.containsKey("done")) {
            db.sql("UPDATE tasks SET done_at = CASE WHEN ? THEN COALESCE(done_at, LOCALTIMESTAMP) ELSE NULL END WHERE id = ? AND user_id = ?")
                    .param(Values.truthy(data.get("done"))).param(id).param(userId).update();
        }
        return find(userId, id);
    }

    public void delete(long userId, long id) {
        if (db.sql("DELETE FROM tasks WHERE id = ? AND user_id = ?").param(id).param(userId).update() == 0) {
            throw ApiException.notFound();
        }
    }

    /** Import d'une sauvegarde : valeurs déjà nettoyées par l'appelant. */
    public void restore(long userId, Long jobId, String kind, String title, String dueDate, String dueTime, String doneAt) {
        db.sql("INSERT INTO tasks (user_id, job_id, kind, title, due_date, due_time, done_at) VALUES (?, ?, ?, ?, ?::date, ?, ?::timestamp)")
                .param(userId).param(jobId).param(KINDS.contains(kind) ? kind : "task").param(title).param(dueDate).param(dueTime).param(doneAt).update();
    }

    private Map<String, Object> find(long userId, long id) {
        return db.sql(SELECT + " WHERE id = ? AND user_id = ?").param(id).param(userId).query(Tasks::row).optional()
                .orElseThrow(ApiException::notFound);
    }

    private record Fields(String title, String kind, Long jobId, LocalDate dueDate, String dueTime) {}

    private Fields fields(long userId, Map<String, Object> data, boolean creating) {
        String title = Values.trimmed(data.get("title"));
        if ((creating || data.containsKey("title")) && title.isEmpty()) {
            throw ApiException.badRequest("Donne un titre à la tâche.");
        }
        if (title.length() > MAX_TITLE) {
            throw ApiException.badRequest("Titre trop long (" + MAX_TITLE + " caractères au plus).");
        }
        String kind = Values.trimmed(data.get("kind"));
        if (kind.isEmpty()) kind = "task";
        if (!KINDS.contains(kind)) {
            throw ApiException.badRequest("Type de tâche inconnu.");
        }
        Long jobId = Values.asLong(data.get("job_id"));
        if (jobId != null && db.sql("SELECT count(*) FROM jobs WHERE id = ? AND user_id = ?").param(jobId).param(userId).query(Long.class).single() == 0) {
            throw ApiException.badRequest("Offre introuvable.");
        }
        LocalDate dueDate = null;
        String d = Values.trimmed(data.get("due_date"));
        if (!d.isEmpty()) {
            try {
                dueDate = LocalDate.parse(d);
            } catch (DateTimeParseException e) {
                throw ApiException.badRequest("Date invalide (AAAA-MM-JJ attendu).");
            }
        }
        String dueTime = Values.trimmed(data.get("due_time"));
        if (dueTime.isEmpty()) {
            dueTime = null;
        } else if (!dueTime.matches("([01]\\d|2[0-3]):[0-5]\\d")) {
            throw ApiException.badRequest("Heure invalide (HH:MM attendu).");
        }
        return new Fields(title, kind, jobId, dueDate, dueTime);
    }

    private static Map<String, Object> row(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", rs.getLong("id"));
        long job = rs.getLong("job_id");
        m.put("job_id", rs.wasNull() ? null : job);
        m.put("kind", rs.getString("kind"));
        m.put("title", rs.getString("title"));
        m.put("due_date", rs.getString("due_date"));
        m.put("due_time", rs.getString("due_time"));
        m.put("done_at", rs.getString("done_at"));
        m.put("created_at", rs.getString("created_at"));
        return m;
    }
}
