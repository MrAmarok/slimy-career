package app.candidatures.jobs;

import java.util.List;
import java.util.Map;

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

/** Tâches et rendez-vous (page d'accueil). */
@RestController
@RequestMapping("/api/tasks")
public class TaskController {

    private final Tasks tasks;

    TaskController(Tasks tasks) {
        this.tasks = tasks;
    }

    @GetMapping
    List<Map<String, Object>> list(@AuthenticationPrincipal AppUser user) {
        return tasks.list(user.id());
    }

    @PostMapping
    ResponseEntity<Map<String, Object>> create(@AuthenticationPrincipal AppUser user, @RequestBody Map<String, Object> data) {
        return ResponseEntity.status(HttpStatus.CREATED).body(tasks.create(user.id(), data));
    }

    @PatchMapping("/{id}")
    Map<String, Object> update(@AuthenticationPrincipal AppUser user, @PathVariable long id, @RequestBody Map<String, Object> data) {
        return tasks.update(user.id(), id, data);
    }

    @DeleteMapping("/{id}")
    ResponseEntity<Void> delete(@AuthenticationPrincipal AppUser user, @PathVariable long id) {
        tasks.delete(user.id(), id);
        return ResponseEntity.noContent().build();
    }
}
