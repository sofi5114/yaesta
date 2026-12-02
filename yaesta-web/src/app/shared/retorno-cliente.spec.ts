import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { Registro } from '../pages/registro/registro';
import { Login } from '../pages/login/login';
import { AgendaLocal } from './agenda-local';
import { retornoCliente } from './retorno-cliente';

const ficha = '/veterinaria/clini-pets-california';
const destino = ficha + '?servicio=7&paso=reserva&fecha=2027-01-02&hora=10%3A30#reserva';

describe('Continuidad de la reserva', () => {
  it('conserva la cita y la entrada a cola y descarta destinos externos', () => {
    expect(retornoCliente(destino)).toBe(destino);
    expect(retornoCliente(ficha + '?paso=cola&servicio=7')).toBe(ficha + '?servicio=7&paso=cola#cola');
    expect(retornoCliente('//otro.test/login')).toBe('/');
  });

  function acceso() {
    const auth = {registrar: vi.fn(() => of({})), ingresar: vi.fn(() => of({}))};
    const router = {navigateByUrl: vi.fn()};
    TestBed.configureTestingModule({providers: [
      {provide: AuthService, useValue: auth}, {provide: HttpClient, useValue: {}},
      {provide: Router, useValue: router}, {provide: ActivatedRoute, useValue: {snapshot: {
        data: {}, queryParamMap: convertToParamMap({volver:destino})
      }}}
    ]});
    return {auth, router};
  }

  it('el login retorna al servicio y a la hora elegidos', () => {
    const {router} = acceso();
    TestBed.runInInjectionContext(() => new Login()).ingresar();
    expect(router.navigateByUrl).toHaveBeenCalledWith(destino, {replaceUrl:true});
  });

  for (const fallo of [false,true]) {
    it(fallo ? 'si falla la sesión posterior al alta conserva el destino sin repetir el registro' :
      'abre la sesión de cliente después del registro verificado', () => {
      const {auth, router} = acceso();
      if (fallo) auth.ingresar.mockReturnValue(throwError(() => new Error('Sin conexión')));
      const registro = TestBed.runInInjectionContext(() => new Registro());
      Object.assign(registro.datos, {nombre:'Ana',correo:'ana@example.test',clave:'UnaClave#23',codigo:'123456'});
      registro.confirmarClave = registro.datos.clave;
      registro.registrar();
      expect(auth.ingresar).toHaveBeenCalledWith('ana@example.test','UnaClave#23','CLIENTE');
      expect(registro.datos.clave).toBe('');
      if (fallo) {
        registro.registrar();
        expect(auth.registrar).toHaveBeenCalledTimes(1);
        expect(registro.volver).toBe(destino);
        expect(registro.error()).toContain('cuenta está creada');
      } else expect(router.navigateByUrl).toHaveBeenCalledWith(destino,{replaceUrl:true});
    });
  }

  for (const disponible of [true,false]) {
    it(disponible ? 'recupera la hora cuando todavía está libre' : 'avisa si otro cliente tomó la hora', () => {
      const post = vi.fn();
      TestBed.configureTestingModule({providers:[
        {provide: AuthService, useValue: {usuario:()=>({rol:'CLIENTE'})}},
        {provide: HttpClient, useValue:{post,get:(url:string)=>of(url.endsWith('/horas') ?
          (disponible ? ['10:30'] : ['11:00']) : url.endsWith('/horario') ? {apertura:'08:00',cierre:'18:00'} : [])}}
      ]});
      const form = TestBed.runInInjectionContext(() => new AgendaLocal());
      Object.assign(form,{local:1,servicio:7,fechaInicial:'2027-01-02',horaInicial:'10:30'});
      form.ngOnChanges({local:{previousValue:undefined,currentValue:1,firstChange:true,isFirstChange:()=>true}});
      expect(form.dia).toBe('2027-01-02');
      expect(form.hora).toBe(disponible ? '10:30' : '');
      if (!disponible) expect(form.mensaje()).toContain('ya no está disponible');
      expect(post).not.toHaveBeenCalled();
    });
  }
});
