package app.candidatures.auth;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

/**
 * Freine les essais de mot de passe et de code de double authentification, à trois niveaux :
 * - par couple adresse / identifiant : après 8 échecs, 5 minutes d'attente (cas d'un seul attaquant) ;
 * - par compte, quelle que soit l'adresse : au-delà de 10 échecs, une attente qui double à chaque échec
 *   (30 s, 1 min, 2 min… jusqu'à 15 min). Un attaquant qui change d'adresse à chaque essai, ou qui falsifie
 *   l'en-tête d'adresse derrière un proxy mal réglé, ne peut donc pas essayer plus de quelques mots de passe par heure ;
 * - par compte pour le code à 6 chiffres : au-delà de 5 codes faux, attente doublée à chaque échec jusqu'à 1 heure.
 *   Deviner un code (1 chance sur un million à chaque essai) devient hors de portée.
 * Un essai refusé pendant l'attente ne compte pas comme un échec : il n'allonge pas l'attente du vrai propriétaire.
 */
@Component
class LoginThrottle {

    /** Après `free` échecs, attente `base`, doublée à chaque échec suivant, plafonnée à `max` ; oubli après `forget` sans échec. */
    private record Policy(int free, Duration base, Duration max, Duration forget) {
        Duration delay(int failures) {
            int extra = Math.min(30, failures - free);
            Duration d = base.multipliedBy(1L << extra);
            return d.compareTo(max) > 0 ? max : d;
        }
    }

    private record Entry(int failures, Instant last) {}

    private static final class Counters {
        private static final int CLEANUP_SIZE = 10_000;
        private final Policy policy;
        private final Map<String, Entry> entries = new ConcurrentHashMap<>();

        Counters(Policy policy) {
            this.policy = policy;
        }

        boolean blocked(String key) {
            Entry e = entries.get(key);
            if (e == null) {
                return false;
            }
            Instant now = Instant.now();
            if (e.last().plus(policy.forget()).isBefore(now)) {
                entries.remove(key, e);
                return false;
            }
            return e.failures() >= policy.free() && now.isBefore(e.last().plus(policy.delay(e.failures())));
        }

        void failed(String key) {
            if (entries.size() > CLEANUP_SIZE) {
                Instant limit = Instant.now().minus(policy.forget());
                entries.values().removeIf(e -> e.last().isBefore(limit));
            }
            entries.merge(key, new Entry(1, Instant.now()), (old, one) -> new Entry(old.failures() + 1, Instant.now()));
        }

        void reset(String key) {
            entries.remove(key);
        }
    }

    private final Counters clients = new Counters(
            new Policy(8, Duration.ofMinutes(5), Duration.ofMinutes(5), Duration.ofMinutes(5)));
    private final Counters accounts = new Counters(
            new Policy(10, Duration.ofSeconds(30), Duration.ofMinutes(15), Duration.ofHours(1)));
    private final Counters codes = new Counters(
            new Policy(5, Duration.ofMinutes(1), Duration.ofHours(1), Duration.ofHours(24)));

    /** `client` = adresse + identifiant, `account` = identifiant seul (en minuscules). */
    boolean blocked(String client, String account) {
        return clients.blocked(client) || accounts.blocked(account);
    }

    void failed(String client, String account) {
        clients.failed(client);
        accounts.failed(account);
    }

    void succeeded(String client, String account, long userId) {
        clients.reset(client);
        accounts.reset(account);
        codes.reset(Long.toString(userId));
    }

    /** Trop de codes de double authentification faux pour ce compte : il faut attendre. */
    boolean codeBlocked(long userId) {
        return codes.blocked(Long.toString(userId));
    }

    void codeFailed(long userId) {
        codes.failed(Long.toString(userId));
    }

    void codeAccepted(long userId) {
        codes.reset(Long.toString(userId));
    }
}
