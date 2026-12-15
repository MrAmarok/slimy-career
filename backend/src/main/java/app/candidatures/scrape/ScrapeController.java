package app.candidatures.scrape;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import app.candidatures.auth.AppUser;
import app.candidatures.common.Values;

@RestController
@RequestMapping("/api/scrape")
public class ScrapeController {

    private final ScrapeService scrape;
    private final SearchHistory history;

    ScrapeController(ScrapeService scrape, SearchHistory history) {
        this.scrape = scrape;
        this.history = history;
    }

    /** Recherches passées, les plus récentes d'abord. */
    @GetMapping("/history")
    List<Map<String, Object>> history(@AuthenticationPrincipal AppUser user) {
        return history.list(user.id());
    }

    @DeleteMapping("/history/{id}")
    ResponseEntity<Void> deleteHistory(@AuthenticationPrincipal AppUser user, @PathVariable long id) {
        history.delete(user.id(), id);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/history")
    ResponseEntity<Void> clearHistory(@AuthenticationPrincipal AppUser user) {
        history.clear(user.id());
        return ResponseEntity.noContent().build();
    }

    /** Aperçu : requêtes qui seront lancées et nombre total de recherches. */
    @PostMapping("/plan")
    Map<String, Object> plan(@AuthenticationPrincipal AppUser user, @RequestBody(required = false) Map<String, Object> data) {
        ScrapeService.Request req = scrape.request(user.id(), data == null ? Map.of() : data);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("queries", req.queries().stream().map(q -> {
            Map<String, String> m = new LinkedHashMap<>();
            m.put("query", q.query());
            m.put("tag", q.tag());
            return m;
        }).toList());
        out.put("steps", req.queries().size() * req.locations().size() * req.sites().size());
        out.put("locations", req.locations().size());
        out.put("sites", req.sites().size());
        return out;
    }

    @PostMapping
    Map<String, Object> start(@AuthenticationPrincipal AppUser user, @RequestBody(required = false) Map<String, Object> data) {
        Map<String, Object> body = data == null ? Map.of() : data;
        scrape.start(user.id(), scrape.request(user.id(), body), Values.truthy(body.get("remember")));
        return Map.of("running", true);
    }

    @GetMapping
    Map<String, Object> status(@AuthenticationPrincipal AppUser user) {
        return scrape.status(user.id());
    }

    @PostMapping("/stop")
    Map<String, Object> stop(@AuthenticationPrincipal AppUser user) {
        scrape.stop(user.id());
        return Map.of("running", false);
    }
}
