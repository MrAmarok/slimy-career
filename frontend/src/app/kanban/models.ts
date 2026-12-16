/** Types renvoyés par l'API et petites fonctions partagées par les composants du tableau. */

/** Rôle d'une colonne dans le suivi : normale, candidature envoyée (date + relance), terminée (plus de relance). */
export type ColumnKind = 'normal' | 'applied' | 'closed';

/** Colonne du tableau (propre à chaque utilisateur). */
export interface Status {
  key: string;
  label: string;
  color: string;
  kind: ColumnKind;
}

/** Colonne qui reçoit les nouvelles offres : ne peut pas être supprimée. */
export const INBOX = 'a_trier';

/** Couleurs proposées pour les colonnes. */
export const COLUMN_COLORS = ['#9ca3af', '#3b82f6', '#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#14b8a6', '#d1d5db'];

export interface Job {
  id: number;
  title: string;
  company: string | null;
  location: string | null;
  city: string | null;
  country: string | null;
  link: string;
  source: string | null;
  contract: string | null;
  status: string;
  notes: string | null;
  description: string | null;
  date_posted: string | null;
  created_at: string | null;
  skills: string[];
  tags: string[];
  categories: string[];
  zones: string[];
  /* suivi de la candidature */
  applied_at: string | null;
  follow_up_at: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_link: string | null;
  channel: string | null;
}

/** Entrée du journal d'une offre. */
export interface JobEvent {
  id: number;
  at: string;
  /** status : changement de colonne ; note : écrite par l'utilisateur ; follow_up : relance faite */
  kind: 'status' | 'note' | 'follow_up';
  text: string;
  from_status: string | null;
  to_status: string | null;
}

/** Tâche (« à faire ») ou rendez-vous, éventuellement lié à une offre. */
export interface Task {
  id: number;
  job_id: number | null;
  kind: 'task' | 'meeting';
  title: string;
  due_date: string | null;
  due_time: string | null;
  done_at: string | null;
  created_at: string;
}

/** CV de la liste (sans son contenu). */
export interface CvSummary {
  id: number;
  name: string;
  job_id: number | null;
  updated_at: string | null;
}

/** Date du jour, AAAA-MM-JJ, à l'heure locale. */
export const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** « 12 déc. » (avec l'année si ce n'est pas l'année en cours). */
export function shortDate(d: string | null): string {
  if (!d) return '';
  const date = new Date(d.slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return '';
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  if (date.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return date.toLocaleDateString('fr-FR', opts);
}

export interface Meta {
  statuses: Status[];
  tags: string[];
  skills: string[];
  cities: string[];
  zones: string[];
  categories: string[];
}

export interface SearchConfig {
  locations: string[];
  searches: string[];
  search_tags: string[];
  search_skills: string[];
  contract: string;
  skills: string[];
  categories: Record<string, string[]>;
  country: string;
  radius_km: number;
  results_per_search: number;
  max_age_days: number;
  parallel_searches: number;
  per_site: number;
  /** mots qui écartent une offre (dans son titre, et dans sa description si exclude_in_description) */
  exclude: string[];
  exclude_in_description: boolean;
  /** une clé SerpAPI est enregistrée pour ce compte (la clé elle-même ne sort jamais du serveur) */
  serpapi_key_set: boolean;
  /** Google Jobs utilisable : clé du compte ou clé commune du serveur */
  google_available: boolean;
  sites: string[];
}

export interface ConfigResponse {
  config: SearchConfig;
  available_sites: string[];
}

/** Ce qui définit une recherche : ce qu'on envoie pour la lancer, et ce que garde l'historique. */
export interface SearchParams {
  contract: string;
  search_tags: string[];
  search_skills?: string[];
  searches: string[];
  locations: string[];
  sites: string[];
  max_age_days: number;
  radius_km: number;
  results_per_search: number;
  exclude: string[];
  exclude_in_description: boolean;
}

export interface HistoryEntry {
  id: number;
  started_at: string;
  finished_at: string | null;
  /** running, done, stopped, interrupted */
  status: string;
  params: SearchParams & { queries?: string[] };
  steps: number;
  found: number;
  added: number;
  excluded: number;
  errors: number;
}

export interface ScrapeStep {
  index: number;
  total: number;
  site: string;
  query: string;
  location: string;
}

export interface ScrapeState {
  running: boolean;
  started: boolean;
  stopped: boolean;
  new_jobs: number;
  step: ScrapeStep | null;
  log: string[];
}

export interface ScrapePlan {
  queries: { query: string; tag: string }[];
  steps: number;
  locations: number;
  sites: number;
}

const SITE_NAMES: Record<string, string> = { linkedin: 'LinkedIn', hellowork: 'HelloWork', indeed: 'Indeed', google: 'Google' };
export const siteName = (site: string): string => SITE_NAMES[site] || site;

export const collator = new Intl.Collator('fr', { sensitivity: 'base' });

export const companyOf = (j: Job): string => (j.company || '').trim() || '(inconnue)';

export const sourceOf = (j: Job): string => (j.source || '').split(' ')[0];

/** Date de publication si connue, sinon date d'ajout dans la base. */
export const dateKey = (j: Job): string => (j.date_posted || j.created_at || '').slice(0, 10);

export function relativeDate(d: string): string {
  if (!d) return '';
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d + 'T00:00:00').getTime()) / 864e5);
  if (Number.isNaN(days)) return '';
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return 'hier';
  if (days < 30) return `il y a ${days} j`;
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

/** Nombre d'offres par valeur (une offre peut en porter plusieurs : tags, compétences…). */
export function countBy(jobs: readonly Job[], fn: (j: Job) => string | string[] | null | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const j of jobs) {
    const values = fn(j);
    for (const v of Array.isArray(values) ? values : [values]) if (v) m.set(v, (m.get(v) || 0) + 1);
  }
  return m;
}

export const plural = (n: number): string => (n > 1 ? 's' : '');
