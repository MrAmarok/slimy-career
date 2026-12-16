package app.candidatures.account;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import app.candidatures.auth.AppUser;
import app.candidatures.common.ApiException;
import app.candidatures.common.Json;
import app.candidatures.common.Values;
import app.candidatures.cv.CvRepository;
import app.candidatures.jobs.BoardColumns;
import app.candidatures.jobs.JobRepository;
import app.candidatures.jobs.JobTracking;
import app.candidatures.jobs.Tasks;
import app.candidatures.settings.SettingsService;

/**
 * Sauvegarde des données d'un compte dans un fichier JSON (offres, CV, réglages), et import d'une sauvegarde.
 * Sert aussi à reprendre les données de l'ancienne version (voir tools/export_legacy.py).
 */
@RestController
@RequestMapping("/api/account")
public class AccountController {

    private final JobRepository jobs;
    private final CvRepository cvs;
    private final SettingsService settings;
    private final BoardColumns columns;
    private final JobTracking tracking;
    private final Tasks tasks;
    private final Json json;

    AccountController(JobRepository jobs, CvRepository cvs, SettingsService settings, BoardColumns columns, JobTracking tracking, Tasks tasks, Json json) {
        this.jobs = jobs;
        this.cvs = cvs;
        this.settings = settings;
        this.columns = columns;
        this.tracking = tracking;
        this.tasks = tasks;
        this.json = json;
    }

    @GetMapping("/export")
    ResponseEntity<Map<String, Object>> export(@AuthenticationPrincipal AppUser user) {
        Map<String, Object> config = settings.load(user.id());
        config.remove("serpapi_key");   // les clés d'API ne sortent pas dans les sauvegardes
        config.remove("deepl_key");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("format", "candidatures-export");
        out.put("version", 1);
        out.put("config", config);
        out.put("columns", columns.list(user.id()));
        out.put("jobs", jobs.findAll(user.id()));
        out.put("events", tracking.allEvents(user.id()));
        out.put("tasks", tasks.all(user.id()));
        out.put("cvs", cvs.findAll(user.id()));
        String filename = "candidatures-" + user.username().replaceAll("[^A-Za-z0-9_-]+", "_") + "-" + LocalDate.now() + ".json";
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
                .header("Content-Disposition", "attachment; filename=\"" + filename + "\"")
                .header("X-Filename", filename)
                .body(out);
    }

    /**
     * Ajoute le contenu d'une sauvegarde au compte : les offres dont le lien existe déjà sont laissées telles
     * quelles, les CV absents sont ajoutés, les réglages remplacés s'ils sont présents dans le fichier.
     */
    @PostMapping("/import")
    @Transactional
    Map<String, Object> importData(@AuthenticationPrincipal AppUser user, @RequestBody Map<String, Object> data) {
        if (!"candidatures-export".equals(data.get("format"))) {
            throw ApiException.badRequest("Ce fichier n'est pas une sauvegarde de Candidatures.");
        }
        Map<String, Object> config = Values.map(data.get("config"));
        if (config != null) {
            config.remove("serpapi_key");
            config.remove("deepl_key");
            settings.save(user.id(), config);
        }
        // colonnes de la sauvegarde absentes du compte : ajoutées à la fin, pour que les offres retrouvent leur colonne
        List<Object> importedColumns = Values.list(data.get("columns"));
        for (Object o : importedColumns == null ? List.of() : importedColumns) {
            Map<String, Object> col = Values.map(o);
            if (col != null) {
                columns.restore(user.id(), col.get("key"), col.get("label"), col.get("color"), col.get("kind"));
            }
        }
        Map<Long, Long> jobIds = new HashMap<>();
        java.util.Set<Long> addedIds = new java.util.HashSet<>();   // offres créées par cet import : leur journal est repris
        int addedJobs = 0;
        int skippedJobs = 0;
        List<Object> importedJobs = Values.list(data.get("jobs"));
        for (Object o : importedJobs == null ? List.of() : importedJobs) {
            Map<String, Object> job = Values.map(o);
            if (job == null || Values.trimmed(job.get("title")).isEmpty()
                    || !app.candidatures.jobs.Job.isStorableLink(Values.trimmed(job.get("link")))) {
                continue;   // sans titre, ou lien qui n'est pas une adresse web
            }
            Map<String, Object> clean = new LinkedHashMap<>();
            for (String key : List.of("title", "company", "location", "description", "link", "source", "contract", "date_posted",
                    "country", "created_at", "updated_at", "contact_name", "contact_email", "contact_link", "channel")) {
                Object v = job.get(key);
                clean.put(key, v == null || v.toString().isEmpty() ? null : v.toString().replace("\u0000", ""));
            }
            for (String key : List.of("skills", "tags", "categories", "zones")) {
                clean.put(key, job.get(key));
            }
            clean.put("status", columns.exists(user.id(), job.get("status")) ? job.get("status") : BoardColumns.INBOX);
            clean.put("notes", Values.str(job.get("notes")));
            for (String key : List.of("applied_at", "follow_up_at")) {
                String d = Values.trimmed(job.get(key));
                clean.put(key, d.matches("\\d{4}-\\d{2}-\\d{2}") ? d : null);   // date mal formée : ignorée plutôt que d'échouer
            }
            Optional<Long> id = jobs.restore(user.id(), clean, v -> json.write(Values.strings(v)));
            Long oldId = Values.asLong(job.get("id"));
            if (id.isPresent()) {
                addedJobs++;
                addedIds.add(id.get());
                if (oldId != null) {
                    jobIds.put(oldId, id.get());
                }
            } else {
                skippedJobs++;
                if (oldId != null) {
                    jobs.findByLink(user.id(), (String) clean.get("link")).ifPresent(j -> jobIds.put(oldId, (Long) j.get("id")));
                }
            }
        }
        List<Object> importedEvents = Values.list(data.get("events"));
        for (Object o : importedEvents == null ? List.of() : importedEvents) {
            Map<String, Object> e = Values.map(o);
            Long oldJob = e == null ? null : Values.asLong(e.get("job_id"));
            Long newJob = oldJob == null ? null : jobIds.get(oldJob);
            if (newJob != null && addedIds.contains(newJob)) {
                String at = Values.trimmed(e.get("at"));
                tracking.restoreEvent(user.id(), newJob, at.matches("\\d{4}-\\d{2}-\\d{2}( \\d{2}:\\d{2}:\\d{2})?") ? at : null,
                        Values.str(e.get("kind")), Values.str(e.get("text")), emptyToNull(e.get("from_status")), emptyToNull(e.get("to_status")));
            }
        }
        // tâches : reprises si elles concernent une offre ajoutée par cet import, ou aucune offre et qu'il n'en existe
        // pas déjà une identique (même titre, même date) — réimporter la même sauvegarde ne les double pas
        java.util.Set<String> knownTasks = new java.util.HashSet<>();
        tasks.all(user.id()).forEach(t -> knownTasks.add(t.get("title") + "\n" + t.get("due_date")));
        List<Object> importedTasks = Values.list(data.get("tasks"));
        for (Object o : importedTasks == null ? List.of() : importedTasks) {
            Map<String, Object> t = Values.map(o);
            String title = t == null ? "" : Values.trimmed(t.get("title"));
            if (title.isEmpty() || title.length() > 300) {
                continue;
            }
            Long oldJob = Values.asLong(t.get("job_id"));
            Long newJob = oldJob == null ? null : jobIds.get(oldJob);
            String due = Values.trimmed(t.get("due_date"));
            due = due.matches("\\d{4}-\\d{2}-\\d{2}") ? due : null;
            boolean fresh = newJob != null ? addedIds.contains(newJob) : oldJob == null && !knownTasks.contains(title + "\n" + due);
            if (!fresh) {
                continue;
            }
            String time = Values.trimmed(t.get("due_time"));
            String done = Values.trimmed(t.get("done_at"));
            tasks.restore(user.id(), newJob, Values.str(t.get("kind")), title, due, time.matches("([01]\\d|2[0-3]):[0-5]\\d") ? time : null,
                    done.matches("\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}") ? done : null);
            knownTasks.add(title + "\n" + due);
        }
        int addedCvs = 0;
        // un CV déjà présent à l'identique (même nom, même contenu) n'est pas ajouté une deuxième fois
        java.util.Set<String> known = new java.util.HashSet<>();
        cvs.findAll(user.id()).forEach(c -> known.add(c.get("name") + "\n" + json.write(c.get("data"))));
        List<Object> importedCvs = Values.list(data.get("cvs"));
        for (Object o : importedCvs == null ? List.of() : importedCvs) {
            Map<String, Object> cv = Values.map(o);
            Map<String, Object> content = cv == null ? null : Values.map(cv.get("data"));
            if (content == null) {
                continue;
            }
            String name = Values.trimmed(cv.get("name"));
            if (!known.add((name.isEmpty() ? "Mon CV" : name) + "\n" + json.write(app.candidatures.cv.CvModel.withDefaults(content)))) {
                continue;
            }
            Long oldJob = Values.asLong(cv.get("job_id"));
            cvs.restore(user.id(), name.isEmpty() ? "Mon CV" : name, content, oldJob == null ? null : jobIds.get(oldJob),
                    emptyToNull(cv.get("created_at")), emptyToNull(cv.get("updated_at")));
            addedCvs++;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("jobs", addedJobs);
        out.put("jobs_skipped", skippedJobs);
        out.put("cvs", addedCvs);
        out.put("config", config != null);
        return out;
    }

    private static String emptyToNull(Object value) {
        return value == null || value.toString().isEmpty() ? null : value.toString();
    }
}
