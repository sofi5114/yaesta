package pe.upn.yaesta.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import jakarta.validation.Valid;

import pe.upn.yaesta.model.Rol;
import pe.upn.yaesta.dto.Jsend;
import pe.upn.yaesta.dto.LoginRequest;
import pe.upn.yaesta.dto.LoginResponse;
import pe.upn.yaesta.dto.RegistroRequest;
import pe.upn.yaesta.dto.UsuarioResumen;
import pe.upn.yaesta.service.AuthService;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService servicio;

    private final pe.upn.yaesta.service.VerificacionCorreo verificacion;
    public AuthController(AuthService servicio, pe.upn.yaesta.service.VerificacionCorreo verificacion) {
        this.verificacion = verificacion;
        this.servicio = servicio;
    }

    @PostMapping("/registro")
    public ResponseEntity<Jsend<UsuarioResumen>> registrar(
            @Valid @RequestBody RegistroRequest request) {

        if (request.rol() != null && request.rol() != Rol.CLIENTE)
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST, "Registra tu local desde YAESTÁ Negocios.");
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(Jsend.success(servicio.registrar(request)));
    }

    public record Destino(@jakarta.validation.constraints.NotBlank @jakarta.validation.constraints.Email
        @jakarta.validation.constraints.Size(max=120) @jakarta.validation.constraints.Pattern(regexp="[^@\\s]+@[^@\\s]+[.][^@\\s.]+") String correo) {}
    @PostMapping("/codigo")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void codigo(@Valid @RequestBody Destino destino) { verificacion.enviar(destino.correo()); }

    @PostMapping("/negocios/login")
    public ResponseEntity<Jsend<LoginResponse>> ingresarNegocio(@Valid @RequestBody LoginRequest request) {
        return ResponseEntity.ok(Jsend.success(servicio.ingresar(request, Rol.NEGOCIO)));
    }

    @PostMapping("/login")
    public ResponseEntity<Jsend<LoginResponse>> ingresar(
            @Valid @RequestBody LoginRequest request) {

        return ResponseEntity.ok(
            Jsend.success(servicio.ingresar(request, Rol.CLIENTE))
        );
    }
}