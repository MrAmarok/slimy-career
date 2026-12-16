-- Suivi des candidatures : date d'envoi, relance prévue, contact, canal, et journal de chaque offre.
ALTER TABLE jobs ADD COLUMN applied_at    DATE;
ALTER TABLE jobs ADD COLUMN follow_up_at  DATE;
ALTER TABLE jobs ADD COLUMN contact_name  TEXT;
ALTER TABLE jobs ADD COLUMN contact_email TEXT;
ALTER TABLE jobs ADD COLUMN contact_link  TEXT;
ALTER TABLE jobs ADD COLUMN channel       TEXT;

-- Rôle d'une colonne dans le suivi :
--   normal  : rien de particulier ;
--   applied : candidature envoyée (remplit la date de candidature et programme une relance) ;
--   closed  : candidature terminée (plus de relance).
ALTER TABLE board_columns ADD COLUMN kind TEXT NOT NULL DEFAULT 'normal';
UPDATE board_columns SET kind = 'applied' WHERE status = 'postule';
UPDATE board_columns SET kind = 'closed' WHERE status IN ('refuse', 'pas_interesse');

-- Journal d'une offre : changements de colonne (automatiques) et notes datées (ajoutées par l'utilisateur).
CREATE TABLE job_events (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    job_id      BIGINT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    at          TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP,
    -- status : changement de colonne ; note : entrée écrite par l'utilisateur ; follow_up : relance faite
    kind        TEXT NOT NULL,
    text        TEXT NOT NULL DEFAULT '',
    from_status TEXT,
    to_status   TEXT
);
CREATE INDEX job_events_job_idx ON job_events (job_id, at);
