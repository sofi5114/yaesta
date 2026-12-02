import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of, Subject } from 'rxjs';
import { ListaCitas } from '../../shared/agenda-local';
import { Resenas } from './resenas';

describe('Acciones del calendario',()=>{
  const cita={id:5,local:'Clini Pets',servicio:'Consulta',inicio:'2026-12-05 10:15',cliente:'Ana',precio:30};
  it('revisar una cancelación muestra los datos y espera confirmación antes del DELETE',()=>{
    const resp=new Subject<void>();
    const http={get:()=>of([cita]),delete:vi.fn(()=>resp)};
    TestBed.configureTestingModule({providers:[{provide:HttpClient,useValue:http}]});
    const f=TestBed.createComponent(ListaCitas);
    f.componentInstance.cargar();f.detectChanges();
    const dialogo=f.nativeElement.querySelector('dialog');
    dialogo.showModal=vi.fn();dialogo.close=vi.fn();
    f.nativeElement.querySelector('button').click();f.detectChanges();
    for (const texto of ['Clini Pets','Consulta','2026-12-05','10:15']) expect(dialogo.textContent).toContain(texto);
    expect(http.delete).not.toHaveBeenCalled();
    f.componentInstance.cancelar(dialogo);f.componentInstance.cancelar(dialogo);
    expect(http.delete).toHaveBeenCalledTimes(1);
    resp.next();expect(f.componentInstance.aviso()).toContain('Cita cancelada');
  });
  it('exige una puntuación elegida y confirma el envío',()=>{
    const http={get:()=>of([]),post:vi.fn(()=>of({}))};
    TestBed.configureTestingModule({providers:[{provide:HttpClient,useValue:http}]});
    const r=TestBed.runInInjectionContext(()=>new Resenas());
    const visita={...cita,estrellas:null};
    r.abrir(cita.id);r.guardar(visita);expect(http.post).not.toHaveBeenCalled();
    r.estrellas=4;r.guardar(visita);expect(http.post).toHaveBeenCalledTimes(1);
    expect(r.mensaje()).toContain('Reseña guardada');
    r.abrir(7);expect(r.estrellas).toBeNull();
  });
});
