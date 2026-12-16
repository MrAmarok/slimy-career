package app.candidatures.jobs;

import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import app.candidatures.common.ApiException;

/**
 * Colonnes du tableau de chaque utilisateur. La colonne « À trier » ({@link #INBOX}) ne peut pas être supprimée :
 * les offres trouvées par la recherche y arrivent, et celles d'une colonne supprimée peuvent y être rangées.
 */
@Service
public class BoardColumns {

    public static final String INBOX = "a_trier";
    private static final int MAX_LABEL = 40;
    private static final int MAX_COLUMNS = 30;
    private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");
    /** couleurs proposées aux nouvelles colonnes, à tour de rôle */
    private static final List<String> PALETTE = List.of("#3b82f6", "#8b5cf6", "#f59e0b", "#10b981", "#ef4444", "#ec4899", "#14b8a6", "#6366f1");

    /** Rôle d'une colonne dans le suivi des candidatures (voir V5__suivi_candidatures.sql). */
    public static final String NORMAL = "normal", APPLIED = "applied", CLOSED = "closed";
    private static final Set<String> KINDS = Set.of(NORMAL, APPLIED, CLOSED);

    public record Column(String key, String label, String color, String kind) {}

    static final List<Column> DEFAULTS = List.of(
            new Column(INBOX, "À trier", "#9ca3af", NORMAL), new Column("interesse", "Intéressé", "#3b82f6", NORMAL),
            new Column("postule", "Postulé", "#8b5cf6", APPLIED), new Column("en_attente", "En attente", "#f59e0b", NORMAL),
            new Column("entretien", "Entretien", "#10b981", NORMAL), new Column("refuse", "Refusé", "#ef4444", CLOSED),
            new Column("pas_interesse", "Pas intéressé", "#d1d5db", CLOSED));

    private final JdbcClient db;

    public BoardColumns(JdbcClient db) {
        this.db = db;
    }

    /** Colonnes dans l'ordre d'affichage ; un compte qui n'en a pas encore reçoit celles par défaut. */
    public List<Column> list(long userId) {
        List<Column> cols = query(userId);
        if (cols.isEmpty()) {
            for (int i = 0; i < DEFAULTS.size(); i++) {
                Column c = DEFAULTS.get(i);
                insert(userId, c.key(), c.label(), c.color(), c.kind(), i);
            }
            cols = query(userId);
        }
        return cols;
    }

    public boolean exists(long userId, Object key) {
        return key instanceof String s && list(userId).stream().anyMatch(c -> c.key().equals(s));
    }

    /** Type de la colonne (normal si elle n'existe pas). */
    public String kind(long userId, String key) {
        return find(userId, key).map(Column::kind).orElse(NORMAL);
    }

    public String label(long userId, String key) {
        return find(userId, key).map(Column::label).orElse(key);
    }

    @Transactional
    public Column create(long userId, Object label, Object color) {
        List<Column> cols = list(userId);
        if (cols.size() >= MAX_COLUMNS) {
            throw ApiException.badRequest("Pas plus de " + MAX_COLUMNS + " colonnes.");
        }
        String name = checkLabel(userId, label, null);
        String c = color == null || "".equals(color) ? PALETTE.get(cols.size() % PALETTE.size()) : checkColor(color);
        String key = "c_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        insert(userId, key, name, c, NORMAL, cols.size());
        return new Column(key, name, c, NORMAL);
    }

    /** Ajoute une colonne venue d'une sauvegarde si elle n'existe pas (même clé), sans contrôle de nom en double. */
    @Transactional
    public void restore(long userId, Object key, Object label, Object color, Object kind) {
        if (!(key instanceof String k) || k.isBlank() || k.length() > 40 || exists(userId, k)) {
            return;
        }
        String name = label instanceof String s && !s.isBlank() ? s.strip() : k;
        String c = color instanceof String s && COLOR.matcher(s).matches() ? s : PALETTE.get(0);
        String t = kind instanceof String s && KINDS.contains(s) ? s : NORMAL;
        insert(userId, k, name.length() > MAX_LABEL ? name.substring(0, MAX_LABEL) : name, c, t, list(userId).size());
    }

    @Transactional
    public Column update(long userId, String key, Object label, Object color, Object kind) {
        Column col = find(userId, key).orElseThrow(ApiException::notFound);
        String name = label == null ? col.label() : checkLabel(userId, label, key);
        String c = color == null ? col.color() : checkColor(color);
        if (kind != null && !(kind instanceof String k && KINDS.contains(k))) {
            throw ApiException.badRequest("Type de colonne inconnu.");
        }
        String t = kind == null ? col.kind() : (String) kind;
        if (INBOX.equals(key) && !NORMAL.equals(t)) {
            throw ApiException.badRequest("La colonne des nouvelles offres reste une colonne normale.");
        }
        db.sql("UPDATE board_columns SET label = ?, color = ?, kind = ? WHERE user_id = ? AND status = ?").params(name, c, t, userId, key).update();
        return new Column(key, name, c, t);
    }

    /**
     * Supprime une colonne. Ses offres vont dans {@code moveTo} (par défaut « À trier »), ou sont supprimées si
     * {@code moveTo} vaut « delete ». Retourne le nombre d'offres déplacées ou supprimées.
     */
    @Transactional
    public int delete(long userId, String key, String moveTo) {
        if (INBOX.equals(key)) {
            throw ApiException.badRequest("Cette colonne ne peut pas être supprimée : les nouvelles offres y arrivent.");
        }
        find(userId, key).orElseThrow(ApiException::notFound);
        String target = moveTo == null || moveTo.isEmpty() ? INBOX : moveTo;
        int touched;
        if ("delete".equals(target)) {
            touched = db.sql("DELETE FROM jobs WHERE user_id = ? AND status = ?").params(userId, key).update();
        } else {
            if (target.equals(key) || !exists(userId, target)) {
                throw ApiException.badRequest("Colonne de destination inconnue.");
            }
            // le déplacement est noté dans le journal de chaque offre
            db.sql("INSERT INTO job_events (job_id, user_id, kind, text, from_status, to_status) "
                    + "SELECT id, user_id, 'status', ?, status, ? FROM jobs WHERE user_id = ? AND status = ?")
                    .params("Colonne « " + label(userId, key) + " » supprimée", target, userId, key).update();
            touched = db.sql("UPDATE jobs SET status = ?, updated_at = LOCALTIMESTAMP WHERE user_id = ? AND status = ?")
                    .params(target, userId, key).update();
        }
        db.sql("DELETE FROM board_columns WHERE user_id = ? AND status = ?").params(userId, key).update();
        renumber(userId, query(userId).stream().map(Column::key).toList());
        return touched;
    }

    /** Nouvel ordre : la liste doit contenir chaque colonne une fois. */
    @Transactional
    public void reorder(long userId, List<String> keys) {
        List<Column> cols = list(userId);
        Set<String> known = new HashSet<>(cols.stream().map(Column::key).toList());
        if (keys.size() != cols.size() || !known.equals(new HashSet<>(keys))) {
            throw ApiException.badRequest("L'ordre doit contenir chaque colonne une seule fois.");
        }
        renumber(userId, keys);
    }

    private void renumber(long userId, List<String> keys) {
        for (int i = 0; i < keys.size(); i++) {
            db.sql("UPDATE board_columns SET position = ? WHERE user_id = ? AND status = ?").params(i, userId, keys.get(i)).update();
        }
    }

    private Optional<Column> find(long userId, String key) {
        return list(userId).stream().filter(c -> c.key().equals(key)).findFirst();
    }

    private List<Column> query(long userId) {
        return db.sql("SELECT status, label, color, kind FROM board_columns WHERE user_id = ? ORDER BY position, label")
                .param(userId).query((rs, n) -> new Column(rs.getString("status"), rs.getString("label"), rs.getString("color"), rs.getString("kind"))).list();
    }

    private void insert(long userId, String key, String label, String color, String kind, int position) {
        db.sql("INSERT INTO board_columns (user_id, status, label, color, kind, position) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
                .params(userId, key, label, color, kind, position).update();
    }

    private String checkLabel(long userId, Object label, String self) {
        String name = label == null ? "" : label.toString().strip();
        if (name.isEmpty()) {
            throw ApiException.badRequest("Le nom de la colonne est obligatoire.");
        }
        if (name.length() > MAX_LABEL) {
            throw ApiException.badRequest("Nom de colonne trop long (" + MAX_LABEL + " caractères maximum).");
        }
        String lower = name.toLowerCase(Locale.ROOT);
        if (list(userId).stream().anyMatch(c -> !c.key().equals(self) && c.label().toLowerCase(Locale.ROOT).equals(lower))) {
            throw ApiException.conflict("Une colonne porte déjà ce nom.");
        }
        return name;
    }

    private static String checkColor(Object color) {
        if (!(color instanceof String s) || !COLOR.matcher(s).matches()) {
            throw ApiException.badRequest("Couleur invalide (format #rrggbb attendu).");
        }
        return s.toLowerCase(Locale.ROOT);
    }
}
