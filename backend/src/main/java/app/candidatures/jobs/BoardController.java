package app.candidatures.jobs;

import java.util.List;
import java.util.Map;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import app.candidatures.auth.AppUser;
import app.candidatures.common.ApiException;
import app.candidatures.common.Values;
import app.candidatures.jobs.BoardColumns.Column;

/** Colonnes du tableau : chaque réponse renvoie la liste complète, dans l'ordre d'affichage. */
@RestController
@RequestMapping("/api/columns")
public class BoardController {

    private final BoardColumns columns;

    BoardController(BoardColumns columns) {
        this.columns = columns;
    }

    @GetMapping
    List<Column> list(@AuthenticationPrincipal AppUser user) {
        return columns.list(user.id());
    }

    @PostMapping
    List<Column> create(@AuthenticationPrincipal AppUser user, @RequestBody Map<String, Object> data) {
        columns.create(user.id(), data.get("label"), data.get("color"));
        return columns.list(user.id());
    }

    @PatchMapping("/{key}")
    List<Column> update(@AuthenticationPrincipal AppUser user, @PathVariable String key, @RequestBody Map<String, Object> data) {
        columns.update(user.id(), key, data.get("label"), data.get("color"), data.get("kind"));
        return columns.list(user.id());
    }

    /** {@code move_to} : colonne qui reçoit les offres (« À trier » par défaut), ou « delete » pour les supprimer. */
    @DeleteMapping("/{key}")
    Map<String, Object> delete(@AuthenticationPrincipal AppUser user, @PathVariable String key,
            @RequestParam(name = "move_to", required = false) String moveTo) {
        int jobs = columns.delete(user.id(), key, moveTo);
        return Map.of("jobs", jobs, "columns", columns.list(user.id()));
    }

    @PutMapping("/order")
    List<Column> reorder(@AuthenticationPrincipal AppUser user, @RequestBody Map<String, Object> data) {
        if (!(data.get("keys") instanceof List<?>)) {
            throw ApiException.badRequest("« keys » doit être une liste.");
        }
        columns.reorder(user.id(), Values.strings(data.get("keys")));
        return columns.list(user.id());
    }
}
