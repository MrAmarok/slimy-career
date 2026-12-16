import { Component, DestroyRef, ElementRef, computed, effect, inject, linkedSignal, signal, untracked, viewChild, viewChildren } from '@angular/core';
import { Api } from '../core/api';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ChipEditor } from './chip-editor';
import { KanbanStore } from './kanban-store';
import { Job, JobEvent, shortDate, sourceOf, today } from './models';
import { DOT_CSS, DRAWER_CSS } from './shared-styles';

/** Panneau de détail d'une offre : statut, notes (enregistrées pendant la frappe), tags, compétences, description. */
@Component({
  selector: 'app-job-drawer',
  imports: [FormsModule, RouterLink, ChipEditor],
  template: `
    <div class="drawer" [class.open]="!!store.current()" [attr.aria-hidden]="!store.current()">
      @if (job(); as j) {
        <div class="drawer-head">
          <div style="flex:1; min-width:0">
            <h2>{{ j.title }}</h2>
            <div class="muted" style="margin-top:3px">{{ subtitle() }}</div>
          </div>
          <button class="btn-ghost" title="Fermer (Échap)" style="font-size:18px; padding:2px 9px" (click)="store.closeDetail()">×</button>
        </div>
        <div class="drawer-body" #body>
          <div style="display:flex; gap:8px">
            @if (hasLink()) {
              <a class="btn-primary" [href]="j.link" target="_blank" rel="noopener" style="padding:8px 14px; border-radius:8px; color:#fff; font-weight:500">Ouvrir l'offre ↗</a>
            }
            <a routerLink="/cv" [queryParams]="{ job: j.id }" style="padding:8px 14px; border-radius:8px; border:1px solid var(--line-strong); color:var(--text); font-weight:500" title="Comparer ton CV aux compétences de cette offre">Adapter mon CV</a>
            <span class="spacer"></span>
            <button class="btn-danger" (click)="remove(j)">Supprimer</button>
          </div>
          <div>
            <h4>Statut</h4>
            <div class="status-picker">
              @for (s of store.statuses(); track s.key) {
                <button [class.on]="j.status === s.key" (click)="store.setStatus(j.id, s.key)">
                  <span class="dot" [style.background]="s.color"></span>{{ s.label }}
                </button>
              }
            </div>
          </div>
          <div>
            <h4>Candidature</h4>
            <div class="track-grid">
              <label>Date de candidature
                <input type="date" [value]="j.applied_at ?? ''" (change)="save(j.id, { applied_at: $any($event.target).value || null })" />
              </label>
              <label>Relance prévue
                <input type="date" [class.due]="due()" [value]="j.follow_up_at ?? ''" (change)="save(j.id, { follow_up_at: $any($event.target).value || null })" />
              </label>
              <label>Canal
                <input list="dl-channels" placeholder="Site de l'offre, e-mail…" [value]="j.channel ?? ''" (change)="save(j.id, { channel: $any($event.target).value })" />
              </label>
            </div>
            @if (j.follow_up_at) {
              <div class="follow-row" [class.due]="due()">
                <span>{{ due() ? 'À relancer' + (j.follow_up_at < todayStr ? ' depuis le ' + short(j.follow_up_at) : " aujourd'hui") : 'Relance prévue le ' + short(j.follow_up_at) }}</span>
                <span class="spacer"></span>
                <button class="btn-ghost small-btn" (click)="store.followUpDone(j.id)">Relance faite</button>
                <button class="btn-ghost small-btn" title="Ne plus proposer de relance" (click)="save(j.id, { follow_up_at: null })">Aucune relance</button>
              </div>
            }
            <div class="cv-row">
              <span class="muted small">CV pour cette offre :</span>
              @for (cv of linkedCvs(); track cv.id) {
                <a class="cv-link" routerLink="/cv" [queryParams]="{ id: cv.id }">{{ cv.name }}</a>
              } @empty {
                <span class="muted small">aucun — « Adapter mon CV » en crée un</span>
              }
            </div>
          </div>
          <div>
            <h4>Contact</h4>
            <div class="track-grid">
              <label>Nom<input placeholder="Recruteur, RH…" [value]="j.contact_name ?? ''" (change)="save(j.id, { contact_name: $any($event.target).value })" /></label>
              <label>E-mail
                <span class="with-link">
                  <input type="email" placeholder="nom@entreprise.fr" [value]="j.contact_email ?? ''" (change)="save(j.id, { contact_email: $any($event.target).value })" />
                  @if (j.contact_email) {
                    <a [href]="'mailto:' + j.contact_email" title="Écrire" class="icon-link"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg></a>
                  }
                </span>
              </label>
              <label>Lien (LinkedIn…)
                <span class="with-link">
                  <input placeholder="linkedin.com/in/…" [value]="j.contact_link ?? ''" (change)="save(j.id, { contact_link: $any($event.target).value })" />
                  @if (j.contact_link) {
                    <a [href]="j.contact_link" target="_blank" rel="noopener" title="Ouvrir" class="icon-link"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg></a>
                  }
                </span>
              </label>
            </div>
          </div>
          <dl class="info-grid">
            @for (row of info(); track row[0]) {
              <dt>{{ row[0] }}</dt>
              <dd>{{ row[1] }}</dd>
            }
          </dl>
          <div>
            <h4>Notes @if (notesSaved()) { <span class="saved-hint">enregistré ✓</span> }</h4>
            <textarea placeholder="Notes libres sur l'offre : points à préparer, impressions…" [ngModel]="notes()" (ngModelChange)="onNotesInput($event)" (blur)="flushNotes()"></textarea>
          </div>
          <div>
            <h4>Journal</h4>
            <form class="journal-add" (submit)="$event.preventDefault(); addEvent(j.id)">
              <input placeholder="Appel RH, entretien prévu le 12, refus par mail…" [value]="eventText()" (input)="eventText.set($any($event.target).value)" />
              <input type="date" title="Date de l'événement" [value]="eventDate()" (change)="eventDate.set($any($event.target).value || todayStr)" />
              <button type="submit" [disabled]="!eventText().trim()">Ajouter</button>
            </form>
            <ol class="timeline">
              @for (e of timeline(); track e.key) {
                <li [class]="e.cls">
                  <span class="when">{{ e.when }}</span>
                  <span class="what">
                    @if (e.dots) {
                      <span class="dot" [style.background]="e.dots[0]"></span>{{ e.from }} → <span class="dot" [style.background]="e.dots[1]"></span>{{ e.to }}
                      @if (e.text) {
                        <span class="muted"> · {{ e.text }}</span>
                      }
                    } @else {
                      {{ e.text }}
                    }
                  </span>
                  @if (e.id != null) {
                    <button class="btn-ghost del" title="Supprimer" (click)="deleteEvent(j.id, e.id)">×</button>
                  }
                </li>
              }
            </ol>
          </div>
          <div>
            <h4>Tags</h4>
            <app-chip-editor placeholder="Ajouter un tag…" list="dl-tags" [values]="j.tags" (changed)="save(j.id, { tags: $event })" />
          </div>
          <div>
            <h4>Compétences</h4>
            <app-chip-editor placeholder="Ajouter une compétence…" list="dl-skills" [values]="j.skills" (changed)="save(j.id, { skills: $event })" />
          </div>
          <div>
            <h4>Description</h4>
            <div class="desc">{{ j.description || 'Pas de description récupérée.' }}</div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [
    DRAWER_CSS,
    DOT_CSS,
    `
    .status-picker { display: flex; flex-wrap: wrap; gap: 6px; }
    .status-picker button { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; padding: 5px 10px; border-color: var(--line); }
    .status-picker button.on { border-color: var(--text); background: var(--tip); color: #fff; }
    .info-grid { display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; font-size: 13px; }
    .info-grid dt { color: var(--muted); }
    .info-grid dd { margin: 0; }
    .desc { white-space: pre-wrap; font-size: 13px; line-height: 1.6; color: var(--text-2); }
    .track-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .track-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); font-weight: 500; min-width: 0; }
    .track-grid input { width: 100%; min-width: 0; font-size: 13px; }
    input.due { border-color: var(--danger); color: var(--danger); }
    .with-link { display: flex; gap: 6px; align-items: center; }
    .icon-link { flex-shrink: 0; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 6px; color: var(--muted); }
    .icon-link:hover { background: var(--soft); color: var(--text); }
    .icon-link svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .follow-row { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding: 7px 10px; border-radius: 8px; background: var(--soft); font-size: 13px; }
    .follow-row.due { background: var(--danger-soft, #fee2e2); color: var(--danger); font-weight: 500; }
    .spacer { flex: 1; }
    .small-btn { font-size: 12px; padding: 3px 9px; }
    .cv-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; margin-top: 10px; }
    .cv-link { font-size: 13px; font-weight: 500; padding: 2px 8px; border-radius: 6px; background: var(--accent-soft); color: var(--accent-text); }
    .journal-add { display: flex; gap: 6px; margin-bottom: 10px; }
    .journal-add input:first-child { flex: 1; min-width: 0; }
    .journal-add input[type=date] { width: 140px; }
    .timeline { list-style: none; margin: 0; padding: 0 0 0 14px; border-left: 2px solid var(--line); display: flex; flex-direction: column; gap: 9px; }
    .timeline li { position: relative; display: flex; gap: 10px; align-items: baseline; font-size: 13px; }
    .timeline li::before { content: ""; position: absolute; left: -20px; top: 5px; width: 10px; height: 10px; border-radius: 50%; background: var(--surface); border: 2px solid var(--line-strong); }
    .timeline li.note::before { border-color: var(--accent); }
    .timeline li.follow_up::before { border-color: var(--warn); background: var(--warn); }
    .timeline li.created::before { background: var(--line-strong); }
    .timeline .when { color: var(--muted); font-size: 12px; white-space: nowrap; width: 92px; flex-shrink: 0; }
    .timeline .what { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .timeline .what .dot { display: inline-block; margin: 0 4px 1px 0; vertical-align: middle; }
    .timeline .del { padding: 0 6px; font-size: 15px; color: var(--faint); opacity: 0; }
    .timeline li:hover .del { opacity: 1; }
    @media (max-width: 560px) { .track-grid { grid-template-columns: 1fr; } }
    .saved-hint { font-size: 12px; color: var(--ok); margin-left: 8px; font-weight: 400; text-transform: none; letter-spacing: 0; }
    `,
  ],
})
export class JobDrawer {
  protected store = inject(KanbanStore);
  private api = inject(Api);

  protected readonly todayStr = today();
  protected readonly short = shortDate;
  protected readonly due = computed(() => {
    const j = this.job();
    return !!j && this.store.isDue(j);
  });
  protected readonly linkedCvs = computed(() => this.store.cvs().filter((c) => c.job_id === this.job()?.id));

  /* ---------- journal ---------- */
  protected readonly events = signal<JobEvent[]>([]);
  protected readonly eventText = signal('');
  protected readonly eventDate = signal(today());
  /** entrées du journal, les plus récentes en haut, terminé par l'arrivée de l'offre dans le tableau */
  protected readonly timeline = computed(() => {
    const j = this.job();
    if (!j) return [];
    const when = (at: string) => {
      const d = new Date(at.replace(' ', 'T'));
      return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
    };
    const items = this.events().map((e) => {
      const status = e.kind === 'status';
      return {
        key: 'e' + e.id,
        t: e.at,
        id: status ? null : (e.id as number | null),
        cls: e.kind as string,
        when: when(e.at),
        text: status ? e.text : e.text || 'Relance envoyée',
        from: status ? this.store.statusLabel(e.from_status ?? '') : '',
        to: status ? this.store.statusLabel(e.to_status ?? '') : '',
        dots: status ? [this.colorOf(e.from_status), this.colorOf(e.to_status)] : (null as string[] | null),
      };
    });
    if (j.created_at) {
      const manual = (j.source || '') === 'manuel';
      items.push({ key: 'created', t: j.created_at, id: null, cls: 'created', when: when(j.created_at), text: manual ? 'Ajoutée à la main' : `Trouvée sur ${sourceOf(j) || 'un site'}`, from: '', to: '', dots: null });
    }
    // les plus récentes en haut ; à date égale, l'ordre d'enregistrement
    return items.map((it, i) => ({ it, i })).sort((a, b) => b.it.t.localeCompare(a.it.t) || b.i - a.i).map((x) => x.it);
  });
  private eventsFor: number | null = null;

  /** Offre affichée : la dernière ouverte reste visible pendant que le panneau se referme. */
  protected readonly job = linkedSignal<Job | null, Job | null>({
    source: this.store.current,
    computation: (current, previous) => current ?? previous?.value ?? null,
  });
  protected readonly subtitle = computed(() => {
    const j = this.job();
    return j ? [j.company, j.city || j.location].filter(Boolean).join(' · ') : '';
  });
  /** une offre ajoutée à la main peut ne pas avoir de lien */
  protected readonly hasLink = computed(() => /^https?:/i.test(this.job()?.link ?? ''));
  protected readonly info = computed<[string, string][]>(() => {
    const j = this.job();
    if (!j) return [];
    const rows: [string, string | null][] = [
      ['Lieu', [j.location, j.country].filter(Boolean).join(', ')],
      ['Contrat', j.contract],
      ['Publiée', j.date_posted ? new Date(j.date_posted.slice(0, 10)).toLocaleDateString('fr-FR', { dateStyle: 'long' }) : ''],
      ['Site', sourceOf(j)],
      ['Catégories', j.categories.join(', ')],
      ['Trouvée à', j.zones.join(', ')],
    ];
    return rows.filter((r): r is [string, string] => !!r[1]);
  });

  /* notes : enregistrement automatique pendant la frappe */
  protected readonly notes = signal('');
  protected readonly notesSaved = signal(false);
  private notesFor: number | null = null;
  private notesTimer: ReturnType<typeof setTimeout> | null = null;

  private body = viewChild<ElementRef<HTMLElement>>('body');
  private editors = viewChildren(ChipEditor);

  constructor() {
    // à chaque changement d'offre (ou fermeture) : enregistre les notes en attente, puis affiche celles de la nouvelle
    effect(() => {
      const id = this.store.currentId();
      untracked(() => {
        this.flushNotes();
        this.notesFor = id;
        if (id == null) return;
        this.notes.set(this.store.current()?.notes || '');
        this.notesSaved.set(false);
        this.editors().forEach((e) => e.clearInput());
        const body = this.body()?.nativeElement;
        if (body) body.scrollTop = 0;
      });
    });
    inject(DestroyRef).onDestroy(() => this.flushNotes());
    // journal : rechargé à l'ouverture d'une offre et après chaque changement de colonne
    effect(() => {
      const id = this.store.currentId();
      this.store.eventsRev();
      untracked(() => {
        if (id !== this.eventsFor) {
          this.events.set([]);
          this.eventText.set('');
          this.eventDate.set(today());
        }
        this.eventsFor = id;
        if (id != null) this.loadEvents(id);
      });
    });
  }

  private colorOf(key: string | null): string {
    return this.store.statuses().find((s) => s.key === key)?.color ?? '#9ca3af';
  }

  private async loadEvents(id: number) {
    try {
      const events = await this.api.get<JobEvent[]>(`/api/jobs/${id}/events`);
      if (this.eventsFor === id) this.events.set(events);
    } catch {
      /* journal indisponible : le reste du panneau reste utilisable */
    }
  }

  protected async addEvent(id: number) {
    const text = this.eventText().trim();
    if (!text) return;
    try {
      const events = await this.api.post<JobEvent[]>(`/api/jobs/${id}/events`, { text, date: this.eventDate() });
      if (this.eventsFor === id) this.events.set(events);
      this.eventText.set('');
      this.eventDate.set(today());
    } catch (e: any) {
      this.store.toast(e?.message || "Échec de l'ajout");
    }
  }

  protected async deleteEvent(id: number, eventId: number) {
    try {
      const events = await this.api.delete<JobEvent[]>(`/api/jobs/${id}/events/${eventId}`);
      if (this.eventsFor === id) this.events.set(events);
    } catch (e: any) {
      this.store.toast(e?.message || 'Échec de la suppression');
    }
  }

  protected onNotesInput(text: string) {
    this.notes.set(text);
    this.notesSaved.set(false);
    if (this.notesTimer) clearTimeout(this.notesTimer);
    this.notesTimer = setTimeout(() => this.saveNotes(), 700);
  }

  protected flushNotes() {
    if (this.notesTimer) this.saveNotes();
  }

  private async saveNotes() {
    if (this.notesTimer) clearTimeout(this.notesTimer);
    this.notesTimer = null;
    const id = this.notesFor;
    const text = this.notes();
    const job = this.store.jobs().find((j) => j.id === id);
    if (id == null || !job || text === (job.notes || '')) return;
    try {
      await this.store.patch(id, { notes: text });
      if (this.notesFor === id) this.notesSaved.set(true);
    } catch {
      this.store.toast('Échec de la mise à jour');
    }
  }

  protected async save(id: number, body: Partial<Job>) {
    try {
      await this.store.patch(id, body);
    } catch (e: any) {
      this.store.toast(e?.message || 'Échec de la mise à jour');
    }
  }

  protected async remove(j: Job) {
    if (!confirm('Supprimer cette offre ?')) return;
    await this.store.deleteJob(j.id);
  }
}
