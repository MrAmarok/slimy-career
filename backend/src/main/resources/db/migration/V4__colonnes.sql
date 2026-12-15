-- Colonnes du tableau, propres à chaque utilisateur : il peut en ajouter, les renommer, les recolorer, les
-- réordonner et les supprimer. `status` est la valeur rangée dans jobs.status. La colonne « a_trier » existe
-- toujours : c'est là qu'arrivent les offres trouvées par la recherche.
CREATE TABLE board_columns (
    user_id  BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    status   TEXT NOT NULL,
    label    TEXT NOT NULL,
    color    TEXT NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (user_id, status)
);

-- Les comptes existants gardent les colonnes d'avant (les comptes créés ensuite les reçoivent à la première lecture).
INSERT INTO board_columns (user_id, status, label, color, position)
SELECT u.id, d.status, d.label, d.color, d.position
FROM users u
CROSS JOIN (VALUES
    ('a_trier', 'À trier', '#9ca3af', 0),
    ('interesse', 'Intéressé', '#3b82f6', 1),
    ('postule', 'Postulé', '#8b5cf6', 2),
    ('en_attente', 'En attente', '#f59e0b', 3),
    ('entretien', 'Entretien', '#10b981', 4),
    ('refuse', 'Refusé', '#ef4444', 5),
    ('pas_interesse', 'Pas intéressé', '#d1d5db', 6)
) AS d (status, label, color, position);
