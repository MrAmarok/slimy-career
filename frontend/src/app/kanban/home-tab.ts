import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Auth } from '../core/auth';
import { KanbanStore } from './kanban-store';
import { INBOX, Task, collator, plural, relativeDate, shortDate, today } from './models';
import { DOT_CSS } from './shared-styles';

/** Nombre de semaines du graphique des candidatures envoyées. */
const WEEKS = 12;

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s: string) => new Date(s.slice(0, 10) + 'T00:00:00');
const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
/** Lundi de la semaine d'une date (AAAA-MM-JJ). */
const monday = (s: string) => addDays(s, -((parse(s).getDay() + 6) % 7));
const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5);

/** Page d'accueil : l'état de la recherche maintenant, ce qu'il y a à faire, et le rythme des candidatures. */
@Component({
  selector: 'app-home-tab',
  imports: [FormsModule],
  host: { '(keydown.escape)': 'adding.set(null)' },
  template: `
    <div class="home">
      <div class="head">
        <div class="hello">
          <h2>Bonjour {{ auth.user()?.username }}</h2>
          <p>{{ summary() }}</p>
        </div>
        <button (click)="openForm('meeting')">+ Rendez-vous</button>
        <button (click)="openForm('task')">+ Nouvelle tâche</button>
      </div>

      <section class="card pipeline">
        <div class="card-head">
          <h3>Où en sont mes offres</h3>
          <span class="muted">{{ store.jobs().length }} offre{{ plural(store.jobs().length) }} · {{ appliedTotal() }} candidature{{ plural(appliedTotal()) }} envoyée{{ plural(appliedTotal()) }}</span>
          <a class="link" (click)="goBoard()">Ouvrir le tableau →</a>
        </div>
        <div class="tiles">
          @for (t of tiles(); track t.key) {
            <button class="tile" [title]="'Voir le tableau'" (click)="goBoard()">
              <span class="tile-label"><span class="dot" [style.background]="t.color"></span>{{ t.label }}</span>
              <b>{{ t.count }}</b>
              <span class="tile-sub" [class.alert]="t.alert">{{ t.sub || ' ' }}</span>
            </button>
          }
        </div>
      </section>

      <div class="cols">
        <div class="col">
          <section class="card">
            <div class="card-head">
              <h3>À faire</h3>
              <a class="link" (click)="openForm('task')">+ Ajouter</a>
            </div>
            @if (adding(); as kind) {
              <form class="task-form" (submit)="$event.preventDefault(); submit()">
                <input #titleInput name="title" [placeholder]="kind === 'meeting' ? 'Entretien technique, appel RH…' : 'Relancer Julie, préparer l\\'entretien…'" [(ngModel)]="form.title" required maxlength="300" />
                <div class="form-row">
                  <select name="kind" [ngModel]="kind" (ngModelChange)="adding.set($event)" title="Type">
                    <option value="task">Tâche</option>
                    <option value="meeting">Rendez-vous</option>
                  </select>
                  <input type="date" name="date" [(ngModel)]="form.due_date" title="Date" />
                  <input type="time" name="time" [(ngModel)]="form.due_time" title="Heure (facultative)" />
                  <select name="job" [(ngModel)]="form.job_id" class="job-select" title="Offre liée (facultative)">
                    <option [ngValue]="null">Aucune offre</option>
                    @for (j of linkableJobs(); track j.id) {
                      <option [ngValue]="j.id">{{ j.title }}{{ j.company ? ' · ' + j.company : '' }}</option>
                    }
                  </select>
                </div>
                <div class="form-row end">
                  <button type="button" class="btn-ghost" (click)="adding.set(null)">Annuler</button>
                  <button type="submit" class="btn-primary" [disabled]="!form.title.trim() || saving()">Ajouter</button>
                </div>
              </form>
            }
            @for (t of todo(); track t.task.id) {
              <div class="task" [class.late]="t.late" [class.done]="!!t.task.done_at">
                <button class="check" [class.on]="!!t.task.done_at" [title]="t.task.done_at ? 'Marquer comme à faire' : 'Marquer comme faite'" (click)="store.updateTask(t.task.id, { done: !t.task.done_at })">
                  <svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4" />@if (t.task.done_at) {<path d="M8.5 12.5l2.5 2.5 4.5-5" />}</svg>
                </button>
                <div class="task-body">
                  <span class="task-title">{{ t.task.title }}</span>
                  <span class="task-meta">
                    @if (t.job; as j) {
                      <a class="job-chip" [title]="'Ouvrir l\\'offre'" (click)="store.openDetail(j.id)">{{ j.title }}</a>
                    }
                    <span [class.alert]="t.late">{{ t.when }}</span>
                  </span>
                </div>
                @if (t.task.due_time) {
                  <span class="time">{{ t.task.due_time }}</span>
                }
                <button class="btn-ghost del" title="Supprimer" (click)="store.deleteTask(t.task.id)">×</button>
              </div>
            } @empty {
              @if (!adding()) {
                <p class="empty">Rien à faire pour l'instant. Ajoute une tâche pour ne rien oublier : relancer quelqu'un, préparer un entretien, adapter un CV…</p>
              }
            }
          </section>

          <section class="card">
            <div class="card-head">
              <h3>Candidatures envoyées par semaine</h3>
              <span class="muted">{{ weekly().thisWeek }} cette semaine · {{ weekly().average }} en moyenne</span>
            </div>
            @if (weekly().total) {
              <div class="chart" role="img" [attr.aria-label]="weekly().aria">
                <div class="grid">
                  @for (g of weekly().grid; track g) {
                    <div class="gridline" [style.bottom.%]="(g / weekly().max) * 100"><span>{{ g }}</span></div>
                  }
                </div>
                <div class="bars">
                  @for (w of weekly().weeks; track w.start) {
                    <div class="slot" [class.current]="w.current">
                      <div class="bar-zone">
                        @if (w.current && w.count) {
                          <span class="bar-value">{{ w.count }}</span>
                        }
                        <div class="bar" [style.height.%]="(w.count / weekly().max) * 100"></div>
                        <span class="tip">Semaine du {{ w.label }} : {{ w.count }} candidature{{ plural(w.count) }}</span>
                      </div>
                      <span class="week">{{ w.label }}</span>
                    </div>
                  }
                </div>
              </div>
            } @else {
              <p class="empty">Aucune candidature datée pour l'instant. Elles apparaissent ici quand une offre arrive dans une colonne de type « Envoyée » (Postulé par défaut).</p>
            }
          </section>
        </div>

        <div class="col side">
          <section class="card">
            <div class="card-head">
              <h3>Relances</h3>
              @if (followUps().length) {
                <span class="count alert">{{ followUps().length }}</span>
              }
            </div>
            @for (j of followUps(); track j.id) {
              <div class="follow" [class.late]="j.follow_up_at! < todayStr">
                <div class="follow-body" (click)="store.openDetail(j.id)" title="Ouvrir l'offre">
                  <b>{{ j.title }}</b>
                  <span>{{ j.company || 'Entreprise inconnue' }} · {{ j.follow_up_at! < todayStr ? 'en retard · ' + short(j.follow_up_at) : "aujourd'hui" }}</span>
                </div>
                @if (j.contact_email) {
                  <a class="icon-link" [href]="'mailto:' + j.contact_email" [title]="'Écrire à ' + (j.contact_name || j.contact_email)">
                    <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
                  </a>
                }
                <button (click)="store.followUpDone(j.id)" title="Relance faite : la suivante est proposée dans 7 jours">Fait</button>
              </div>
            } @empty {
              <p class="empty">Rien à relancer.
                @if (nextFollowUp(); as n) {
                  Prochaine : <a class="link" (click)="store.openDetail(n.id)">{{ n.title }}</a>, le {{ short(n.follow_up_at) }}.
                }
              </p>
            }
          </section>

          <section class="card">
            <div class="card-head">
              <h3>Prochains rendez-vous</h3>
              <a class="link" (click)="openForm('meeting')">+ Ajouter</a>
            </div>
            @for (m of meetings(); track m.task.id) {
              <div class="meeting">
                <div class="day" [class.today]="m.task.due_date === todayStr">
                  @if (m.task.due_date) {
                    <b>{{ m.day }}</b><span>{{ m.month }}</span>
                  } @else {
                    <b>?</b>
                  }
                </div>
                <div class="meeting-body">
                  <b>{{ m.task.title }}</b>
                  <span>
                    @if (m.job; as j) {
                      <a class="link" (click)="store.openDetail(j.id)">{{ j.company || j.title }}</a> ·
                    }
                    {{ m.when }}
                  </span>
                </div>
                <button class="btn-ghost del" title="Marquer comme passé" (click)="store.updateTask(m.task.id, { done: true })">✓</button>
              </div>
            } @empty {
              <p class="empty">Aucun rendez-vous prévu.</p>
            }
          </section>

          <section class="card">
            <div class="card-head">
              <h3>Offres à trier</h3>
              <span class="muted">{{ inbox().length }}</span>
              @if (inbox().length) {
                <a class="link" (click)="goBoard()">Tout voir</a>
              }
            </div>
            @for (j of inbox().slice(0, 5); track j.id) {
              <div class="sort-job">
                <div class="sort-body" (click)="store.openDetail(j.id)" title="Ouvrir l'offre">
                  <b>{{ j.title }}</b>
                  <span>{{ j.company || 'Entreprise inconnue' }} · {{ relative(j.created_at?.slice(0, 10) || '') }}</span>
                </div>
                <div class="sort-actions">
                  @if (keepColumn(); as k) {
                    <button [title]="'Déplacer dans « ' + k.label + ' »'" (click)="store.setStatus(j.id, k.key)">{{ k.label }}</button>
                  }
                  @if (dropColumn(); as d) {
                    <button class="btn-ghost" [title]="'Déplacer dans « ' + d.label + ' »'" (click)="store.setStatus(j.id, d.key)">{{ d.label }}</button>
                  }
                </div>
              </div>
            } @empty {
              <p class="empty">Tout est trié. Les offres trouvées par une recherche arrivent ici.</p>
            }
          </section>
        </div>
      </div>
    </div>
  `,
  styles: `
    ${DOT_CSS}
    :host { display: block; flex: 1; min-height: 0; overflow-y: auto; background: var(--soft); }
    .home { display: flex; flex-direction: column; gap: 18px; padding: 22px 24px 32px; }
    .head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .hello { flex: 1; min-width: 240px; }
    h2 { margin: 0; font-size: 22px; }
    .hello p { margin: 4px 0 0; color: var(--muted); }
    .card { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 18px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .card-head { display: flex; align-items: baseline; gap: 10px; }
    h3 { margin: 0; font-size: 15px; flex: 1; }
    .muted { color: var(--muted); font-size: 13px; }
    .link { color: var(--accent-text); font-weight: 500; font-size: 13px; cursor: pointer; }
    .link:hover { text-decoration: underline; }
    .alert { color: var(--danger-text); }
    .count { font-weight: 600; font-size: 13px; }
    .empty { margin: 2px 0; color: var(--muted); font-size: 13px; }

    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; }
    .tile { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px 14px; border-radius: 10px; border: 1px solid transparent; background: var(--soft); text-align: left; min-width: 0; }
    .tile:hover { border-color: var(--line-strong); background: var(--soft); }
    .tile-label { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-2); font-weight: 500; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tile b { font-size: 24px; line-height: 1.1; }
    .tile-sub { font-size: 12px; color: var(--muted); font-weight: 500; }

    .cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(380px, 32%); gap: 16px; align-items: start; }
    .col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    @media (max-width: 1050px) { .cols { grid-template-columns: minmax(0, 1fr); } }

    .task-form { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 10px; background: var(--soft); }
    .form-row { display: flex; gap: 8px; flex-wrap: wrap; }
    .form-row.end { justify-content: flex-end; }
    .form-row input[type=time] { width: 110px; }
    .job-select { flex: 1; min-width: 160px; }
    .task { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; }
    .task.late { background: var(--danger-soft); border-color: transparent; }
    .task.done .task-title { color: var(--faint); text-decoration: line-through; }
    .check { padding: 0; border: none; background: none; display: grid; place-items: center; color: var(--faint); }
    .check:hover, .check.on { color: var(--accent); background: none; }
    .check svg, .icon-link svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .task-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .task-title { font-weight: 500; overflow-wrap: anywhere; }
    .task-meta { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); flex-wrap: wrap; }
    .job-chip { padding: 1px 7px; border-radius: 6px; background: var(--secondary-soft); color: var(--secondary-text); font-weight: 600; font-size: 11px; cursor: pointer; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .time { font-weight: 500; color: var(--text-2); font-size: 13px; }
    .del { padding: 0 6px; color: var(--faint); opacity: 0; font-size: 16px; }
    .task:hover .del, .meeting:hover .del { opacity: 1; }

    .chart { position: relative; height: 220px; margin-top: 4px; }
    .grid { position: absolute; inset: 0 0 22px 26px; }
    .gridline { position: absolute; left: 0; right: 0; border-top: 1px solid var(--line); }
    .gridline span { position: absolute; left: -26px; top: -8px; font-size: 11px; color: var(--faint); width: 20px; text-align: right; }
    .bars { position: absolute; inset: 0 0 0 26px; display: flex; }
    .slot { flex: 1; display: flex; flex-direction: column; align-items: center; min-width: 0; }
    .bar-zone { position: relative; flex: 1; width: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; }
    .bar { width: min(60%, 40px); min-height: 0; border-radius: 4px 4px 0 0; background: var(--accent-line); }
    .slot.current .bar { background: var(--accent); }
    .bar-value { font-size: 12px; font-weight: 600; color: var(--accent-text); margin-bottom: 4px; }
    .week { height: 22px; padding-top: 6px; font-size: 11px; color: var(--muted); white-space: nowrap; }
    .slot.current .week { color: var(--text); font-weight: 600; }
    .tip { position: absolute; bottom: calc(100% - 4px); left: 50%; transform: translateX(-50%); padding: 5px 8px; border-radius: 6px; background: var(--tip); color: #fff; font-size: 12px; white-space: nowrap; pointer-events: none; opacity: 0; z-index: 2; }
    .bar-zone:hover .tip { opacity: 1; }
    .bar-zone:hover .bar { filter: brightness(0.92); }
    @media (max-width: 700px) { .slot:nth-child(odd):not(.current) .week { visibility: hidden; } }
    @media (max-width: 600px) {
      .home { padding: 16px 12px 24px; gap: 12px; }
      .card { padding: 14px; }
      .card-head { flex-wrap: wrap; row-gap: 2px; }
      h3 { flex-basis: 100%; }
      .hello { flex-basis: 100%; }
      .head > button { flex: 1; }
      .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .chart { height: 180px; }
    }
    /* pas de survol au doigt : la croix de suppression reste visible */
    @media (hover: none) { .del { opacity: 1; } }

    .follow { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; background: var(--soft); }
    .follow.late { background: var(--danger-soft); }
    .follow-body, .sort-body, .meeting-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; cursor: pointer; }
    .meeting-body { cursor: default; }
    .follow-body b, .sort-body b, .meeting-body b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .follow-body span, .sort-body span, .meeting-body span { font-size: 12px; color: var(--muted); }
    .follow.late .follow-body span { color: var(--danger-text); }
    .follow button { padding: 5px 12px; }
    .icon-link { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 6px; color: var(--muted); }
    .icon-link:hover { background: var(--hover); color: var(--text); }
    .icon-link svg { width: 17px; height: 17px; }
    .meeting { display: flex; align-items: center; gap: 12px; }
    .day { display: flex; flex-direction: column; align-items: center; min-width: 46px; padding: 5px 8px; border-radius: 8px; background: var(--secondary-soft); color: var(--secondary-text); }
    .day.today { background: var(--accent-soft); color: var(--accent-text); }
    .day b { font-size: 17px; line-height: 1.1; }
    .day span { font-size: 10px; font-weight: 600; text-transform: uppercase; }
    .sort-job { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; }
    .sort-job:hover { border-color: var(--line-strong); }
    .sort-actions { display: flex; gap: 6px; }
    .sort-actions button { padding: 4px 10px; font-size: 13px; }
  `,
})
export class HomeTab {
  protected store = inject(KanbanStore);
  protected auth = inject(Auth);
  private router = inject(Router);

  protected readonly plural = plural;
  protected readonly short = shortDate;
  protected readonly relative = relativeDate;
  protected readonly todayStr = today();

  private titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  /** formulaire d'ajout ouvert, pour une tâche ou un rendez-vous */
  protected readonly adding = signal<Task['kind'] | null>(null);
  protected readonly saving = signal(false);
  protected form = this.emptyForm();

  private readonly jobsById = computed(() => new Map(this.store.jobs().map((j) => [j.id, j])));
  private readonly kindOf = computed(() => new Map(this.store.statuses().map((s) => [s.key, s.kind])));

  /* ---------- en-tête ---------- */
  protected readonly summary = computed(() => {
    const date = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    const late = this.followUps().filter((j) => j.follow_up_at! < this.todayStr).length;
    const tasksToday = this.todo().filter((t) => !t.task.done_at && t.task.due_date != null && t.task.due_date <= this.todayStr).length;
    const next = this.meetings()[0];
    const parts: string[] = [];
    if (late) parts.push(`${late} relance${plural(late)} en retard`);
    if (tasksToday) parts.push(`${tasksToday} tâche${plural(tasksToday)} pour aujourd'hui`);
    if (next?.task.due_date && daysBetween(this.todayStr, next.task.due_date) <= 1) parts.push(`${next.task.title.toLowerCase()} ${next.when.toLowerCase()}`);
    if (!parts.length && this.inbox().length) parts.push(`${this.inbox().length} offre${plural(this.inbox().length)} à trier`);
    return date.charAt(0).toUpperCase() + date.slice(1) + (parts.length ? ' · ' + parts.join(', ') : ' · rien d\'urgent');
  });

  /* ---------- état des colonnes ---------- */
  protected readonly appliedTotal = computed(() => this.store.jobs().filter((j) => j.applied_at).length);
  protected readonly tiles = computed(() => {
    const jobs = this.store.jobs();
    return this.store.statuses().map((s) => {
      const inCol = jobs.filter((j) => j.status === s.key);
      let sub = '';
      let alert = false;
      if (s.key === INBOX) {
        const fresh = inCol.filter((j) => (j.created_at || '').slice(0, 10) === this.todayStr).length;
        if (fresh) sub = `${fresh} aujourd'hui`;
      } else if (s.kind !== 'closed') {
        const due = inCol.filter((j) => this.store.isDue(j)).length;
        if (due) { sub = `${due} à relancer`; alert = true; }
      }
      return { key: s.key, label: s.label, color: s.color, count: inCol.length, sub, alert };
    });
  });

  /* ---------- tâches ---------- */
  protected readonly todo = computed(() => {
    const byId = this.jobsById();
    const t = this.todayStr;
    return this.store.tasks()
      .filter((x) => x.kind === 'task' && (!x.done_at || x.done_at.slice(0, 10) === t))
      .map((task) => {
        const late = !task.done_at && !!task.due_date && task.due_date < t;
        return { task, job: task.job_id != null ? byId.get(task.job_id) : undefined, late, when: this.when(task.due_date, true) };
      })
      .sort((a, b) =>
        Number(!!a.task.done_at) - Number(!!b.task.done_at) ||
        (a.task.due_date ?? '9999').localeCompare(b.task.due_date ?? '9999') ||
        (a.task.due_time ?? '99').localeCompare(b.task.due_time ?? '99') ||
        a.task.id - b.task.id);
  });

  protected readonly meetings = computed(() => {
    const byId = this.jobsById();
    return this.store.tasks()
      .filter((x) => x.kind === 'meeting' && !x.done_at && (!x.due_date || x.due_date >= this.todayStr))
      .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || (a.due_time ?? '99').localeCompare(b.due_time ?? '99'))
      .slice(0, 5)
      .map((task) => {
        const d = task.due_date ? parse(task.due_date) : null;
        return {
          task,
          job: task.job_id != null ? byId.get(task.job_id) : undefined,
          day: d ? String(d.getDate()) : '',
          month: d ? d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '') : '',
          when: this.when(task.due_date, false) + (task.due_time ? ' à ' + task.due_time : ''),
        };
      });
  });

  /** offres que l'on peut rattacher à une tâche : celles qui ne sont pas dans une colonne terminée */
  protected readonly linkableJobs = computed(() => {
    const kinds = this.kindOf();
    return this.store.jobs().filter((j) => kinds.get(j.status) !== 'closed').sort((a, b) => collator.compare(a.title, b.title));
  });

  protected openForm(kind: Task['kind']) {
    if (this.adding() !== kind) this.form = this.emptyForm();
    this.adding.set(kind);
    setTimeout(() => this.titleInput()?.nativeElement.focus());
  }

  protected async submit() {
    const kind = this.adding();
    if (!kind || !this.form.title.trim()) return;
    this.saving.set(true);
    const ok = await this.store.addTask({ ...this.form, title: this.form.title.trim(), kind });
    this.saving.set(false);
    if (ok) {
      this.adding.set(null);
      this.form = this.emptyForm();
    }
  }

  private emptyForm(): { title: string; due_date: string; due_time: string; job_id: number | null } {
    return { title: '', due_date: today(), due_time: '', job_id: null };
  }

  /** « Aujourd'hui », « Demain », « en retard de 3 j », « jeu. 18 déc. » */
  private when(date: string | null, lateness: boolean): string {
    if (!date) return 'Sans date';
    const diff = daysBetween(this.todayStr, date);
    if (diff === 0) return "Aujourd'hui";
    if (diff === 1) return 'Demain';
    if (diff < 0 && lateness) return `En retard de ${-diff} j`;
    if (diff === -1) return 'Hier';
    return parse(date).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  /* ---------- relances ---------- */
  protected readonly followUps = computed(() =>
    this.store.jobs().filter((j) => this.store.isDue(j)).sort((a, b) => a.follow_up_at!.localeCompare(b.follow_up_at!)),
  );
  protected readonly nextFollowUp = computed(() => {
    const kinds = this.kindOf();
    return this.store.jobs()
      .filter((j) => j.follow_up_at && j.follow_up_at > this.todayStr && kinds.get(j.status) !== 'closed')
      .sort((a, b) => a.follow_up_at!.localeCompare(b.follow_up_at!))[0];
  });

  /* ---------- offres à trier ---------- */
  protected readonly inbox = computed(() =>
    this.store.jobs().filter((j) => j.status === INBOX).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '') || b.id - a.id),
  );
  /** colonne où ranger une offre qui intéresse (la première après « À trier »), et celle où écarter les autres */
  protected readonly keepColumn = computed(() => this.store.statuses().find((s) => s.key !== INBOX && s.kind === 'normal'));
  protected readonly dropColumn = computed(() => this.store.statuses().filter((s) => s.kind === 'closed').at(-1));

  /* ---------- candidatures par semaine ---------- */
  protected readonly weekly = computed(() => {
    const current = monday(this.todayStr);
    const starts = Array.from({ length: WEEKS }, (_, i) => addDays(current, (i - WEEKS + 1) * 7));
    const counts = new Map(starts.map((s) => [s, 0]));
    let total = 0;
    for (const j of this.store.jobs()) {
      if (!j.applied_at) continue;
      total++;
      const w = monday(j.applied_at);
      if (counts.has(w)) counts.set(w, counts.get(w)! + 1);
    }
    const weeks = starts.map((s) => ({
      start: s,
      label: parse(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }).replace('.', ''),
      count: counts.get(s)!,
      current: s === current,
    }));
    const peak = Math.max(...weeks.map((w) => w.count));
    // échelle arrondie à un nombre pair, au moins 4, pour des repères entiers
    const max = Math.max(4, Math.ceil(peak / 2) * 2);
    const inWindow = weeks.reduce((n, w) => n + w.count, 0);
    const average = (inWindow / WEEKS).toFixed(1).replace('.', ',').replace(',0', '');
    return {
      weeks,
      max,
      grid: [0, max / 2, max],
      total,
      thisWeek: counts.get(current)!,
      average,
      aria: `Candidatures envoyées par semaine sur ${WEEKS} semaines : ` + weeks.map((w) => `${w.label} ${w.count}`).join(', '),
    };
  });

  protected goBoard() {
    this.router.navigate([], { fragment: 'kanban' });
  }
}

