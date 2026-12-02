import { tareasSede } from '../shared/tareas-sede';
import { Location } from '@angular/common';
import { rutaLocal } from '../shared/enlace-local';
import {Component, computed, inject, signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {FormsModule} from '@angular/forms';
import {toObservable, toSignal} from '@angular/core/rxjs-interop';
import {catchError, forkJoin, map, of, startWith, switchMap} from 'rxjs';
import {NegocioService} from '../services/negocio.service';

interface Cita {id:number; inicio:string; cliente:string; servicio:string}
interface Reserva extends Cita {estado:string; disponible:number; precio:number; estrellas:number|null; comentario:string|null}
interface Compra {cita:number; cliente:string; producto:string; cantidad:number; precio:number}
interface Actividad {sede:number; hoy:string; reservas:Reserva[]; compras:Compra[]}
interface Resumen {citas:number; espera:number; atendidos:number; cancelados:number; ausentes:number}

@Component({standalone:true,imports:[RouterLink,FormsModule],templateUrl:'./tablero.html',styleUrl:'./tablero.css'})
export class Tablero {
  readonly tareas = tareasSede;
  readonly diaConsultado = signal('');
  readonly copia = signal('');
  private readonly ubicacion = inject(Location);
  async copiar() {
    const local = this.sede();
    if (!local) return;
    const url = new URL(this.ubicacion.prepareExternalUrl(rutaLocal(local)), document.baseURI).href;
    this.copia.set('');
    try {
      await navigator.clipboard.writeText(url);
      if (this.sede()?.id === local.id) this.copia.set('Enlace copiado');
    } catch {
      if (this.sede()?.id === local.id) this.copia.set('Copia este enlace: ' + url);
    }
  }
  readonly rutaLocal = rutaLocal;
  private http=inject(HttpClient);
  private router=inject(Router);
  private ruta=inject(ActivatedRoute);
  private parametros=toSignal(this.ruta.queryParamMap,{initialValue:this.ruta.snapshot.queryParamMap});
  locales=toSignal(inject(NegocioService).misNegocios().pipe(catchError(()=>of(null))));
  sede=computed(()=>{
    const lista=this.locales();
    return lista?.find(n=>n.id===Number(this.parametros().get('sede'))) ?? lista?.[0];
  });
  dias=signal(7);
  revision=signal(0);
  edicion=signal<number|null>(null);
  producto:number|null=null;
  cantidad=1;
  guardando=signal(false);
  aviso=signal('');
  private pedido=computed(()=>({id:this.sede()?.id,dias:this.dias(),revision:this.revision()}));
  respuesta=toSignal(toObservable(this.pedido).pipe(switchMap(({id,dias})=>{
    if(!id)return of(null);
    const base='/api/agenda/'+id;
    return forkJoin({
      actividad:this.http.get<Actividad>(base+'/gestion/actividad',{params:{dias}}),
      resumen:this.http.get<Resumen>(base+'/gestion/resumen'),
      proximas:this.http.get<Cita[]>(base+'/gestion/citas'),
      productos:this.http.get<{id:number;nombre:string}[]>(base+'/productos')
    }).pipe(map(data=>({data,dias,error:false})),startWith(null),catchError(()=>of({data:null,dias,error:true})));
  })));
  datos=computed(()=>{
    const respuesta=this.respuesta();
    return respuesta?.dias===this.dias() && respuesta.data?.actividad.sede===this.sede()?.id ? respuesta?.data : null;
  });
  informe=computed(()=>{
    const a=this.datos()?.actividad;
    if(!a)return null;
    const atendidas=a.reservas.filter(r=>r.estado==='Atendida');
    const opiniones=a.reservas.filter(r=>r.estrellas!==null);
    const dias=new Map<string,number>();
    const fin=new Date(a.hoy+'T12:00:00Z');
    for(let i=this.dias()-1;i>=0;i--){
      const fecha=new Date(fin.getTime()-i*86400000).toISOString().slice(0,10);
      dias.set(fecha,0);
    }
    for(const r of a.reservas){const fecha=r.inicio.slice(0,10);dias.set(fecha,(dias.get(fecha)??0)+1);}
    const max=Math.max(1,...dias.values());
    return {atendidas:atendidas.length,opiniones,
      promedio:opiniones.length?(opiniones.reduce((s,r)=>s+r.estrellas!,0)/opiniones.length).toFixed(1):'—',
      unidades:a.compras.reduce((s,c)=>s+c.cantidad,0),
      barras:Array.from(dias,([fecha,total])=>({fecha,total,altura:100*total/max}))};
  });
  sedeSeleccionada(id:number){
    this.edicion.set(null); this.aviso.set(''); this.copia.set(''); this.diaConsultado.set('');
    this.router.navigate([],{relativeTo:this.ruta,queryParams:{sede:id},queryParamsHandling:'merge'});
  }
  editar(id:number){this.edicion.set(id);this.producto=null;this.cantidad=1;this.aviso.set('');}
  atender(id:number){
    const sede=this.sede()?.id;
    if(!sede||this.guardando())return;
    this.guardando.set(true);
    this.http.put('/api/agenda/'+sede+'/gestion/citas/'+id+'/atencion',{producto:this.producto,cantidad:this.cantidad}).subscribe({
      next:()=>{this.guardando.set(false);if(sede===this.sede()?.id){this.edicion.set(null);this.revision.update(n=>n+1);}},
      error:()=>{this.guardando.set(false);if(sede===this.sede()?.id)this.aviso.set('No se pudo guardar. Actualiza la reserva e inténtalo de nuevo.');}
    });
  }
}
