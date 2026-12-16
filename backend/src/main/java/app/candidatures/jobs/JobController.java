package app.candidatures.jobs;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import app.candidatures.auth.AppUser;
import app.candidatures.common.ApiException;
import app.candidatures.common.Json;
import app.candidatures.common.Values;
import app.candidatures.jobs.JobService.Detectors;
import app.candidatures.settings.SettingsService;

@RestController
@RequestMapping("/api")
public class JobController {

    private static final Pattern HAS_SCHEME = Pattern.compile("^[a-z][a-z0-9+.-]*:.*", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final int MAX_DESCRIPTION = 100_000;
    private static final int MAX_NOTES = 20_000;
    private static final int MAX_FIELD = 500;
    private static final int MAX_LINK = 2_000;
    private static final Comparator<String> IGNORE_CASE = Comparator.comparing(s -> s.toLowerCase(Locale.ROOT));

    private final JobRepository jobs;
    private final JobService service;
    private final SettingsService settings;
    private final BoardColumns columns;
    private final JobTracking tracking;
    private final Json json;

    JobController(JobRepository jobs, JobService service, SettingsService settings, BoardColumns columns, JobTracking tracking, Json json) {
        this.jobs = jobs;
        this.service = service;
        this.settings = settings;
        this.columns = columns;
        this.tracking = tracking;
        this.json = json;
    }

    /** Valeurs présentes dans les offres de l'utilisateur, pour remplir les filtres. */
    @GetMapping("/meta")
    @SuppressWarnings("unchecked")
    Map<String, Object> meta(@AuthenticationPrincipal AppUser user) {
        TreeSet<String> tags = new TreeSet<>();
        TreeSet<String> skills = new TreeSet<>(IGNORE_CASE.thenComparing(Comparator.naturalOrder()));
        TreeSet<String> sources = new TreeSet<>();
        TreeSet<String> cities = new TreeSet<>(IGNORE_CASE.thenComparing(Comparator.naturalOrder()));
        TreeSet<String> countries = new TreeSet<>();
        TreeSet<String> zones = new TreeSet<>(IGNORE_CASE.thenComparing(Comparator.naturalOrder()));
        for (Map<String, Object> job : jobs.findAll(user.id())) {
            tags.addAll((List<String>) job.get("tags"));
            skills.addAll((List<String>) job.get("skills"));
            zones.addAll((List<String>) job.get("zones"));
            String source = (String) job.get("source");
            if (source != null && !source.isEmpty()) {
                sources.add(source.split(" ", -1)[0]);
            }
            if (job.get("city") != null) {
                cities.add((String) job.get("city"));
            }
            String country = (String) job.get("country");
            if (country != null && !country.isEmpty()) {
                countries.add(country);
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("statuses", columns.list(user.id()));
        out.put("tags", tags);
        out.put("skills", skills);
        out.put("sources", sources);
        out.put("cities", cities);
        out.put("countries", countries);
        out.put("zones", zones);
        out.put("categories", new ArrayList<>(SettingsService.categories(settings.load(user.id())).keySet()));
        return out;
    }

    @GetMapping("/jobs")
    List<Map<String, Object>> list(@AuthenticationPrincipal AppUser user) {
        return jobs.findAll(user.id());
    }

    /**
     * Offre ajoutée à la main (trouvée ailleurs, candidature spontanée, bouche-à-oreille…).
     * Compétences, catégories et pays sont détectés comme pour les offres trouvées par la recherche.
     */
    @PostMapping("/jobs")
    ResponseEntity<Map<String, Object>> create(@AuthenticationPrincipal AppUser user, @RequestBody Map<String, Object> data) {
        String title = Values.trimmed(data.get("title"));
        if (title.isEmpty()) {
            throw ApiException.badRequest("Le titre du poste est obligatoire.");
        }
        Object status = data.get("status") == null || "".equals(data.get("status")) ? BoardColumns.INBOX : data.get("status");
        if (!columns.exists(user.id(), status)) {
            throw ApiException.badRequest("Statut inconnu.");
        }
        for (String key : List.of("title", "company", "location", "contract")) {
            limit(data.get(key), MAX_FIELD, "Ce champ");
        }
        limit(data.get("description"), MAX_DESCRIPTION, "La description");
        limit(data.get("notes"), MAX_NOTES, "Les notes");
        String link = Values.trimmed(data.get("link"));
        if (!link.isEmpty() && !HAS_SCHEME.matcher(link).matches()) {
            link = "https://" + link;
        }
        if (!link.isEmpty() && !Job.isWebLink(link)) {
            throw ApiException.badRequest("Le lien doit être une adresse web (http:// ou https://).");
        }
        limit(link, MAX_LINK, "Le lien");
        if (!link.isEmpty()) {
            var same = jobs.findByLink(user.id(), link);
            if (same.isPresent()) {
                String company = Objects.toString(same.get().get("company"), "");
                throw ApiException.conflict("Cette offre est déjà dans le tableau : " + same.get().get("title") + " — "
                        + (company.isEmpty() ? "?" : company));
            }
        } else {
            link = "manuel:" + UUID.randomUUID().toString().replace("-", ""); // lien obligatoire et unique : identifiant interne, jamais affiché
        }
        Map<String, Object> cfg = settings.load(user.id());
        Detectors detectors = Detectors.of(cfg);
        String description = Values.trimmed(data.get("description"));
        String location = emptyToNull(Values.trimmed(data.get("location")));
        Job job = new Job(title, emptyToNull(Values.trimmed(data.get("company"))), location, emptyToNull(description), link, "manuel",
                emptyToNull(Values.trimmed(data.get("contract"))), null,
                Geo.countryOf(location, emptyToNull(Values.str(cfg.get("country")))),
                detectors.skills(title, description, List.of()), List.of(), detectors.categories(title, description), List.of());
        jobs.upsert(user.id(), job);
        jobs.setStatusAndNotes(user.id(), link, BoardColumns.INBOX, Values.trimmed(data.get("notes")));
        long id = (Long) jobs.findByLink(user.id(), link).orElseThrow().get("id");
        // ajoutée directement dans une colonne « candidature envoyée » : date de candidature et relance, sans entrée au journal
        tracking.moveTo(user.id(), List.of(id), (String) status, false);
        return ResponseEntity.status(HttpStatus.CREATED).body(jobs.find(user.id(), id).orElseThrow());
    }

    @PatchMapping("/jobs/{id}")
    Map<String, Object> update(@AuthenticationPrincipal AppUser user, @PathVariable long id, @RequestBody Map<String, Object> data) {
        Map<String, Object> fields = new LinkedHashMap<>();
        if (data.containsKey("status") && !columns.exists(user.id(), data.get("status"))) {
            throw ApiException.badRequest("Statut inconnu.");
        }
        for (String key : List.of("applied_at", "follow_up_at")) {
            if (data.containsKey(key)) {
                fields.put(key, date(data.get(key)));
            }
        }
        for (String key : List.of("contact_name", "contact_email", "contact_link", "channel")) {
            if (data.containsKey(key)) {
                limit(data.get(key), MAX_FIELD, "Ce champ");
                fields.put(key, emptyToNull(Values.trimmed(data.get(key))));
            }
        }
        if (fields.get("contact_email") instanceof String email && !email.matches("[^\\s@]+@[^\\s@]+")) {
            throw ApiException.badRequest("Adresse e-mail invalide.");
        }
        if (fields.get("contact_link") instanceof String contact) {
            String link = HAS_SCHEME.matcher(contact).matches() ? contact : "https://" + contact;
            if (!Job.isWebLink(link)) {
                throw ApiException.badRequest("Le lien du contact doit être une adresse web.");
            }
            fields.put("contact_link", link);
        }
        if (data.containsKey("notes")) {
            limit(data.get("notes"), MAX_NOTES, "Les notes");
            fields.put("notes", Values.str(data.get("notes")));
        }
        for (String key : List.of("tags", "skills")) {
            if (data.containsKey(key)) {
                if (!(data.get(key) instanceof List<?>)) {
                    throw ApiException.badRequest("« " + key + " » doit être une liste.");
                }
                List<String> values = Values.strings(data.get(key));
                if (values.size() > 200 || values.stream().anyMatch(v -> v.length() > 100)) {
                    throw ApiException.badRequest("« " + key + " » : trop d'éléments ou élément trop long.");
                }
                fields.put(key, json.write(Skills.merge(values)));
            }
        }
        if (fields.isEmpty() && !data.containsKey("status")) {
            throw ApiException.badRequest("Rien à modifier.");
        }
        if (jobs.find(user.id(), id).isEmpty()) {
            throw ApiException.notFound();
        }
        if (!fields.isEmpty()) {
            jobs.update(user.id(), id, fields);
        }
        if (data.containsKey("status")) {
            tracking.moveTo(user.id(), List.of(id), (String) data.get("status"), true);
        }
        return jobs.find(user.id(), id).orElseThrow(ApiException::notFound);
    }

    @PostMapping("/jobs/bulk-status")
    Map<String, Object> bulkStatus(@AuthenticationPrincipal AppUser user, @RequestBody Map<String, Object> data) {
        List<Long> ids = ids(data);
        if (!columns.exists(user.id(), data.get("status"))) {
            throw ApiException.badRequest("Statut inconnu.");
        }
        int updated = tracking.moveTo(user.id(), ids, (String) data.get("status"), true);
        // les offres à jour (date de candidature, relance) pour que le tableau n'ait pas à tout recharger
        List<Map<String, Object>> changed = ids.stream().map(i -> jobs.find(user.id(), i)).flatMap(java.util.Optional::stream).toList();
        return Map.of("updated", updated, "jobs", changed);
    }

    /* ---------- journal de l'offre ---------- */

    @GetMapping("/jobs/{id}/events")
    List<Map<String, Object>> events(@AuthenticationPrincipal AppUser user, @PathVariable long id) {
        return tracking.events(user.id(), id);
    }

    @PostMapping("/jobs/{id}/events")
    List<Map<String, Object>> addEvent(@AuthenticationPrincipal AppUser user, @PathVariable long id, @RequestBody Map<String, Object> data) {
        tracking.addNote(user.id(), id, Values.str(data.get("text")), date(data.get("date")));
        return tracking.events(user.id(), id);
    }

    @DeleteMapping("/jobs/{id}/events/{eventId}")
    List<Map<String, Object>> deleteEvent(@AuthenticationPrincipal AppUser user, @PathVariable long id, @PathVariable long eventId) {
        tracking.deleteEvent(user.id(), id, eventId);
        return tracking.events(user.id(), id);
    }

    /** Relance faite aujourd'hui : notée au journal, la suivante est proposée une semaine plus tard. */
    @PostMapping("/jobs/{id}/follow-up")
    Map<String, Object> followUp(@AuthenticationPrincipal AppUser user, @PathVariable long id) {
        tracking.followUpDone(user.id(), id);
        return jobs.find(user.id(), id).orElseThrow(ApiException::notFound);
    }

    @PostMapping("/jobs/bulk-delete")
    Map<String, Object> bulkDelete(@AuthenticationPrincipal AppUser user, @RequestBody Map<String, Object> data) {
        return Map.of("deleted", jobs.bulkDelete(user.id(), ids(data)));
    }

    @DeleteMapping("/jobs/{id}")
    ResponseEntity<Void> delete(@AuthenticationPrincipal AppUser user, @PathVariable long id) {
        jobs.delete(user.id(), id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/redetect-skills")
    Map<String, Object> redetectSkills(@AuthenticationPrincipal AppUser user) {
        return Map.of("updated", service.redetectSkills(user.id()));
    }

    private static List<Long> ids(Map<String, Object> data) {
        List<Long> out = new ArrayList<>();
        if (data.get("ids") instanceof List<?> list) {
            for (Object o : list) {
                Long id = Values.asLong(o);
                if (id == null) {
                    out.clear();
                    break;
                }
                out.add(id);
            }
        }
        if (out.isEmpty()) {
            throw ApiException.badRequest("« ids » doit être une liste d'entiers.");
        }
        return out;
    }

    private static void limit(Object value, int max, String what) {
        if (Values.str(value).length() > max) {
            throw ApiException.badRequest(what + " : texte trop long (" + max + " caractères maximum).");
        }
    }

    /** Date « AAAA-MM-JJ », ou null pour effacer. */
    private static java.time.LocalDate date(Object value) {
        String s = Values.trimmed(value);
        if (s.isEmpty()) {
            return null;
        }
        try {
            return java.time.LocalDate.parse(s);
        } catch (java.time.format.DateTimeParseException e) {
            throw ApiException.badRequest("Date invalide (AAAA-MM-JJ attendu).");
        }
    }

    private static String emptyToNull(String s) {
        return s == null || s.isEmpty() ? null : s;
    }
}
