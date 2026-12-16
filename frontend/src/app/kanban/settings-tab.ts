import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, output, signal, viewChildren } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { Account } from '../account/account';
import { SearchHistory } from './search-history';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { Theme, ThemeName } from '../core/theme';
import { ChipEditor } from './chip-editor';
import { KanbanStore } from './kanban-store';
import { ConfigResponse, countBy, plural, siteName } from './models';
import { CHECKS_CSS, FORM_GRID_CSS, PILL_CSS } from './shared-styles';

const CONTRACTS = ['stage', 'alternance', 'CDD', 'CDI', 'freelance', ''];

/** Catégories de la page, dans l'ordre du menu. */
export type SettingsSection = 'recherche' | 'historique' | 'sources' | 'categories' | 'competences' | 'avance' | 'compte' | 'apparence' | 'donnees' | 'utilisateurs';

interface NavItem {
  key: SettingsSection;
  label: string;
  desc: string;
  /** tracé SVG (24×24) de l'icône */
  icon: string;
}

const SEARCH_ITEMS: NavItem[] = [
  { key: 'recherche', label: 'Ma recherche', desc: "Ce qui est proposé d'office quand tu cliques sur « Chercher des offres ». Tu peux toujours l'ajuster au moment de lancer.", icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5' },
  { key: 'historique', label: 'Historique', desc: 'Tes recherches passées et ce qu\'elles ont donné. « Relancer » rouvre le panneau de recherche avec les mêmes choix.', icon: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 3' },
  { key: 'sources', label: 'Sites et sources', desc: 'Les sites consultés à chaque recherche.', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18' },
  { key: 'categories', label: 'Catégories', desc: 'Les offres trouvées sont rangées toutes seules dans des catégories, qui servent de filtre en haut du tableau.', icon: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM8 8h.01' },
  { key: 'competences', label: 'Compétences', desc: 'Les compétences repérées dans chaque offre.', icon: 'M12 3l2.7 5.6 6.3.9-4.5 4.4 1 6.1L12 17l-5.5 3 1-6.1L3 9.5l6.3-.9z' },
  { key: 'avance', label: 'Réglages avancés', desc: "Quantité d'offres et vitesse des recherches.", icon: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4' },
];
const ACCOUNT_ITEMS: NavItem[] = [
  { key: 'compte', label: 'Sécurité', desc: 'Mot de passe et double authentification.', icon: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4' },
  { key: 'apparence', label: 'Apparence', desc: "Thème de l'interface.", icon: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18' },
  { key: 'donnees', label: 'Mes données', desc: 'Sauvegarde et import des données de ton compte.', icon: 'M12 3v12M7 10l5 5 5-5M4 21h16' },
];
const ADMIN_ITEMS: NavItem[] = [
  { key: 'utilisateurs', label: 'Utilisateurs', desc: 'Création et gestion des comptes : il n\'y a pas d\'inscription libre.', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3' },
];

interface CategoryRow {
  id: number;
  name: string;
  keywords: string[];
}

/** Onglet « Paramètres » : ce qui est cherché, catégories automatiques, compétences détectées, options. */
@Component({
  selector: 'app-settings-tab',
  imports: [FormsModule, RouterLink, ChipEditor, Account, SearchHistory],
  template: `
    <div class="settings-layout">
      <nav class="settings-nav" aria-label="Catégories de paramètres">
        <h2>Paramètres</h2>
        @for (g of groups(); track g.label) {
          <div class="nav-group">{{ g.label }}</div>
          @for (item of g.items; track item.key) {
            <a routerLink="/" fragment="parametres" [queryParams]="{ section: item.key }" [class.active]="section() === item.key"
               [attr.aria-current]="section() === item.key ? 'page' : null">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="item.icon" /></svg>
              <span>{{ item.label }}</span>
            </a>
          }
        }
      </nav>

      <div class="settings-body">
        <div class="page-head">
          <h3>{{ current().label }}</h3>
          <p>{{ current().desc }}</p>
        </div>

        @switch (section()) {
          @case ('recherche') {
            <div class="group">
              <section class="section">
                <h4>Contrat</h4>
                <p>Ajouté devant chaque mot-clé : « {{ contract() || 'stage' }} DevOps ».</p>
                <div class="pills">
                  @for (c of contractChoices(); track c) {
                    <button type="button" class="pill" [class.on]="contract().toLowerCase() === c.toLowerCase()" (click)="contract.set(c); markDirty()">
                      {{ c ? c[0].toUpperCase() + c.slice(1) : 'Peu importe' }}
                    </button>
                  }
                </div>
              </section>
              <section class="section">
                <h4>Mots-clés</h4>
                <p>Métiers, domaines ou technologies. Chaque mot-clé fait l'objet d'une recherche à part.</p>
                <app-chip-editor placeholder="ex : développeur, DevOps, Python…  (Entrée pour ajouter)" list="dl-skills" [(values)]="keywords" (changed)="markDirty()" />
              </section>
              <section class="section">
                <h4>Recherches exactes <span class="opt">facultatif</span></h4>
                <p>Phrases envoyées telles quelles aux sites, sans le contrat devant : « alternance développeur Rust ».</p>
                <app-chip-editor placeholder="ex : stage développeur python" list="dl-tags" [(values)]="searches" (changed)="markDirty()" />
              </section>
              <section class="section">
                <h4>Lieux</h4>
                <p>Villes, régions ou pays. Chaque recherche est refaite dans chaque lieu.</p>
                <app-chip-editor placeholder="ex : Toulouse, Occitanie, Île-de-France" list="dl-zones" [(values)]="locations" (changed)="markDirty()" />
                <div class="form-grid">
                  <label>Rayon autour d'une ville (km)<input type="number" min="1" max="200" [(ngModel)]="radius" (ngModelChange)="markDirty()" /></label>
                  <label>Pays des recherches<input placeholder="France" [(ngModel)]="country" (ngModelChange)="markDirty()" /></label>
                </div>
              </section>
              <section class="section">
                <h4>Mots à exclure <span class="opt">facultatif</span></h4>
                <p>Une offre dont le titre contient l'un de ces mots n'est pas ajoutée au tableau. Mots entiers, sans tenir compte des majuscules ni des accents.</p>
                <app-chip-editor placeholder="ex : senior, commercial, 5 ans d'expérience  (Entrée pour ajouter)" [(values)]="exclude" (changed)="markDirty()" />
                <label class="inline-check"><input type="checkbox" [checked]="excludeDesc()" (change)="excludeDesc.set($any($event.target).checked); markDirty()" /> Chercher aussi dans la description
                  <span class="muted small">(plus strict : « senior » peut apparaître dans une offre junior)</span></label>
              </section>
            </div>
          }

          @case ('historique') {
            <app-search-history />
          }

          @case ('sources') {
            <div class="group">
              <section class="section">
                <h4>Sites consultés</h4>
                <p>Chaque recherche est envoyée à tous les sites cochés.</p>
                <div class="checks" style="margin-top:0">
                  @for (site of availableSites(); track site) {
                    <label><input type="checkbox" [checked]="sites().has(site)" (change)="toggleSite(site, $any($event.target).checked)" />{{ siteLabel(site) }}</label>
                  }
                </div>
              </section>
              <section class="section">
                <h4>Google Jobs <span class="opt">facultatif</span></h4>
                <p>Google Jobs passe par SerpAPI, qui demande une clé (gratuite sur serpapi.com). Sans clé, Google est ignoré.</p>
                <label class="key">Clé SerpAPI
                  <input type="password" autocomplete="off" [placeholder]="serpapiSet() ? 'clé enregistrée — saisir pour la remplacer' : 'sans clé, Google est ignoré'"
                         [(ngModel)]="serpapi" (ngModelChange)="serpapiRemove.set(false); markDirty()" />
                  @if (serpapiSet() && !serpapi()) {
                    <span class="small" style="display:flex; align-items:center; gap:6px; font-weight:400">
                      <input type="checkbox" [checked]="serpapiRemove()" (change)="serpapiRemove.set($any($event.target).checked); markDirty()" /> Retirer la clé enregistrée
                    </span>
                  }
                </label>
              </section>
            </div>
          }

          @case ('categories') {
            <div class="group">
              <section class="section">
                <p style="margin-top:0">Une offre entre dans une catégorie si son titre contient un des mots-clés, ou si sa description en contient au moins trois.
                   Les catégories s'affichent en bleu sur les cartes. Enregistrer reclasse toutes tes offres.</p>
                <div class="cat-list">
                  @for (cat of categories(); track cat.id) {
                    <div class="cat-row">
                      <div class="cat-name">
                        <input #catName placeholder="Nom de la catégorie" [(ngModel)]="cat.name" (ngModelChange)="markDirty()" />
                        <span class="muted small">{{ categoryCount(cat.name) }}</span>
                      </div>
                      <app-chip-editor placeholder="mot-clé à repérer…" [(values)]="cat.keywords" (changed)="markDirty()" />
                      <button class="btn-ghost" title="Supprimer la catégorie" (click)="removeCategory(cat)">×</button>
                    </div>
                  } @empty {
                    <div class="muted small">Aucune catégorie pour l'instant.</div>
                  }
                </div>
                <div style="margin-top:12px">
                  <button (click)="addCategory()">+ Ajouter une catégorie</button>
                </div>
                @if (uncategorized().length; as n) {
                  <details class="uncat">
                    <summary><b>{{ n }} offre{{ plural(n) }} sans catégorie</b> sur {{ store.jobs().length }} <span class="muted">— voir lesquelles</span></summary>
                    <p>Leurs titres donnent les mots-clés qui manquent : ajoute-les à une catégorie ci-dessus, ou crée-en une nouvelle.</p>
                    <ul>
                      @for (j of uncategorized().slice(0, 40); track j.id) {
                        <li><span class="t">{{ j.title }}</span><span class="muted small">{{ j.company }}</span></li>
                      }
                    </ul>
                    <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap">
                      <button (click)="showUncategorized.emit()">Voir ces offres dans le tableau</button>
                      @if (n > 40) {
                        <span class="muted small">les 40 premières sont listées ici</span>
                      }
                    </div>
                  </details>
                }
              </section>
            </div>
          }

          @case ('competences') {
            <div class="group">
              <section class="section">
                <h4>Compétences à repérer</h4>
                <p>Cherchées dans la description de chaque offre. Elles s'affichent sur les cartes et servent au filtre « Compétences » et à la comparaison avec ton CV.</p>
                <app-chip-editor placeholder="ex : Svelte" list="dl-skills" [(values)]="skills" (changed)="markDirty()" />
              </section>
              <section class="section">
                <h4>Offres déjà enregistrées</h4>
                <p>Après avoir modifié la liste, relis les offres existantes : sinon seules les nouvelles offres sont concernées.</p>
                <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap">
                  <button (click)="redetect()">Relire les offres déjà enregistrées</button>
                  <span class="muted small">{{ redetectStatus() }}</span>
                </div>
              </section>
            </div>
          }

          @case ('avance') {
            <div class="group">
              <section class="section">
                <div class="form-grid" style="margin-top:0">
                  <label>Offres demandées par recherche<input type="number" min="1" max="200" [(ngModel)]="limit" (ngModelChange)="markDirty()" /><span class="note">par site et par lieu</span></label>
                  <label>Âge maximum des offres (jours)<input type="number" min="1" max="365" [(ngModel)]="age" (ngModelChange)="markDirty()" /><span class="note">les offres plus anciennes sont ignorées</span></label>
                  <label>Recherches en même temps<input type="number" min="1" max="32" [(ngModel)]="parallel" (ngModelChange)="markDirty()" /><span class="note">plus = plus rapide</span></label>
                  <label>Dont sur un même site<input type="number" min="1" max="8" [(ngModel)]="perSite" (ngModelChange)="markDirty()" /><span class="note">trop haut, le site bloque les demandes</span></label>
                </div>
              </section>
            </div>
          }

          @case ('apparence') {
            <div class="group">
              <section class="section">
                <h4>Thème</h4>
                <p>Retenu sur cet appareil.</p>
                <div class="themes">
                  @for (t of themes; track t.name) {
                    <button type="button" class="theme-card" [class.on]="theme.name() === t.name" (click)="theme.set(t.name)">
                      <span class="preview" [attr.data-theme]="t.name"><i></i><i></i><i></i></span>
                      {{ t.label }}
                    </button>
                  }
                </div>
              </section>
            </div>
          }

          @default {
            <app-account [section]="section()" />
          }
        }
      </div>
    </div>
    @if (dirty()) {
      <div class="savebar">
        <span>Modifications non enregistrées</span>
        <button class="btn-ghost" (click)="loadConfig()">Annuler</button>
        <button class="btn-primary" (click)="save()">Enregistrer</button>
      </div>
    }
  `,
  styles: [
    FORM_GRID_CSS,
    CHECKS_CSS,
    PILL_CSS,
    `
    :host { display: block; flex: 1; overflow-y: auto; }
    .settings-layout { display: flex; gap: 32px; max-width: 1040px; margin: 0 auto; padding: 24px 20px 100px; align-items: flex-start; }
    .settings-nav { width: 210px; flex-shrink: 0; position: sticky; top: 0; display: flex; flex-direction: column; gap: 2px; }
    .settings-nav h2 { margin: 0 0 14px; padding: 0 10px; font-size: 20px; }
    .nav-group { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: var(--faint); padding: 14px 10px 6px; }
    .nav-group:first-of-type { padding-top: 0; }
    .settings-nav a { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 8px; color: var(--muted); font-weight: 500; font-size: 14px; white-space: nowrap; }
    .settings-nav a:hover { background: var(--hover); color: var(--text); }
    .settings-nav a.active { background: var(--accent-soft); color: var(--accent-text); }
    .settings-nav svg { width: 17px; height: 17px; flex-shrink: 0; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .settings-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 16px; }
    .page-head h3 { margin: 0; font-size: 18px; }
    .page-head p { margin: 4px 0 0; color: var(--muted); font-size: 13.5px; }
    .group { border: 1px solid var(--line); border-radius: 14px; background: var(--surface); box-shadow: var(--shadow); }
    .section { padding: 16px 20px 18px; border-bottom: 1px solid var(--line); }
    .section:last-child { border-bottom: none; }
    .section h4 { margin: 0; font-size: 14px; display: flex; align-items: baseline; gap: 8px; }
    .section > p { margin: 3px 0 10px; color: var(--muted); font-size: 13px; }
    .opt { font-size: 12px; font-weight: 400; color: var(--faint); }
    .pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .key { display: flex; flex-direction: column; gap: 5px; font-size: 13px; font-weight: 500; max-width: 420px; }
    .note { font-size: 12px; font-weight: 400; color: var(--muted); }
    .cat-name { display: flex; flex-direction: column; gap: 3px; }
    .uncat { margin-top: 14px; border: 1px solid var(--warn-line); background: var(--warn-soft); border-radius: 10px; padding: 10px 14px; font-size: 13px; }
    .uncat summary { cursor: pointer; }
    .uncat p { margin: 8px 0; color: var(--muted); }
    .uncat ul { list-style: none; margin: 0 0 10px; padding: 0; max-height: 260px; overflow-y: auto; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; }
    .uncat li { display: flex; justify-content: space-between; gap: 12px; padding: 6px 10px; border-bottom: 1px solid var(--line); }
    .uncat li:last-child { border-bottom: none; }
    .uncat .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .uncat li .muted { white-space: nowrap; }
    .cat-list { display: flex; flex-direction: column; gap: 10px; }
    .cat-row { display: grid; grid-template-columns: 180px 1fr auto; gap: 8px; align-items: start; }
    .cat-name input { font-weight: 600; width: 100%; }
    .inline-check { display: flex; align-items: center; gap: 6px; font-size: 13px; margin-top: 10px; flex-wrap: wrap; }
    .inline-check input { accent-color: var(--accent); }
    .themes { display: flex; gap: 12px; flex-wrap: wrap; }
    .theme-card { display: flex; flex-direction: column; gap: 8px; align-items: center; padding: 10px; border-radius: 12px; border: 1px solid var(--line); background: var(--surface); font-weight: 500; font-size: 13px; }
    .theme-card.on { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .preview { width: 120px; height: 72px; border-radius: 8px; display: flex; gap: 5px; padding: 8px; border: 1px solid rgba(0,0,0,.1); }
    .preview[data-theme="light"] { background: #f3f4f6; }
    .preview[data-theme="dark"] { background: #16181d; }
    .preview i { flex: 1; border-radius: 4px; }
    .preview[data-theme="light"] i { background: #fff; }
    .preview[data-theme="dark"] i { background: #262a33; }
    .savebar { position: fixed; left: 50%; bottom: var(--bottom-gap); transform: translateX(-50%); background: var(--tip); color: #fff; border-radius: 12px; padding: 10px 10px 10px 18px; display: flex; align-items: center; gap: 14px; box-shadow: var(--shadow-lg); z-index: 30; }
    .savebar button { border-color: transparent; }
    .savebar .btn-ghost { color: #d1d5db; }
    .savebar .btn-ghost:hover { background: rgba(255,255,255,.1); color: #fff; }
    @media (max-width: 860px) {
      .settings-layout { flex-direction: column; gap: 16px; padding: 16px 12px 100px; }
      .settings-nav { position: static; width: 100%; flex-direction: row; overflow-x: auto; gap: 4px; padding-bottom: 4px; scrollbar-width: none; }
      .settings-nav h2, .nav-group { display: none; }
      .settings-nav a { border: 1px solid var(--line); border-radius: 999px; padding: 6px 12px; font-size: 13px; }
      .settings-nav a.active { border-color: var(--accent); }
      .cat-row { grid-template-columns: 1fr auto; }
      .cat-row app-chip-editor { grid-column: 1 / -1; grid-row: 2; }
    }
    `,
  ],
})
export class SettingsTab {
  private api = inject(Api);
  protected store = inject(KanbanStore);
  private injector = inject(Injector);
  private auth = inject(Auth);
  protected theme = inject(Theme);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  /* ---------- menu des catégories (?section=… dans l'adresse) ---------- */
  protected readonly groups = computed(() => [
    { label: "Recherche d'offres", items: SEARCH_ITEMS },
    { label: 'Compte', items: this.auth.user()?.admin ? [...ACCOUNT_ITEMS, ...ADMIN_ITEMS] : ACCOUNT_ITEMS },
  ]);
  private readonly requested = toSignal(inject(ActivatedRoute).queryParamMap.pipe(map((q) => q.get('section'))));
  protected readonly section = computed<SettingsSection>(() => {
    const items = this.groups().flatMap((g) => g.items);
    return items.find((i) => i.key === this.requested())?.key ?? 'recherche';
  });
  protected readonly current = computed(() => this.groups().flatMap((g) => g.items).find((i) => i.key === this.section())!);
  protected readonly themes: { name: ThemeName; label: string }[] = [
    { name: 'light', label: 'Clair' },
    { name: 'dark', label: 'Sombre' },
  ];

  protected readonly locations = signal<string[]>([]);
  protected readonly searches = signal<string[]>([]);
  /** mots-clés de recherche (anciens « tags » et « compétences à chercher », cherchés de la même façon) */
  protected readonly keywords = signal<string[]>([]);
  protected readonly skills = signal<string[]>([]);
  protected readonly exclude = signal<string[]>([]);
  protected readonly excludeDesc = signal(false);
  protected readonly contract = signal('');
  protected readonly country = signal('');
  protected readonly radius = signal<number | null>(null);
  protected readonly limit = signal<number | null>(null);
  protected readonly age = signal<number | null>(null);
  protected readonly parallel = signal<number | null>(null);
  protected readonly perSite = signal<number | null>(null);
  protected readonly serpapi = signal('');
  /** une clé est enregistrée côté serveur (elle n'est jamais renvoyée : le champ reste vide) */
  protected readonly serpapiSet = signal(false);
  protected readonly serpapiRemove = signal(false);
  protected readonly categories = signal<CategoryRow[]>([]);
  protected readonly availableSites = signal<string[]>([]);
  protected readonly sites = signal<ReadonlySet<string>>(new Set());

  protected readonly dirty = signal(false);
  protected readonly redetectStatus = signal('');

  protected readonly siteLabel = siteName;
  /** contrats proposés, plus celui déjà enregistré s'il est différent */
  protected readonly contractChoices = computed(() => {
    const current = this.contract().trim();
    return current && !CONTRACTS.some((c) => c.toLowerCase() === current.toLowerCase()) ? [current, ...CONTRACTS] : CONTRACTS;
  });
  private readonly categoryCounts = computed(() => countBy(this.store.jobs(), (j) => j.categories));
  /** offres qu'aucune catégorie n'a attrapées */
  protected readonly uncategorized = computed(() => this.store.jobs().filter((j) => !j.categories.length));
  protected readonly plural = plural;
  /** demande au tableau d'afficher les offres sans catégorie */
  readonly showUncategorized = output<void>();

  private editors = viewChildren(ChipEditor);
  private catNames = viewChildren<ElementRef<HTMLInputElement>>('catName');
  private nextCatId = 0;

  constructor() {
    this.loadConfig();
    // nouvelle catégorie : on repart du haut de la page
    effect(() => {
      this.section();
      this.host.nativeElement.scrollTop = 0;
      // sur mobile, le menu défile à l'horizontale : la catégorie choisie reste visible
      afterNextRender(() => this.host.nativeElement.querySelector('.settings-nav a.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), { injector: this.injector });
    });
  }

  protected markDirty() {
    this.dirty.set(true);
  }

  protected async loadConfig() {
    let res: ConfigResponse;
    try {
      res = await this.api.get<ConfigResponse>('/api/config');
    } catch (e: any) {
      this.store.toast('Erreur : ' + (e?.message ?? ''));
      return;
    }
    const c = res.config;
    this.editors().forEach((e) => e.clearInput());
    this.locations.set(c.locations);
    this.searches.set(c.searches);
    this.keywords.set([...c.search_tags, ...c.search_skills].filter((v, i, a) => a.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i));
    this.contract.set(c.contract);
    this.skills.set(c.skills);
    this.exclude.set(c.exclude ?? []);
    this.excludeDesc.set(!!c.exclude_in_description);
    this.country.set(c.country);
    this.radius.set(c.radius_km);
    this.limit.set(c.results_per_search);
    this.age.set(c.max_age_days);
    this.parallel.set(c.parallel_searches);
    this.perSite.set(c.per_site);
    this.serpapi.set('');
    this.serpapiSet.set(c.serpapi_key_set);
    this.serpapiRemove.set(false);
    this.categories.set(Object.entries(c.categories).map(([name, keywords]) => ({ id: this.nextCatId++, name, keywords })));
    this.availableSites.set(res.available_sites);
    this.sites.set(new Set(c.sites));
    this.dirty.set(false);
  }

  protected addCategory() {
    this.categories.update((list) => [...list, { id: this.nextCatId++, name: '', keywords: [] }]);
    this.markDirty();
    afterNextRender(() => this.catNames().at(-1)?.nativeElement.focus(), { injector: this.injector });
  }

  /** nombre d'offres actuellement rangées dans la catégorie (d'après le dernier enregistrement) */
  protected categoryCount(name: string): string {
    const n = this.categoryCounts().get(name.trim());
    return n ? `${n} offre${plural(n)}` : 'aucune offre';
  }

  protected removeCategory(cat: CategoryRow) {
    this.categories.update((list) => list.filter((c) => c !== cat));
    this.markDirty();
  }

  protected toggleSite(site: string, on: boolean) {
    const next = new Set(this.sites());
    if (on) next.add(site);
    else next.delete(site);
    this.sites.set(next);
    this.markDirty();
  }

  protected async save() {
    // le texte en cours de saisie dans un éditeur compte aussi
    this.editors().forEach((e) => e.flush());
    const body = {
      locations: this.locations(),
      searches: this.searches(),
      skills: this.skills(),
      exclude: this.exclude(),
      exclude_in_description: this.excludeDesc(),
      search_tags: this.keywords(),
      search_skills: [],
      contract: this.contract().trim(),
      categories: Object.fromEntries(
        this.categories()
          .map((c): [string, string[]] => [c.name.trim(), c.keywords])
          .filter(([name]) => name),
      ),
      country: this.country().trim() || 'France',
      radius_km: Number(this.radius()) || 30,
      results_per_search: Number(this.limit()) || 25,
      max_age_days: Number(this.age()) || 30,
      parallel_searches: Number(this.parallel()) || 6,
      per_site: Number(this.perSite()) || 2,
      // champ vide = clé inchangée, sauf si « Retirer » est coché
      ...(this.serpapi().trim() ? { serpapi_key: this.serpapi().trim() } : this.serpapiRemove() ? { serpapi_key: '' } : {}),
      sites: this.availableSites().filter((s) => this.sites().has(s)),
    };
    try {
      await this.api.put('/api/config', body);
      await this.loadConfig();
      await this.store.load();
      this.store.toast('Paramètres enregistrés');
    } catch (e: any) {
      this.store.toast('Erreur : ' + (e?.message ?? ''));
    }
  }

  protected async redetect() {
    if (this.dirty() && !confirm('Les modifications non enregistrées ne seront pas prises en compte. Continuer ?')) return;
    this.redetectStatus.set('En cours…');
    try {
      const r = await this.api.post<{ updated: number }>('/api/redetect-skills');
      this.redetectStatus.set(`${r.updated} offre(s) mise(s) à jour`);
      await this.store.load();
    } catch (e: any) {
      this.redetectStatus.set(e?.message || 'Erreur');
    }
  }
}
