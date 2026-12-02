import { CATEGORIAS } from './shared/categorias-visuales';
import { Routes } from '@angular/router';
import { clienteGuard, negocioGuard, sesionGuard } from './services/acceso.guard';

export const routes: Routes = [
  {path:'tablero',canActivate:[negocioGuard],loadComponent:()=>import('./pages/tablero').then(m=>m.Tablero)},
  {path:'favoritos',canActivate:[clienteGuard],loadComponent:()=>import('./pages/favoritos').then(m=>m.Favoritos)},
  { path: '', pathMatch: 'full', children: [] },
  ...['negocios', ...CATEGORIAS.map(c => c.ruta)].map(categoria => ({
    path: categoria + '/:id',
    loadComponent: () =>
      import('./pages/negocio.detalle/negocio-detalle').then((m) => m.NegocioDetalle),
  })),
  {path:'registro-negocio',data:{negocio:true},loadComponent:()=>import('./pages/registro/registro').then(m=>m.Registro)},
  { path: 'portal-negocios', data:{negocio:true}, loadComponent: () => import('./pages/login/login').then(m=>m.Login) },
  { path: 'login', loadComponent: () => import('./pages/login/login').then((m) => m.Login) },
  {
    path: 'registro',
    loadComponent: () => import('./pages/registro/registro').then((m) => m.Registro),
  },
  {
    path: 'turnos',
    canActivate: [clienteGuard],
    loadComponent: () => import('./pages/calendario/calendario').then((m) => m.Calendario),
  },
  {
    path: 'siguiendo',
    canActivate: [clienteGuard],
    loadComponent: () => import('./pages/siguiendo/siguiendo').then((m) => m.Siguiendo),
  },
  {path:'calendario',redirectTo:'turnos',pathMatch:'full'},
  {
    path: 'plus',
    canActivate: [sesionGuard],
    loadComponent: () => import('./pages/plus/plus').then((m) => m.Plus),
  },
  {
    path: 'perfil',
    canActivate: [sesionGuard],
    loadComponent: () => import('./pages/perfil/perfil').then((m) => m.Perfil),
  },
  {
    path: 'panel-negocio/:id',
    canActivate: [negocioGuard],
    loadComponent: () => import('./pages/panel-negocio/panel-negocio').then((m) => m.PanelNegocio),
  },
  {
    path: 'servicios-negocio/:id',
    canActivate: [negocioGuard],
    loadComponent: () =>
      import('./pages/servicios-negocio/servicios-negocio').then((m) => m.ServiciosNegocio),
  },
  { path: '**', redirectTo: '' },
];
