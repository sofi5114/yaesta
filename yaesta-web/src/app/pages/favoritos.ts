import { rutaLocal } from '../shared/enlace-local';
import {Component,inject,signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {finalize,forkJoin} from 'rxjs';
import {NegocioService} from '../services/negocio.service';
import {Negocio} from '../models/negocio';
@Component({imports:[RouterLink],template:`
<main><h1>Favoritos</h1>
@if(error()){<p role="alert">{{error()}}</p>}
@for(n of retirados();track n.id){<div class="aviso"><span role="status">Se quitó de favoritos · {{n.nombre}}</span>
<button [disabled]="pendientes().has(n.id)" (click)="cambiar(n,true)">Deshacer</button></div>}
@for(n of lista();track n.id){<article><img [src]="n.foto" alt=""><div><a [routerLink]="rutaLocal(n)">{{n.nombre}}</a><p>{{n.categoria}} · {{n.distrito}}</p></div><button [disabled]="pendientes().has(n.id)" (click)="cambiar(n,false)">Quitar de favoritos</button></article>}
@empty{@if(listo()){<p>Guarda un local con el corazón para encontrarlo aquí.</p><a routerLink="/">Explorar locales</a>}}
<p><a routerLink="/siguiendo">Ver novedades de los negocios que sigo</a></p></main>`,
styles:['main{margin:2rem auto;max-width:820px;padding:1rem}article{display:flex;align-items:center;flex-wrap:wrap;gap:1rem;padding:1rem 0;border-bottom:1px solid #ceddd6}img{width:76px;height:76px;border-radius:12px;object-fit:cover}article button{margin-left:auto}a{color:#215c50}']})
export class Favoritos {
  readonly rutaLocal = rutaLocal;
  private api=inject(NegocioService); lista=signal<Negocio[]>([]); listo=signal(false);error=signal('');
  readonly retirados = signal<Negocio[]>([]);
  readonly pendientes = signal(new Set<number>());
  private orden = new Map<number,number>();
  constructor(){forkJoin({locales:this.api.listar(),ids:this.api.favoritos()}).subscribe({
    next:r=>{this.orden=new Map(r.locales.map((n,i)=>[n.id,i]));this.lista.set(r.locales.filter(n=>r.ids.includes(n.id)));this.listo.set(true);},
    error:()=>this.error.set('No se pudieron consultar tus favoritos.')});}
  cambiar(local: Negocio, guardar: boolean) {
    if (this.pendientes().has(local.id)) return;
    this.pendientes.update(ids => new Set(ids).add(local.id));
    this.error.set('');
    this.api.favorito(local.id, guardar).pipe(finalize(() => {
      this.pendientes.update(ids => { const nuevos = new Set(ids); nuevos.delete(local.id); return nuevos; });
    })).subscribe({
      next: () => {
        if (guardar) {
          this.lista.update(ns => [...ns, local].sort((a,b) => this.orden.get(a.id)! - this.orden.get(b.id)!));
          this.retirados.update(ns => ns.filter(n => n.id !== local.id));
        } else {
          this.lista.update(ns => ns.filter(n => n.id !== local.id));
          this.retirados.update(ns => [...ns, local]);
        }
        window.dispatchEvent(new Event('favoritos-actualizados'));
      },
      error: () => this.error.set(guardar ? 'No se pudo restaurar el favorito. Vuelve a pulsar Deshacer.' : 'No se pudo quitar el local.')
    });
  }
}
