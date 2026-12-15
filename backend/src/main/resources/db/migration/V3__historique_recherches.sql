-- Historique des recherches d'offres de chaque utilisateur : ce qui a été cherché et ce que ça a donné.
CREATE TABLE search_runs (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    started_at  TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP,
    finished_at TIMESTAMP,
    -- running, done, stopped, interrupted (serveur redémarré pendant la recherche)
    status      TEXT NOT NULL DEFAULT 'running',
    -- JSON : contrat, mots-clés, recherches exactes, lieux, sites, réglages, mots exclus, requêtes envoyées
    params      TEXT NOT NULL,
    steps       INTEGER NOT NULL,
    found       INTEGER NOT NULL DEFAULT 0,
    added       INTEGER NOT NULL DEFAULT 0,
    excluded    INTEGER NOT NULL DEFAULT 0,
    errors      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX search_runs_user_idx ON search_runs (user_id, started_at DESC);
