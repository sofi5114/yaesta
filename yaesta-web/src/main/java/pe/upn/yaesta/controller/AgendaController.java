package pe.upn.yaesta.controller;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import pe.upn.yaesta.service.AgendaService;

@RestController
@RequestMapping("/api/agenda")
public class AgendaController {
    private final AgendaService agenda;
    public AgendaController(AgendaService agenda){this.agenda=agenda;}

    public record Reserva(@Positive long servicio,@NotNull LocalDateTime inicio){}
    public record Horario(@NotNull LocalTime apertura,@NotNull LocalTime cierre){}
    public record Producto(Long id,@NotBlank @Size(max=100) String nombre,@NotNull @PositiveOrZero @Digits(integer=8,fraction=2) BigDecimal precio){}

    @GetMapping("/{id}/horario")
    public Object horario(@PathVariable long id){return agenda.horario(id);}
    @GetMapping("/{id}/productos")
    public Object productos(@PathVariable long id){return agenda.productos(id);}
    @GetMapping("/{id}/horas")
    public Object horas(@PathVariable long id,@AuthenticationPrincipal Long u,@RequestParam long servicio,@RequestParam LocalDate dia){
        return agenda.horas(id,u,servicio,dia);
    }
    @GetMapping("/{id}/siguiente-dia")
    public AgendaService.Disponibilidad siguiente(@PathVariable long id, @AuthenticationPrincipal Long u,
            @RequestParam long servicio, @RequestParam LocalDate dia) {
        return agenda.siguienteDia(id, u, servicio, dia, false);
    }

    @GetMapping("/{id}/gestion/siguiente-dia")
    public AgendaService.Disponibilidad siguientePrevia(@PathVariable long id, @AuthenticationPrincipal Long u,
            @RequestParam long servicio, @RequestParam LocalDate dia) {
        return agenda.siguienteDia(id, u, servicio, dia, true);
    }

    @PostMapping("/{id}/reservar")
    public Object reservar(@PathVariable long id,@AuthenticationPrincipal Long u,@Valid @RequestBody Reserva r){
        return agenda.reservar(id,u,r.servicio(),r.inicio());
    }
    @GetMapping("/mis-citas")
    public Object citas(@AuthenticationPrincipal Long u){return agenda.citas(u,null);}
    @DeleteMapping("/mis-citas/{id}")
    public void cancelar(@PathVariable long id,@AuthenticationPrincipal Long u){agenda.cancelar(u,id);}
    @GetMapping("/favoritos")
    public Object favoritos(@AuthenticationPrincipal Long u){return agenda.favoritos(u);}
    @PutMapping("/favoritos/{id}")
    public void favorito(@PathVariable long id,@AuthenticationPrincipal Long u,@RequestParam boolean guardar){agenda.favorito(u,id,guardar);}
    @GetMapping("/avisos")
    public Object avisos(@AuthenticationPrincipal Long u){return agenda.avisos(u);}
    @GetMapping("/{id}/gestion/citas")
    public Object agendaLocal(@PathVariable long id,@AuthenticationPrincipal Long u){return agenda.citas(u,id);}
    @GetMapping("/{id}/gestion/horas")
    public Object vistaPrevia(@PathVariable long id,@AuthenticationPrincipal Long u,@RequestParam long servicio,@RequestParam LocalDate dia) {
        return agenda.vistaPrevia(id,u,servicio,dia);
    }
    @GetMapping("/{id}/gestion/resumen")
    public Object resumen(@PathVariable long id,@AuthenticationPrincipal Long u) { return agenda.resumen(id,u); }
    @GetMapping("/{id}/gestion/actividad")
    public Object actividad(@PathVariable long id,@AuthenticationPrincipal Long u,@RequestParam(defaultValue="7") int dias){
        return agenda.actividad(id,u,dias);
    }
    public record Atencion(@Positive Long producto,@Min(1) @Max(999) int cantidad){}
    @PutMapping("/{id}/gestion/citas/{cita}/atencion")
    public void atender(@PathVariable long id,@PathVariable long cita,@AuthenticationPrincipal Long u,@Valid @RequestBody Atencion a){
        agenda.atender(id,u,cita,a.producto(),a.cantidad());
    }
    public record Resena(@Min(1) @Max(5) int estrellas,@NotNull @Size(max=350) String comentario){}
    @GetMapping("/mis-atenciones")
    public Object atenciones(@AuthenticationPrincipal Long u){return agenda.misAtenciones(u);}
    @PostMapping("/mis-atenciones/{cita}/resena")
    public void calificar(@PathVariable long cita,@AuthenticationPrincipal Long u,@Valid @RequestBody Resena r){
        agenda.calificar(cita,u,r.estrellas(),r.comentario());
    }
    @PutMapping("/{id}/gestion/horario")
    public void guardarHorario(@PathVariable long id,@AuthenticationPrincipal Long u,@Valid @RequestBody Horario h){
        agenda.horario(id,u,h.apertura(),h.cierre());
    }
    @PutMapping("/{id}/gestion/campana")
    public void activarCampana(@PathVariable long id,@AuthenticationPrincipal Long u){agenda.campaña(id,u);}
    @PutMapping("/{id}/gestion/productos")
    public void guardarProducto(@PathVariable long id,@AuthenticationPrincipal Long u,@Valid @RequestBody Producto p){
        agenda.producto(id,u,p.id(),p.nombre(),p.precio());
    }
}
