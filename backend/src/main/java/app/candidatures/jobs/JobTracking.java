package app.candidatures.jobs;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import app.candidatures.common.ApiException;

/**
 * Suivi des candidatures : changement de colonne (noté au journal, avec date de candidature et relance selon le
 * type de la colonne), et journal de chaque offre (changements de colonne, notes datées, relances faites).
 */
@Service
public class JobTracking {

    /** Délai avant la relance proposée après l'envoi d'une candidature, ou après une relance. */
    public static final int FOLLOW_UP_DAYS = 7;
    private static final int MAX_NOTE = 5_000;
    private static final String TS = "YYYY-MM-DD HH24:MI:SS";

    private final JdbcClient db;
    private final BoardColumns columns;

    public JobTracking(JdbcClient db, BoardColumns columns) {
        this.db = db;
        this.columns = columns;
    }

    /**
     * Range des offres dans une colonne. Colonne « candidature envoyée » : date de candidature (si absente) et
     * relance dans {@value #FOLLOW_UP_DAYS} jours (si aucune n'est prévue). Colonne « terminée » : plus de relance.
     * {@code log} : noter le changement dans le journal. Retourne le nombre d'offres déplacées.
     */
    @Transactional
    public int moveTo(long userId, List<Long> ids, String status, boolean log) {
        String kind = columns.kind(userId, status);
        if (log) {
            db.sql("INSERT INTO job_events (job_id, user_id, kind, from_status, to_status) "
                    + "SELECT id, user_id, 'status', status, :to FROM jobs WHERE user_id = :user AND id IN (:ids) AND status <> :to")
                    .param("to", status).param("user", userId).param("ids", ids).update();
        }
        return db.sql("""
                UPDATE jobs SET status = :to, updated_at = LOCALTIMESTAMP,
                    applied_at = CASE WHEN :applied THEN COALESCE(applied_at, CURRENT_DATE) ELSE applied_at END,
                    follow_up_at = CASE WHEN :applied AND follow_up_at IS NULL THEN CURRENT_DATE + :days
                                        WHEN :closed THEN NULL ELSE follow_up_at END
                WHERE user_id = :user AND id IN (:ids) AND status <> :to""")
                .param("to", status).param("applied", BoardColumns.APPLIED.equals(kind)).param("closed", BoardColumns.CLOSED.equals(kind))
                .param("days", FOLLOW_UP_DAYS).param("user", userId).param("ids", ids).update();
    }

    public List<Map<String, Object>> events(long userId, long jobId) {
        owned(userId, jobId);
        return db.sql("SELECT id, to_char(at, '" + TS + "') AS at, kind, text, from_status, to_status FROM job_events "
                + "WHERE user_id = ? AND job_id = ? ORDER BY at, id").params(userId, jobId).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getLong("id"));
                    m.put("at", rs.getString("at"));
                    m.put("kind", rs.getString("kind"));
                    m.put("text", rs.getString("text"));
                    m.put("from_status", rs.getString("from_status"));
                    m.put("to_status", rs.getString("to_status"));
                    return m;
                }).list();
    }

    /** Note du journal, datée du jour (à l'heure actuelle) ou d'un autre jour (à midi). */
    public void addNote(long userId, long jobId, String text, LocalDate day) {
        owned(userId, jobId);
        String t = text == null ? "" : text.strip();
        if (t.isEmpty()) {
            throw ApiException.badRequest("La note est vide.");
        }
        if (t.length() > MAX_NOTE) {
            throw ApiException.badRequest("Note trop longue (" + MAX_NOTE + " caractères maximum).");
        }
        LocalDateTime at = day == null || day.equals(LocalDate.now()) ? LocalDateTime.now() : day.atTime(LocalTime.NOON);
        db.sql("INSERT INTO job_events (job_id, user_id, at, kind, text) VALUES (?, ?, ?, 'note', ?)").params(jobId, userId, at, t).update();
    }

    /** Relance faite aujourd'hui : notée au journal, la suivante est proposée dans {@value #FOLLOW_UP_DAYS} jours. */
    @Transactional
    public void followUpDone(long userId, long jobId) {
        owned(userId, jobId);
        db.sql("INSERT INTO job_events (job_id, user_id, kind, text) VALUES (?, ?, 'follow_up', 'Relance envoyée')").params(jobId, userId).update();
        db.sql("UPDATE jobs SET follow_up_at = CURRENT_DATE + ?, updated_at = LOCALTIMESTAMP WHERE user_id = ? AND id = ?")
                .params(FOLLOW_UP_DAYS, userId, jobId).update();
    }

    /** Seules les entrées écrites par l'utilisateur (notes, relances) se suppriment ; les changements de colonne restent. */
    public void deleteEvent(long userId, long jobId, long eventId) {
        db.sql("DELETE FROM job_events WHERE user_id = ? AND job_id = ? AND id = ? AND kind IN ('note', 'follow_up')")
                .params(userId, jobId, eventId).update();
    }

    /** Journal complet du compte, pour la sauvegarde. */
    public List<Map<String, Object>> allEvents(long userId) {
        return db.sql("SELECT job_id, to_char(at, '" + TS + "') AS at, kind, text, from_status, to_status FROM job_events "
                + "WHERE user_id = ? ORDER BY job_id, at, id").param(userId).query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("job_id", rs.getLong("job_id"));
                    m.put("at", rs.getString("at"));
                    m.put("kind", rs.getString("kind"));
                    m.put("text", rs.getString("text"));
                    m.put("from_status", rs.getString("from_status"));
                    m.put("to_status", rs.getString("to_status"));
                    return m;
                }).list();
    }

    /** Import d'une sauvegarde : entrée de journal d'une offre importée. */
    public void restoreEvent(long userId, long jobId, String at, String kind, String text, String from, String to) {
        if (!List.of("status", "note", "follow_up").contains(kind)) {
            return;
        }
        db.sql("INSERT INTO job_events (job_id, user_id, at, kind, text, from_status, to_status) "
                + "VALUES (?, ?, COALESCE(?::timestamp, LOCALTIMESTAMP), ?, ?, ?, ?)")
                .params(jobId, userId, at, kind, text == null ? "" : text, from, to).update();
    }

    private void owned(long userId, long jobId) {
        if (db.sql("SELECT COUNT(*) FROM jobs WHERE user_id = ? AND id = ?").params(userId, jobId).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }
}
