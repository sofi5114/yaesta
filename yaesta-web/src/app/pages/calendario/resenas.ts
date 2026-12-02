import {Component, inject, signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {FormsModule} from '@angular/forms';

interface Atencion {id:number;local:string;servicio:string;inicio:string;estrellas:number|null}

@Component({selector:'app-resenas',imports:[FormsModule],template:`
  @if(atenciones().length){<section><h2>Mis servicios realizados</h2>
    @for(a of atenciones();track a.id){<article><strong>{{a.servicio}}</strong> · {{a.local}} · {{a.inicio}}
      @if(a.estrellas){<span> · {{a.estrellas}}/5 ★</span>}
      @else if(editando()===a.id){<form (ngSubmit)="guardar(a)">
        <label>Calificación<select name="estrellas" [(ngModel)]="estrellas" required><option [ngValue]="null" disabled>Elige una puntuación</option>
          @for(n of [5,4,3,2,1];track n){<option [ngValue]="n">{{n}} de 5</option>}
        </select></label><label>Comentario opcional<input name="comentario" maxlength="350" [(ngModel)]="comentario"></label>
        <button [disabled]="enviando() || estrellas===null">Guardar reseña</button></form>}
      @else{<button (click)="abrir(a.id)">Calificar servicio</button>}
    </article>}</section>}@if(mensaje()){<p role="status">{{mensaje()}}</p>}@if(error()){<p role="alert">{{error()}}</p>}
  `,styles:['article{padding:14px 0;border-bottom:1px solid #ddd}form{display:flex;gap:12px;align-items:end;flex-wrap:wrap}label{display:grid}']})
export class Resenas{
  private http=inject(HttpClient);
  atenciones=signal<Atencion[]>([]);editando=signal<number|null>(null);enviando=signal(false);error=signal('');
  mensaje=signal(''); estrellas:number|null=null;comentario='';
  constructor(){this.http.get<Atencion[]>('/api/agenda/mis-atenciones').subscribe({
    next:a=>this.atenciones.set(a),error:()=>this.error.set('No se pudo consultar tu historial de servicios.')});}
  abrir(id:number){this.editando.set(id);this.mensaje.set('');this.estrellas=null;this.comentario='';this.error.set('');}
  guardar(a:Atencion){
    if(this.enviando() || this.estrellas===null || !Number.isInteger(this.estrellas) || this.estrellas<1 || this.estrellas>5)return;
    const estrellas=this.estrellas;
    this.enviando.set(true);
    this.http.post('/api/agenda/mis-atenciones/'+a.id+'/resena',{estrellas,comentario:this.comentario}).subscribe({
      next:()=>{this.mensaje.set('Reseña guardada para '+a.servicio+' en '+a.local+'.');this.atenciones.update(lista=>lista.map(x=>x.id===a.id?{...x,estrellas}:x));this.editando.set(null);this.enviando.set(false);this.error.set('');},
      error:()=>{this.enviando.set(false);this.error.set('No se pudo guardar la calificación.');}
    });
  }
}
