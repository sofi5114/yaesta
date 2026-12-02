export interface Negocio {
  id: number;
  nombre: string;
  categoria: string;
  distrito: string;
  direccion?: string;
  contacto?: string;
  foto?: string;
  capacidadSimultanea?: number;
  aceptaTurnos?: boolean;
  slug?: string;
  matrizId?: number | null;
  latitud?: number | null;
  longitud?: number | null;
}

export interface Respuesta<T> {
  status: string;
  data: T;
}