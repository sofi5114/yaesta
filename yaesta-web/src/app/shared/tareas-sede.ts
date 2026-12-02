export const tareasSede = [
  {id: 'servicios', nombre: 'Servicios'},
  {id: 'productos', nombre: 'Productos'},
  {id: 'horarios', nombre: 'Horarios'},
  {id: 'promociones', nombre: 'Promociones'},
  {id: 'citas', nombre: 'Citas'},
] as const;
export type TareaSede = typeof tareasSede[number]['id'];
