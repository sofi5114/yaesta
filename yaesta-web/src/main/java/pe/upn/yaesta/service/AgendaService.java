package pe.upn.yaesta.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.util.*;
import pe.upn.yaesta.repository.NegocioRepository;
import pe.upn.yaesta.repository.UsuarioRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
@Transactional(readOnly = true)
public class AgendaService {
    private final JdbcTemplate db;
    private final NegocioService negocios;
    private static final ZoneId LIMA = ZoneId.of("America/Lima");

    private final NegocioRepository locales;
    private final UsuarioRepository usuarios;

    public AgendaService(JdbcTemplate db, NegocioService negocios, NegocioRepository locales, UsuarioRepository usuarios) {
        this.locales=locales;
        this.usuarios=usuarios;
        this.db = db;
        this.negocios = negocios;
    }

    public record Horario(LocalTime apertura, LocalTime cierre, LocalDate promoHasta) {}
    public record ServicioCita(int minutos, BigDecimal precio) {}
    public record Intervalo(LocalDateTime inicio, LocalDateTime fin, boolean delCliente) {
        boolean cruza(LocalDateTime desde, LocalDateTime hasta) {
            return inicio.isBefore(hasta) && fin.isAfter(desde);
        }
    }

    public Horario horario(long id) {
        return db.query("SELECT apertura,cierre,promo_hasta FROM agenda_local WHERE negocio_id=?",
            (r,i)->new Horario(r.getTime(1).toLocalTime(),r.getTime(2).toLocalTime(),r.getDate(3).toLocalDate()),id)
            .stream().findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Este local aún no tiene agenda"));
    }

    boolean colaEnHorario(long sede, LocalTime horaPeru) {
        return db.query("SELECT apertura,cierre FROM agenda_local WHERE negocio_id=?",
            (fila, indice) -> !horaPeru.isBefore(fila.getTime(1).toLocalTime())
                && horaPeru.isBefore(fila.getTime(2).toLocalTime()), sede)
            .stream().findFirst().orElse(false);
    }

    private ServicioCita servicio(long local,long id) {
        return db.query("SELECT duracion_minutos,precio FROM servicio WHERE negocio_id=? AND id=? AND activo=1",
            (r,i)->new ServicioCita(r.getInt(1),r.getBigDecimal(2)), local,id)
            .stream().findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Servicio no disponible"));
    }

    public List<String> horas(long local,long cliente,long servicioId,LocalDate dia) {
        return horas(local,cliente,servicio(local,servicioId),dia);
    }

    private List<String> horas(long local,long cliente,ServicioCita servicio,LocalDate dia) {
        LocalDateTime ahora=LocalDateTime.now(LIMA);
        if(dia.isBefore(ahora.toLocalDate()) || dia.isAfter(ahora.toLocalDate().plusDays(90))) return List.of();
        return opciones(dia, ahora, horario(local), servicio.minutos(), capacidad(local),
            ocupadas(local, cliente, dia, dia));
    }

    public record Disponibilidad(LocalDate dia, List<String> horas) {}

    public Disponibilidad siguienteDia(long local, long cliente, long servicioId, LocalDate dia, boolean gestion) {
        if (gestion) negocios.obtenerDelPropietario(local, cliente);
        var ahora = LocalDateTime.now(LIMA);
        var hoy = ahora.toLocalDate();
        var limite = hoy.plusDays(90);
        if (dia.isBefore(hoy) || !dia.isBefore(limite)) return new Disponibilidad(null, List.of());
        var inicio = dia.plusDays(1);
        var jornada = horario(local);
        var servicio = servicio(local, servicioId);
        int capacidad = capacidad(local);
        var reservas = ocupadas(local, cliente, inicio, limite);
        for (var fecha = inicio; !fecha.isAfter(limite); fecha = fecha.plusDays(1)) {
            var desde = fecha.atStartOfDay();
            var hasta = fecha.plusDays(1).atStartOfDay();
            var delDia = reservas.stream().filter(r -> r.cruza(desde, hasta)).toList();
            var horas = opciones(fecha, ahora, jornada, servicio.minutos(), capacidad, delDia);
            if (!horas.isEmpty()) return new Disponibilidad(fecha, horas);
        }
        return new Disponibilidad(null, List.of());
    }

    private List<Intervalo> ocupadas(long local, long cliente, LocalDate primero, LocalDate ultimo) {
        return db.query("""
            SELECT inicio,fin,cliente_id FROM cita WHERE cancelada=0 AND (negocio_id=? OR cliente_id=?)
            AND inicio<? AND fin>?
            """,(r,i)->new Intervalo(r.getTimestamp(1).toLocalDateTime(),r.getTimestamp(2).toLocalDateTime(), r.getLong(3)==cliente),
            local,cliente,ultimo.plusDays(1).atStartOfDay(),primero.atStartOfDay());
    }

    private List<String> opciones(LocalDate dia, LocalDateTime ahora, Horario horario, int duracion, int capacidad, List<Intervalo> ocupadas) {
        List<String> opciones=new ArrayList<>();
        for(var inicio=dia.atTime(horario.apertura()); !inicio.plusMinutes(duracion).isAfter(dia.atTime(horario.cierre())); inicio=inicio.plusMinutes(15)) {
            var desde=inicio;
            if(desde.isAfter(ahora) && hayCupo(desde, desde.plusMinutes(duracion), capacidad, ocupadas))
                opciones.add(desde.toLocalTime().toString());
        }
        return opciones;
    }

    private int capacidad(long local) {
        return db.queryForObject("SELECT capacidad_simultanea FROM negocio WHERE id=?",Integer.class,local);
    }

    static boolean hayCupo(LocalDateTime desde, LocalDateTime hasta, int capacidad, List<Intervalo> reservas) {
        // Intervalos [inicio,fin): una atención que termina libera su plaza en ese instante.
        var cambios = new TreeMap<LocalDateTime,Integer>();
        for (var reserva : reservas) {
            if (!reserva.cruza(desde,hasta)) continue;
            if (reserva.delCliente()) return false;
            var inicio = reserva.inicio().isBefore(desde) ? desde : reserva.inicio();
            cambios.merge(inicio, 1, Integer::sum);
            cambios.merge(reserva.fin(), -1, Integer::sum);
        }
        int ocupacion = 0;
        for (int cambio : cambios.values()) {
            ocupacion += cambio;
            if (ocupacion >= capacidad) return false;
        }
        return true;
    }

    @Transactional
    public Map<String,Object> reservar(long local,long cliente,long servicioId,LocalDateTime inicio) {
        // Orden fijo de bloqueo. Dos clientes compiten por el local y un cliente por su propia agenda.
        usuarios.bloquearPorId(cliente).orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Cliente no encontrado"));
        bloquearLocal(local);
        var s=servicio(local,servicioId);
        if(!horas(local,cliente,s,inicio.toLocalDate()).contains(inicio.toLocalTime().toString()))
            throw new ResponseStatusException(CONFLICT,"La hora ya no está disponible. Elige otra.");
        int descuento=inicio.toLocalDate().isAfter(horario(local).promoHasta()) ? 0 : porcentaje(cliente,local);
        var precio=s.precio().multiply(BigDecimal.valueOf(100-descuento)).movePointLeft(2).setScale(2,RoundingMode.HALF_UP);
        db.update("INSERT INTO cita(negocio_id,cliente_id,servicio_id,inicio,fin,precio,descuento) VALUES(?,?,?,?,?,?,?)",
            local,cliente,servicioId,inicio,inicio.plusMinutes(s.minutos()),precio,descuento);
        return Map.of("inicio",inicio,"precio",precio,"descuento",descuento);
    }

    private void bloquearLocal(long local) {
        if(locales.bloquearPorId(local).filter(n->n.getPublicado()).isEmpty())
            throw new ResponseStatusException(NOT_FOUND,"Agenda no disponible");
    }

    private int porcentaje(long cliente,long local) {
        int plus=db.queryForObject("""
            SELECT COUNT(*) FROM favorito f JOIN membresia m ON m.usuario_id=f.cliente_id AND m.negocio_id IS NULL
            WHERE f.cliente_id=? AND f.negocio_id=? AND m.inicio<=? AND m.fin>?
            """,Integer.class,cliente,local,LocalDateTime.now(LIMA),LocalDateTime.now(LIMA));
        return plus>0 ? 15 : 10;
    }

    public List<Map<String,Object>> avisos(long cliente) {
        return db.queryForList("""
            SELECT TOP(12) n.id,n.nombre,n.categoria,CONVERT(char(10),a.promo_hasta,23) hasta,
              CASE WHEN f.cliente_id IS NOT NULL AND m.id IS NOT NULL THEN 15 ELSE 10 END descuento
            FROM agenda_local a JOIN negocio n ON n.id=a.negocio_id
            LEFT JOIN favorito f ON f.negocio_id=n.id AND f.cliente_id=?
            LEFT JOIN membresia m ON m.usuario_id=? AND m.negocio_id IS NULL AND m.inicio<=? AND m.fin>?
            WHERE n.publicado=1 AND a.promo_hasta>=? ORDER BY descuento DESC,n.id
            """,cliente,cliente,LocalDateTime.now(LIMA),LocalDateTime.now(LIMA),LocalDate.now(LIMA));
    }

    private List<Map<String,Object>> formatearFechas(List<Map<String,Object>> filas) {
        var formato=java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
        for(var fila:filas){
            var valor=fila.get("inicio");
            var fecha=valor instanceof java.sql.Timestamp ts ? ts.toLocalDateTime() : (LocalDateTime)valor;
            fila.put("inicio",fecha.format(formato));
        }
        return filas;
    }

    public List<Map<String,Object>> citas(long usuario,Long local) {
        if(local!=null) negocios.obtenerDelPropietario(local,usuario);
        return formatearFechas(db.queryForList("""
            SELECT c.id,n.nombre local,s.nombre servicio,u.nombre cliente,c.inicio,c.precio
            FROM cita c JOIN negocio n ON n.id=c.negocio_id JOIN servicio s ON s.id=c.servicio_id JOIN usuario u ON u.id=c.cliente_id
            WHERE cancelada=0 AND c.atendida_en IS NULL AND c.fin>? AND
            """+(local==null?" c.cliente_id=?":" c.negocio_id=?")+" ORDER BY c.inicio",LocalDateTime.now(LIMA),local==null?usuario:local));
    }

    public List<String> vistaPrevia(long local,long propietario,long servicio,LocalDate dia) {
        negocios.obtenerDelPropietario(local,propietario);
        return horas(local,propietario,servicio,dia);
    }
    public Map<String,Object> resumen(long local,long propietario) {
        negocios.obtenerDelPropietario(local,propietario);
        var hoy=LocalDate.now(LIMA).atStartOfDay();
        return db.queryForMap("""
            SELECT (SELECT COUNT(*) FROM cita WHERE negocio_id=? AND cancelada=0 AND inicio>=? AND inicio<?) citas,
                COUNT(CASE WHEN estado='EN_ESPERA' THEN 1 END) espera,
                COUNT(CASE WHEN estado='ATENDIDO' AND fin_en>=? AND fin_en<? THEN 1 END) atendidos,
                COUNT(CASE WHEN estado='CANCELADO' AND fin_en>=? AND fin_en<? THEN 1 END) cancelados,
                COUNT(CASE WHEN estado='AUSENTE' AND fin_en>=? AND fin_en<? THEN 1 END) ausentes
            FROM turno WHERE negocio_id=?
            """,local,hoy,hoy.plusDays(1),hoy,hoy.plusDays(1),hoy,hoy.plusDays(1),hoy,hoy.plusDays(1),local);
    }

    public Map<String,Object> actividad(long local,long propietario,int dias) {
        negocios.obtenerDelPropietario(local,propietario);
        if (dias!=1 && dias!=7 && dias!=30) throw new ResponseStatusException(BAD_REQUEST,"Periodo inválido");
        var hoy=LocalDate.now(LIMA);
        var desde=hoy.minusDays(dias-1).atStartOfDay();
        var hasta=hoy.plusDays(1).atStartOfDay();
        var reservas=db.queryForList("""
            SELECT c.id, c.inicio, u.nombre cliente,s.nombre servicio,c.precio,
                   CASE WHEN c.cancelada=1 THEN 'Cancelada' WHEN c.atendida_en IS NOT NULL THEN 'Atendida'
                        ELSE 'Programada' END estado,
                   CASE WHEN c.cancelada=0 AND c.atendida_en IS NULL AND c.inicio<=? THEN 1 ELSE 0 END disponible,
                   r.estrellas,r.comentario
            FROM cita c JOIN servicio s ON s.id=c.servicio_id JOIN usuario u ON u.id=c.cliente_id
            LEFT JOIN resena_cita r ON r.cita_id=c.id
            WHERE c.negocio_id=? AND c.inicio>=? AND c.inicio<? ORDER BY c.inicio DESC,c.id DESC
            """,LocalDateTime.now(LIMA),local,desde,hasta);
        var compras=db.queryForList("""
            SELECT c.id cita,u.nombre cliente,p.nombre producto,v.cantidad,v.precio_unitario precio
            FROM compra_cita v JOIN cita c ON c.id=v.cita_id JOIN producto p ON p.id=v.producto_id
            JOIN usuario u ON u.id=c.cliente_id
            WHERE c.negocio_id=? AND c.inicio>=? AND c.inicio<? ORDER BY c.inicio DESC,p.nombre
            """,local,desde,hasta);
        return Map.of("sede",local,"reservas",formatearFechas(reservas),"compras",compras,"hoy",hoy.toString());
    }

    @Transactional
    public void atender(long local,long propietario,long cita,Long producto,int cantidad) {
        negocios.obtenerDelPropietario(local,propietario);
        var ahora=LocalDateTime.now(LIMA);
        int cambios=db.update("""
            UPDATE cita SET atendida_en=? WHERE id=? AND negocio_id=? AND cancelada=0
            AND atendida_en IS NULL AND inicio<=?
            """,ahora,cita,local,ahora);
        if(cambios!=1) throw new ResponseStatusException(CONFLICT,"La reserva no está disponible para atención.");
        if(producto!=null && db.update("""
            INSERT INTO compra_cita(cita_id,negocio_id,producto_id,cantidad,precio_unitario)
            SELECT ?,negocio_id,id,?,precio FROM producto WHERE negocio_id=? AND id=?
            """,cita,cantidad,local,producto)!=1)
            throw new ResponseStatusException(BAD_REQUEST,"El producto debe pertenecer a la sede.");
    }

    public List<Map<String,Object>> misAtenciones(long cliente) {
        return formatearFechas(db.queryForList("""
            SELECT c.id,n.nombre local,s.nombre servicio,c.inicio,r.estrellas
            FROM cita c JOIN negocio n ON n.id=c.negocio_id JOIN servicio s ON s.id=c.servicio_id
            LEFT JOIN resena_cita r ON r.cita_id=c.id
            WHERE c.cliente_id=? AND c.atendida_en IS NOT NULL ORDER BY c.inicio DESC,c.id DESC
            """,cliente));
    }

    @Transactional
    public void calificar(long cita,long cliente,int estrellas,String comentario) {
        if(db.update("""
            INSERT INTO resena_cita(cita_id,estrellas,comentario)
            SELECT c.id,?,? FROM cita c WITH (UPDLOCK,HOLDLOCK)
            WHERE c.id=? AND c.cliente_id=? AND c.atendida_en IS NOT NULL AND NOT EXISTS
            (SELECT 1 FROM resena_cita WHERE cita_id=c.id)
            """,estrellas,comentario.trim(),cita,cliente)!=1)
            throw new ResponseStatusException(CONFLICT,"La cita no está disponible para calificar.");
    }

    @Transactional
    public void cancelar(long cliente,long id) {
        if(db.update("UPDATE cita SET cancelada=1 WHERE id=? AND cliente_id=? AND cancelada=0 AND inicio>?",id,cliente,LocalDateTime.now(LIMA))==0)
            throw new ResponseStatusException(CONFLICT,"No se pudo cancelar esta cita");
    }

    @Transactional
    public void horario(long id,long usuario,LocalTime abre,LocalTime cierra) {
        negocios.obtenerDelPropietario(id,usuario);
        bloquearLocal(id);
        if(!abre.isBefore(cierra) || abre.getSecond()!=0 || cierra.getSecond()!=0)
            throw new ResponseStatusException(BAD_REQUEST,"Revisa el horario de apertura y cierre");
        if(db.queryForObject("SELECT COUNT(*) FROM cita WHERE negocio_id=? AND cancelada=0 AND fin>? AND (CAST(inicio AS time)<? OR CAST(fin AS time)>?)",
            Integer.class,id,LocalDateTime.now(LIMA),abre,cierra)>0)
            throw new ResponseStatusException(CONFLICT,"Hay citas confirmadas fuera de ese horario");
        db.update("UPDATE agenda_local SET apertura=?,cierre=? WHERE negocio_id=?",abre,cierra,id);
    }

    @Transactional
    public void campaña(long id,long usuario) {
        negocios.obtenerDelPropietario(id,usuario);
        db.update("UPDATE agenda_local SET promo_hasta=? WHERE negocio_id=?",LocalDate.now(LIMA).plusDays(6),id);
    }

    public List<Map<String,Object>> productos(long id) {
        return db.queryForList("SELECT id,nombre,precio FROM producto WHERE negocio_id=? ORDER BY nombre",id);
    }

    @Transactional
    public void producto(long id,long usuario,Long producto,String nombre,BigDecimal precio) {
        negocios.obtenerDelPropietario(id,usuario);
        if(producto==null) db.update("INSERT INTO producto(negocio_id,nombre,precio) VALUES(?,?,?)",id,nombre.trim(),precio);
        else if(db.update("UPDATE producto SET nombre=?,precio=? WHERE id=? AND negocio_id=?",nombre.trim(),precio,producto,id)==0)
            throw new ResponseStatusException(NOT_FOUND,"Producto no encontrado");
    }

    public List<Long> favoritos(long cliente) {
        return db.queryForList("SELECT negocio_id FROM favorito WHERE cliente_id=? ORDER BY negocio_id",Long.class,cliente);
    }

    @Transactional
    public void favorito(long cliente,long local,boolean guardar) {
        negocios.buscarPorId(local);
        if(guardar) db.update("""
          INSERT INTO favorito(cliente_id,negocio_id) SELECT ?,? WHERE NOT EXISTS
          (SELECT 1 FROM favorito WITH (UPDLOCK,HOLDLOCK) WHERE cliente_id=? AND negocio_id=?)
          """,cliente,local,cliente,local);
        else db.update("DELETE FROM favorito WHERE cliente_id=? AND negocio_id=?",cliente,local);
    }
}
