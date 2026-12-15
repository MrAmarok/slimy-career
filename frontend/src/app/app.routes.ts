import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { authGuard } from './core/auth';

export const routes: Routes = [
  { path: 'login', title: 'Connexion · Slimy Career', loadComponent: () => import('./login/login').then((m) => m.Login) },
  { path: '', pathMatch: 'full', title: 'Slimy Career', canActivate: [authGuard], loadComponent: () => import('./kanban/kanban').then((m) => m.Kanban) },
  { path: 'cv', title: 'CV · Slimy Career', canActivate: [authGuard], loadComponent: () => import('./cv/cv').then((m) => m.Cv) },
  // l'ancienne page « Mon compte » fait maintenant partie des paramètres
  { path: 'compte', redirectTo: () => inject(Router).createUrlTree(['/'], { fragment: 'parametres', queryParams: { section: 'compte' } }) },
  { path: '**', redirectTo: '' },
];
