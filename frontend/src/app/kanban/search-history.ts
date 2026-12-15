import { Component, computed, inject, signal } from '@angular/core';
import { Api } from '../core/api';
import { KanbanStore } from './kanban-store';
import { HistoryEntry, plural, siteName } from './models';
import { TAG_CSS } from './shared-styles';

const STATUS: Record<string, { label: string; cls: string }> = {
  running: { label: 'En cours', cls: 'run' },
  done: { label: 'Terminée', cls: 'ok' },
  stopped: { label: 'Arrêtée', cls: 'warn' },
  interrupted: { label: 'Interrompue', cls: 'warn' },
};

const ts = (s: string | null) => (s ? new Date(s.replace(' ', 'T')) : null);

/** Historique des recherches d'offres : ce qui a été cherché, ce que ça a donné, et « Relancer ». */
@Component({
  selector: 'app-search-history',
  template: `
    @if (loading()) {
      <div class="empty muted">Chargement…</div>
    } @else if (!entries().length) {
      <div class="empty">
        <b>Aucune recherche pour l'instant.</b>
        <span class="muted">Chaque recherche lancée avec « Chercher des offres » apparaîtra ici, avec ses résultats.</span>
      </div>
    } @else {
      <div class="totals">
        <span><b>{{ entries().length }}</b> recherche{{ plural(entries().length) }}</span>
        <span><b>{{ totalAdded() }}</b> offre{{ plural(totalAdded()) }} ajoutée{{ plural(totalAdded()) }}</span>
        <span class="spacer"></span>
        <button class="btn-ghost small-btn" (click)="clear()">Tout effacer</button>
      </div>
      <div class="list">
        @for (e of entries(); track e.id) {
          <article class="run">
            <div class="run-head">
              <span class="when" [title]="e.started_at">{{ when(e) }}</span>
              <span class="badge" [class]="status(e).cls">{{ status(e).label }}</span>
              @if (duration(e); as d) {
                <span class="muted small">{{ d }}</span>
              }
              <span class="spacer"></span>
              <button class="btn-ghost small-btn" title="Rouvrir le panneau de recherche avec ces choix" (click)="relaunch(e)">Relancer</button>
              @if (e.status !== 'running') {
                <button class="btn-ghost small-btn del" title="Retirer de l'historique" (click)="remove(e)">×</button>
              }
            </div>
            <div class="what">
              @if (e.params.contract) {
                <span class="tag contract">{{ e.params.contract }}</span>
              }
              @for (k of keywords(e); track $index) {
                <span class="tag">{{ k }}</span>
              }
            </div>
            <div class="where muted small">
              {{ e.params.locations.join(', ') }} · {{ sites(e) }} · moins de {{ e.params.max_age_days }} j · {{ e.params.radius_km }} km
              @if (e.params.exclude.length) {
                · sans « {{ e.params.exclude.join(' », « ') }} »
              }
            </div>
            <div class="result">
              <span class="added" [class.zero]="!e.added">+{{ e.added }} nouvelle{{ plural(e.added) }}</span>
              <span class="muted">{{ e.found }} trouvée{{ plural(e.found) }} · {{ e.steps }} recherche{{ plural(e.steps) }}</span>
              @if (e.excluded) {
                <span class="muted">· {{ e.excluded }} écartée{{ plural(e.excluded) }}</span>
              }
              @if (e.errors) {
                <span class="err">· {{ e.errors }} erreur{{ plural(e.errors) }}</span>
              }
            </div>
          </article>
        }
      </div>
    }
  `,
  styles: [
    TAG_CSS,
    `
    :host { display: block; }
    .empty { border: 1px dashed var(--line-strong); border-radius: 14px; padding: 28px 20px; display: flex; flex-direction: column; gap: 4px; align-items: center; text-align: center; font-size: 13.5px; }
    .totals { display: flex; align-items: center; gap: 16px; font-size: 13px; color: var(--muted); margin-bottom: 10px; }
    .totals b { color: var(--text); }
    .spacer { flex: 1; }
    .small-btn { font-size: 12.5px; padding: 4px 10px; }
    .list { display: flex; flex-direction: column; gap: 10px; }
    .run { border: 1px solid var(--line); border-radius: 12px; background: var(--surface); box-shadow: var(--shadow); padding: 12px 16px; display: flex; flex-direction: column; gap: 7px; }
    .run-head { display: flex; align-items: center; gap: 10px; }
    .when { font-weight: 600; font-size: 13.5px; }
    .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--soft); color: var(--muted); font-weight: 500; }
    .badge.ok { background: var(--ok-soft); color: var(--ok-text); }
    .badge.warn { background: var(--warn-soft); color: var(--warn); }
    .badge.run { background: var(--accent-soft); color: var(--accent-text); }
    .del { color: var(--muted); font-size: 16px; padding: 0 8px; }
    .what { display: flex; flex-wrap: wrap; gap: 4px; }
    .tag.contract { background: var(--accent-soft); color: var(--accent-text); font-weight: 500; }
    .result { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; font-size: 13px; }
    .added { font-weight: 600; color: var(--ok-text); }
    .added.zero { color: var(--muted); }
    .err { color: var(--danger); }
    `,
  ],
})
export class SearchHistory {
  private api = inject(Api);
  private store = inject(KanbanStore);

  protected readonly entries = signal<HistoryEntry[]>([]);
  protected readonly loading = signal(true);
  protected readonly totalAdded = computed(() => this.entries().reduce((n, e) => n + e.added, 0));
  protected readonly plural = plural;

  constructor() {
    this.load();
  }

  async load() {
    try {
      this.entries.set(await this.api.get<HistoryEntry[]>('/api/scrape/history'));
    } catch (e: any) {
      this.store.toast(e?.message || "Impossible de charger l'historique");
    }
    this.loading.set(false);
  }

  protected status(e: HistoryEntry) {
    return STATUS[e.status] ?? { label: e.status, cls: '' };
  }

  protected when(e: HistoryEntry): string {
    const d = ts(e.started_at);
    if (!d) return '';
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
    const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    if (days === 0) return `Aujourd'hui à ${time}`;
    if (days === 1) return `Hier à ${time}`;
    return `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} à ${time}`;
  }

  protected duration(e: HistoryEntry): string {
    const a = ts(e.started_at), b = ts(e.finished_at);
    if (!a || !b) return '';
    const s = Math.round((b.getTime() - a.getTime()) / 1000);
    return s < 60 ? `${s} s` : `${Math.round(s / 60)} min`;
  }

  protected keywords(e: HistoryEntry): string[] {
    return [...e.params.search_tags, ...(e.params.search_skills ?? []), ...e.params.searches.map((s) => `« ${s} »`)];
  }

  protected sites(e: HistoryEntry): string {
    return e.params.sites.map(siteName).join(', ');
  }

  protected relaunch(e: HistoryEntry) {
    this.store.searchPreset.set(e.params);
  }

  protected async remove(e: HistoryEntry) {
    try {
      await this.api.delete(`/api/scrape/history/${e.id}`);
      this.entries.update((list) => list.filter((x) => x.id !== e.id));
    } catch (err: any) {
      this.store.toast(err?.message || 'Échec de la suppression');
    }
  }

  protected async clear() {
    if (!confirm("Effacer tout l'historique des recherches ? Les offres trouvées restent dans le tableau.")) return;
    try {
      await this.api.delete('/api/scrape/history');
      await this.load();
    } catch (err: any) {
      this.store.toast(err?.message || "Échec de l'effacement");
    }
  }
}
