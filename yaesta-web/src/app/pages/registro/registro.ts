import { OPCIONES_CATEGORIA } from '../../shared/categorias-visuales';
import { retornoCliente } from '../../shared/retorno-cliente';
import {TelefonoLocal, PATRON_TELEFONO} from '../../shared/telefono-local';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '../../services/auth.service';
import { RegistroRequest } from '../../models/auth';

@Component({
  selector: 'app-registro',
  imports: [TelefonoLocal, FormsModule, RouterLink],
  templateUrl: './registro.html',
  styleUrl: './registro.css',
})
export class Registro {
  readonly patronTelefono=PATRON_TELEFONO;
  private readonly auth = inject(AuthService);

  private ruta=inject(ActivatedRoute);
  private router = inject(Router);
  get volver() { return retornoCliente(this.ruta.snapshot.queryParamMap.get('volver')); }
  negocio = this.ruta.snapshot.data['negocio']===true;
  nombreLocal='';
  apellido='';
  categoria='';
  categorias=OPCIONES_CATEGORIA;
  sedes=[{distrito:'',direccion:'',telefono:''}];
  distritos=signal<string[]>([]);
  paso=1;
  agregarSede(){this.sedes.push({distrito:'',direccion:'',telefono:''});}
  constructor(){
    if(this.negocio)this.http.get<string[]>('/api/negocios/distritos').subscribe({
      next:d=>this.distritos.set(d),error:()=>this.error.set('No se pudieron cargar los distritos. Vuelve a abrir el registro.')});
  }
  private http = inject(HttpClient);
  enviadoA = signal('');
  requisitos() {
    const c = this.datos.clave;
    return [['8 caracteres como mínimo', c.length >= 8], ['Una letra', /\p{L}/u.test(c)],
      ['Un número', /[0-9]/.test(c)], ['Un símbolo', /[^\p{L}\p{N}\s]/u.test(c)]] as const;
  }
  valida() {return this.requisitos().every(r=>r[1]) && this.datos.clave === this.confirmarClave;}
  pedirCodigo() {
    if(this.enviando()) return;
    this.error.set('');
    const correo=this.datos.correo.trim();
    this.enviando.set(true);
    this.http.post('/api/auth/codigo',{correo}).subscribe({
      next:()=>{this.enviadoA.set(correo);this.datos.codigo='';this.enviando.set(false);},
      error:e=>{this.error.set(e.error?.data?.mensaje || 'No se pudo enviar el código. Revisa el correo y el servicio de envío.');this.enviando.set(false);}
    });
  }
  datos: RegistroRequest = {
    rol: this.negocio ? 'NEGOCIO' : 'CLIENTE',
    nombre: '',
    correo: '',
    clave: '',
    aceptaRecordatorios: false,
  };

  confirmarClave = '';

  readonly enviando = signal(false);
  readonly creado = signal(false);
  readonly error = signal('');

  registrar() {
    if (this.enviando() || this.creado()) {
      return;
    }

    this.error.set('');

    if (!this.datos.nombre.trim()) {
      this.error.set('Escribe tu nombre.');
      return;
    }

    if (this.datos.clave !== this.confirmarClave) {
      this.error.set('Las contraseñas no coinciden.');
      return;
    }

    this.enviando.set(true);

    const { correo, clave } = this.datos;
    const solicitud=this.negocio
      ? this.http.post('/api/negocios/registro',{cuenta:{...this.datos,nombre:(this.datos.nombre.trim()+' '+this.apellido.trim()).trim()},nombre:this.nombreLocal,categoria:this.categoria,sedes:this.sedes})
      : this.auth.registrar(this.datos);
    solicitud.subscribe({
      next: () => {
        this.datos.clave = '';
        this.confirmarClave = '';
        this.creado.set(true);
        if (this.negocio) {
          this.enviando.set(false);
          return;
        }
        this.auth.ingresar(correo, clave, 'CLIENTE').subscribe({
          next: () => {
            this.enviando.set(false);
            void this.router.navigateByUrl(this.volver, {replaceUrl: true});
          },
          error: () => {
            this.enviando.set(false);
            this.error.set('Tu cuenta está creada. Inicia sesión para continuar donde estabas.');
          }
        });
      },
      error: (respuesta: HttpErrorResponse) => {
        this.enviando.set(false);

        const mensaje = respuesta.error?.data?.mensaje;

        this.error.set(
          respuesta.status === 409
            ? 'No se pudo crear la cuenta con esos datos. Si ya tienes una, inicia sesión.'
            : typeof mensaje === 'string'
              ? mensaje
              : 'No pudimos crear tu cuenta. Revisa los datos e intenta nuevamente.',
        );
      },
    });
  }
}
