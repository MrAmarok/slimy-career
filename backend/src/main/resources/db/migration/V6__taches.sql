-- Tâches et rendez-vous de l'utilisateur, liés ou non à une offre (page d'accueil)
CREATE TABLE tasks (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    job_id     BIGINT REFERENCES jobs (id) ON DELETE SET NULL,
    kind       TEXT NOT NULL DEFAULT 'task',           -- 'task' (à faire) ou 'meeting' (rendez-vous : entretien, appel…)
    title      TEXT NOT NULL,
    due_date   DATE,
    due_time   TEXT,                                   -- « HH:MM », facultatif
    done_at    TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP
);
CREATE INDEX tasks_user_idx ON tasks (user_id, done_at, due_date);

-- Candidatures envoyées avant le suivi (V5) : sans date de candidature, elles n'apparaîtraient pas dans le graphique
-- des candidatures par semaine. On prend la date de leur dernière modification, la meilleure approximation connue.
UPDATE jobs j SET applied_at = j.updated_at::date
WHERE j.applied_at IS NULL
  AND EXISTS (SELECT 1 FROM board_columns c WHERE c.user_id = j.user_id AND c.status = j.status AND c.kind = 'applied');
