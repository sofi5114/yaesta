import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { NEVER } from 'rxjs';
import { PanelNegocio } from './panel-negocio';
import { PlusService } from '../../services/plus.service';
import { AuthService } from '../../services/auth.service';
import { Turno } from '../../models/turno';

describe('Borradores de recepción', () => {
  it('envía el motivo y la demora de la tarjeta seleccionada', () => {
    const patch=vi.fn(()=>NEVER);
    TestBed.configureTestingModule({providers:[provideHttpClient(),
      {provide: PlusService,useValue:{patch}},
      {provide: AuthService,useValue:{usuario:()=>null}},
      {provide: ActivatedRoute,useValue:{snapshot:{paramMap:convertToParamMap({id:9})}}}
    ]});
    const panel=TestBed.runInInjectionContext(()=>new PanelNegocio());
    Object.assign(panel.datosTurno(1),{motivo:'Cierre',minutos:35});
    expect(panel.datosTurno(2)).toEqual({motivo:'',minutos:10});
    panel.datosTurno(2).motivo='Equipo en reparación';
    panel.cancelarDelNegocio({id:2} as Turno);
    expect(patch).toHaveBeenCalledWith('/api/negocios/9/cola/turnos/2/cancelacion',{motivo:'Equipo en reparación'});
    panel.procesando.set(false);
    panel.actualizarDemora({id:1} as Turno);
    expect(patch).toHaveBeenCalledWith('/api/negocios/9/cola/turnos/1/demora',{minutosRestantes:35});
  });
});
