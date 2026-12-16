# Database map

PostgreSQL 17 database. The schema is created by Flyway from `backend/src/main/resources/db/migration/`
(`V1__init.sql`, `V2__securite_comptes.sql`, `V3__historique_recherches.sql`, `V4__colonnes.sql`, `V5__suivi_candidatures.sql`, `V6__taches.sql`).

Everything is tied to a user: deleting an account deletes its offers, résumés, board columns, search history and settings.

## Schema

```mermaid
erDiagram
    users ||--o| settings : "has settings"
    users ||--o{ jobs : "owns"
    users ||--o{ cvs : "owns"
    users ||--o{ search_runs : "search history"
    users ||--o{ board_columns : "board columns"
    jobs  ||--o{ job_events : "journal"
    users ||--o{ tasks : "tasks and meetings"
    jobs  |o--o{ tasks : "linked offer"
    jobs  |o--o{ cvs : "résumé tailored to the offer"

    users {
        bigint id PK
        text username "unique, case-insensitive"
        text password_hash "BCrypt"
        boolean admin
        integer session_version "session revocation"
        text totp_secret "encrypted, empty if 2FA is off"
        bigint totp_last_step
        timestamp created_at
    }

    settings {
        bigint user_id PK, FK
        text data "JSON"
    }

    jobs {
        bigint id PK
        bigint user_id FK
        text title
        text company
        text location
        text description
        text skills "JSON, list"
        text tags "JSON, list"
        text link "unique per user"
        text source
        text contract
        text country
        text categories "JSON, list"
        text zones "JSON, list"
        text date_posted
        text status
        text notes
        date applied_at
        date follow_up_at
        text contact_name
        text contact_email
        text contact_link
        text channel
        timestamp created_at
        timestamp updated_at
    }

    tasks {
        bigint id PK
        bigint user_id FK
        bigint job_id FK "optional"
        text kind "task, meeting"
        text title
        date due_date
        text due_time "HH:MM"
        timestamp done_at
        timestamp created_at
    }

    job_events {
        bigint id PK
        bigint job_id FK
        bigint user_id FK
        timestamp at
        text kind "status, note, follow_up"
        text text
        text from_status
        text to_status
    }

    board_columns {
        bigint user_id PK, FK
        text status PK "value stored in jobs.status"
        text label
        text color "#rrggbb"
        text kind "normal, applied, closed"
        integer position
    }

    search_runs {
        bigint id PK
        bigint user_id FK
        timestamp started_at
        timestamp finished_at
        text status
        text params "JSON"
        integer steps
        integer found
        integer added
        integer excluded
        integer errors
    }

    cvs {
        bigint id PK
        bigint user_id FK
        text name
        text data "JSON"
        bigint job_id FK "optional"
        timestamp created_at
        timestamp updated_at
    }
```

## Relationships

| From | To | Cardinality | On delete |
|---|---|---|---|
| `settings.user_id` | `users.id` | 0 or 1 row per user | settings are deleted with the account |
| `jobs.user_id` | `users.id` | many offers per user | offers are deleted with the account |
| `cvs.user_id` | `users.id` | many résumés per user | résumés are deleted with the account |
| `search_runs.user_id` | `users.id` | many searches per user | the history is deleted with the account |
| `board_columns.user_id` | `users.id` | many columns per user | columns are deleted with the account |
| `job_events.job_id` | `jobs.id` | many entries per offer | the journal is deleted with the offer |
| `job_events.user_id` | `users.id` | many entries per user | the journal is deleted with the account |
| `tasks.user_id` | `users.id` | many tasks per user | tasks are deleted with the account |
| `tasks.job_id` | `jobs.id` | a task can be linked to an offer | the task is kept, the link is cleared |
| `cvs.job_id` | `jobs.id` | a résumé can be linked to an offer | the résumé is kept, the link is cleared |

## Tables

### `users`: accounts

| Column | Type | Constraint | Role |
|---|---|---|---|
| `id` | `bigint` | primary key, auto-generated | account identifier |
| `username` | `text` | required, unique case-insensitively | login name |
| `password_hash` | `text` | required | hashed password (BCrypt), never in clear |
| `admin` | `boolean` | default `false` | can create and delete accounts |
| `session_version` | `integer` | default `0` | incremented when the password or two-factor authentication changes; a session opened with an older value is rejected |
| `totp_secret` | `text` | | two-factor secret, encrypted (AES-GCM, key `APP_SECRET_KEY`); empty when disabled |
| `totp_last_step` | `bigint` | default `0` | last accepted code, so that a code cannot be used twice |
| `created_at` | `timestamp` | default: now | creation date |

### `settings`: a user's search settings

| Column | Type | Constraint | Role |
|---|---|---|---|
| `user_id` | `bigint` | primary key, references `users.id` | owner |
| `data` | `text` | required | settings JSON |

The row only exists after the settings are first saved. Missing values come from
`backend/src/main/resources/default-settings.json`.

Content of `data`:

| Key | Type | Role |
|---|---|---|
| `locations` | list | cities, regions or countries to search in |
| `country` | text | country of the searches and default country of the offers |
| `radius_km` | integer | radius around a city |
| `results_per_search` | integer | results per site, per search and per location |
| `max_age_days` | integer | maximum age of the offers |
| `parallel_searches` | integer | searches run at the same time |
| `per_site` | integer | simultaneous searches on a single site |
| `searches` | list | exact searches, sent as they are |
| `contract` | text | contract type put in front of each keyword |
| `search_tags` | list | search keywords, each searched separately |
| `search_skills` | list | former separate list of skills to search; now merged into `search_tags` by the interface |
| `exclude` | list | words that discard an offer found by a search (whole words, case and accents ignored) |
| `exclude_in_description` | boolean | also look for `exclude` words in the description, not only in the title |
| `sites` | list | enabled sites (`linkedin`, `hellowork`, `indeed`, `google`) |
| `skills` | list | skills to detect in the offers |
| `categories` | object | category name → keywords |
| `serpapi_key` | text | the user's own SerpAPI key (optional); encrypted (`enc:…`), never sent back to the browser |
| `deepl_key` | text | the user's DeepL key; encrypted (`enc:…`), never sent back to the browser |

### `board_columns`: columns of a user's board

| Column | Type | Constraint | Role |
|---|---|---|---|
| `user_id` | `bigint` | primary key with `status`, references `users.id` | owner |
| `status` | `text` | primary key with `user_id` | column key, the value stored in `jobs.status` |
| `label` | `text` | required | name shown on the board, unique per user (case-insensitive, checked by the app) |
| `color` | `text` | required | colour of the column (`#rrggbb`) |
| `kind` | `text` | default `normal` | role in the tracking: `normal`, `applied` (application sent), `closed` (finished) |
| `position` | `integer` | required | display order, from left to right |

Each user can add, rename, recolour, reorder and delete columns. The `a_trier` column always exists and cannot be
deleted: offers found by a search arrive there, and the offers of a deleted column are moved there (or deleted, on
request). An account without columns (created after `V4`) receives the default ones on first read. Columns created
by the user get a generated key (`c_…`).

`kind` drives the follow-up of applications. Moving an offer into an `applied` column fills `jobs.applied_at` (if
empty) and plans a follow-up 7 days later (if none is planned). Moving it into a `closed` column clears the planned
follow-up. `V5` marks `postule` as `applied`, and `refuse` and `pas_interesse` as `closed`. The `a_trier` column
always stays `normal`.

### `jobs`: offers

| Column | Type | Constraint | Role |
|---|---|---|---|
| `id` | `bigint` | primary key, auto-generated | offer identifier |
| `user_id` | `bigint` | required, references `users.id` | owner |
| `title` | `text` | required | job title |
| `company` | `text` | | company |
| `location` | `text` | | location as given by the site |
| `description` | `text` | | text of the offer |
| `skills` | `text` | default `[]` | JSON: skills detected or added by hand |
| `tags` | `text` | default `[]` | JSON: searches that found the offer |
| `link` | `text` | required, unique per user | link to the offer; `manuel:…` for an offer entered without a link |
| `source` | `text` | | originating site, or `manuel` |
| `contract` | `text` | | contract type |
| `country` | `text` | | country inferred from the location |
| `categories` | `text` | default `[]` | JSON: automatic categories |
| `zones` | `text` | default `[]` | JSON: search locations that found the offer |
| `date_posted` | `text` | | publication date given by the site |
| `status` | `text` | default `a_trier` | board column: a `board_columns.status` of the same user |
| `notes` | `text` | default empty | the user's notes |
| `applied_at` | `date` | | date the application was sent |
| `follow_up_at` | `date` | | planned follow-up; past or today, the offer shows "À relancer" (unless its column is `closed`) |
| `contact_name` | `text` | | recruiter or contact person |
| `contact_email` | `text` | | contact's e-mail |
| `contact_link` | `text` | | contact's profile (LinkedIn…), a web link |
| `channel` | `text` | | how the application was sent (offer site, e-mail, referral…) |
| `created_at` | `timestamp` | default: now | date added |
| `updated_at` | `timestamp` | default: now | last change |

Default columns: `a_trier` (to sort), `interesse` (interested), `postule` (applied), `en_attente` (waiting),
`entretien` (interview), `refuse` (rejected), `pas_interesse` (not interested).

The `(user_id, link)` uniqueness constraint is used for deduplication: an offer found again by a new search keeps
its status and notes, only its tags and zones are completed. Two users can have the same offer, each with their own
status.

### `job_events`: journal of an offer

| Column | Type | Constraint | Role |
|---|---|---|---|
| `id` | `bigint` | primary key, auto-generated | entry identifier |
| `job_id` | `bigint` | required, references `jobs.id` (cascade) | offer |
| `user_id` | `bigint` | required, references `users.id` (cascade) | owner |
| `at` | `timestamp` | default: now | date of the event |
| `kind` | `text` | required | `status` (moved to another column), `note` (written by the user), `follow_up` (follow-up sent) |
| `text` | `text` | default empty | note text |
| `from_status` | `text` | | for `status`: previous column |
| `to_status` | `text` | | for `status`: new column |

Column changes are written automatically (from the offer, by drag and drop or in bulk). Notes can be dated in the
past; only `note` and `follow_up` entries can be deleted. The journal is part of the account export; on import it is
restored for the offers the import adds.

### `tasks`: tasks and meetings (home page)

| Column | Type | Constraint | Role |
|---|---|---|---|
| `id` | `bigint` | primary key, auto-generated | task identifier |
| `user_id` | `bigint` | required, references `users.id` (cascade) | owner |
| `job_id` | `bigint` | references `jobs.id` (set null) | offer the task is about, optional |
| `kind` | `text` | default `task` | `task` (to do) or `meeting` (interview, call…) |
| `title` | `text` | required, 300 characters at most | what to do |
| `due_date` | `date` | | day it is due, optional |
| `due_time` | `text` | | time (`HH:MM`), optional |
| `done_at` | `timestamp` | | when it was ticked off; empty while it is still to do |
| `created_at` | `timestamp` | default: now | date added |

The API returns open tasks and those ticked off in the last 7 days. Tasks are part of the account export; on import,
a task is restored if its offer was added by the import, or if it has no offer and no task with the same title and
date already exists.

`V6` also gives an application date to the offers already in an "application sent" column before `V5`
(`applied_at` = date of their last change), so that the weekly chart of the home page includes them.

### `search_runs`: search history

One row per search started from "Chercher des offres". The 100 most recent are kept for each user.

| Column | Type | Constraint | Role |
|---|---|---|---|
| `id` | `bigint` | primary key, auto-generated | search identifier |
| `user_id` | `bigint` | required, references `users.id` | owner |
| `started_at` | `timestamp` | default: now | start |
| `finished_at` | `timestamp` | | end, empty while running |
| `status` | `text` | default `running` | `running`, `done`, `stopped` (by the user) or `interrupted` (server restarted during the search) |
| `params` | `text` | required | JSON: contract, keywords (`search_tags`), exact searches, locations, sites, `max_age_days`, `radius_km`, `results_per_search`, `exclude`, `exclude_in_description`, and the `queries` sent to the sites. Enough to run the same search again |
| `steps` | `integer` | required | number of searches (query × location × site) |
| `found` | `integer` | default `0` | offers returned by the sites |
| `added` | `integer` | default `0` | new offers added to the board |
| `excluded` | `integer` | default `0` | offers discarded by the excluded words |
| `errors` | `integer` | default `0` | searches that failed |

The counters are updated during the search.

### `cvs`: résumés

| Column | Type | Constraint | Role |
|---|---|---|---|
| `id` | `bigint` | primary key, auto-generated | résumé identifier |
| `user_id` | `bigint` | required, references `users.id` | owner |
| `name` | `text` | required | name of the résumé in the editor |
| `data` | `text` | default `{}` | JSON: the whole content of the résumé |
| `job_id` | `bigint` | references `jobs.id` | offer the résumé was tailored to |
| `created_at` | `timestamp` | default: now | creation date |
| `updated_at` | `timestamp` | default: now | last change |

Content of `data`:

| Key | Type | Role |
|---|---|---|
| `lang`, `lang_variant` | text | language of the résumé (`fr` or `en`, variant `en-GB` / `en-US`) |
| `style` | text | `moderne`, `tech` or `classique` |
| `accent` | text | colour (`#rrggbb`) |
| `max_pages` | integer | 1 or 2 |
| `show_photo`, `photo` | boolean, text | photo as an encoded image (data URI) |
| `section_order` | list | order of the sections |
| `info` | object | first name, last name, title, email, phone, city, links, availability, profile |
| `experience` | list of objects | title, company, location, start, end, current, description |
| `projects` | list of objects | name, context, technologies, link, dates, description |
| `education` | list of objects | degree, school, location, dates, description |
| `certifications` | list of objects | name, issuer, date |
| `hard_skills` | list of objects | category and list of skills |
| `soft_skills`, `interests` | lists | short texts |
| `languages` | list of objects | language and level |

## Indexes

| Index | Table | Columns | Used for |
|---|---|---|---|
| `users_username_key` | `users` | `lower(username)`, unique | login and uniqueness of usernames |
| unique constraint | `jobs` | `(user_id, link)` | deduplication of offers |
| `jobs_user_status_idx` | `jobs` | `(user_id, status)` | loading a user's board |
| `cvs_user_idx` | `cvs` | `user_id` | list of a user's résumés |
| `tasks_user_idx` | `tasks` | `(user_id, done_at, due_date)` | a user's tasks |
| `job_events_job_idx` | `job_events` | `(job_id, at)` | journal of an offer |
| `search_runs_user_idx` | `search_runs` | `(user_id, started_at DESC)` | a user's search history |

## Design choices

- **JSON stored as `text`**: lists and objects (skills, categories, résumé content) are read and written as a whole
  by the app, and the `text` type preserves key order, which `jsonb` does not.
- **Sessions outside the database**: login sessions are kept in the server's memory; a restart requires logging in
  again.
- **Technical table**: Flyway adds `flyway_schema_history` to track applied migrations.
