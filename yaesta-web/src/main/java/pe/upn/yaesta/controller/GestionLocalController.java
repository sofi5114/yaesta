package pe.upn.yaesta.controller;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import pe.upn.yaesta.service.NegocioService;

@RestController
@RequestMapping("/api/negocios")
public class GestionLocalController {
    private final JdbcTemplate db;
    private final NegocioService negocios;
    private final pe.upn.yaesta.service.AuthService auth;
    private final org.springframework.jdbc.core.simple.SimpleJdbcInsert insertar;

    public GestionLocalController(JdbcTemplate db, NegocioService negocios, pe.upn.yaesta.service.AuthService auth) {
        this.auth = auth;
        this.db = db;
        this.negocios = negocios;
        this.insertar = new org.springframework.jdbc.core.simple.SimpleJdbcInsert(db)
            .withTableName("negocio").usingGeneratedKeyColumns("id")
            .usingColumns("capacidad_simultanea","provincia_id","nombre","categoria","distrito","direccion","contacto","foto",
                "matriz_id","propietario_id","publicado","acepta_turnos","tolerancia_minutos");
    }

    private static final String TELEFONO = "(?:9[0-9]{8}|44[0-9]{6})";
    private static String numeroNacional(String valor) {
        if (valor == null) return null;
        return valor.trim().replaceFirst("^\\+51 *","").replaceAll("[ -]","").replaceFirst("^044","44");
    }

    public record Ficha(@NotBlank @Size(max=100) String nombre,
                        @NotBlank @Pattern(regexp="Restaurante|Cafetería|Barbería|Salón de uñas|Veterinaria|Taller|Lavandería|Servicios locales") String categoria,
                        @NotBlank @Size(max=60) String distrito,
                        @NotBlank @Size(max=200) String direccion,
                        @Pattern(regexp="(?:"+TELEFONO+")?", message="Ingresa un celular peruano o un fijo de Trujillo válido.") String contacto,
                        @NotBlank @Size(max=1000) @Pattern(regexp="(https://[^\\s]+|/images/locales/[a-zA-Z0-9._-]+)") String foto,
                        Long matrizId, @Min(1) Integer capacidadSimultanea) {
        public Ficha { contacto=numeroNacional(contacto); }
    }

    private int provincia(String distrito) {
        return db.query("""
            SELECT d.provincia_id FROM distrito d JOIN provincia p ON p.id=d.provincia_id
            WHERE d.nombre=? AND p.habilitada=1
            """, (r,i)->r.getInt(1),distrito.trim()).stream().findFirst().orElseThrow(()->
            new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,"Elige un distrito de cobertura."));
    }
    @GetMapping("/vista-previa-url")
    public java.util.Map<String,String> vistaPreviaUrl(@RequestParam @Size(max=100) String nombre,
            @RequestParam @Size(max=60) String distrito, @RequestParam @Size(max=200) String direccion) {
        String slug = db.queryForObject("EXEC dbo.asignar_url_local NULL, ?, ?, ?", String.class,
                nombre.trim(), distrito.trim(), direccion.trim());
        return java.util.Map.of("slug",slug);
    }

    @GetMapping("/distritos")
    public Object distritos() {
        return db.queryForList("SELECT d.nombre FROM distrito d JOIN provincia p ON p.id=d.provincia_id WHERE p.habilitada=1 ORDER BY d.nombre",String.class);
    }
    @GetMapping("/indice-servicios")
    public Object indice() {
        return db.queryForList("""
            SELECT s.id,s.negocio_id AS sede,s.nombre FROM servicio s JOIN negocio n ON n.id=s.negocio_id
            JOIN provincia p ON p.id=n.provincia_id WHERE p.habilitada=1 AND n.publicado=1 AND s.activo=1 ORDER BY s.nombre,s.id
            """);
    }
    public record SedeInicial(@NotBlank @Size(max=60) String distrito,
                              @NotBlank @Size(max=200) String direccion,
                              @NotBlank @Pattern(regexp=TELEFONO, message="Ingresa un celular peruano o un fijo de Trujillo válido.") String telefono) {
        public SedeInicial { telefono=numeroNacional(telefono); }
    }
    public record Alta(@NotNull @Valid pe.upn.yaesta.dto.RegistroRequest cuenta,
                       @NotBlank @Size(max=100) String nombre, @NotBlank String categoria,
                       @NotEmpty java.util.List<@NotNull @Valid SedeInicial> sedes) {}

    @PostMapping("/registro")
    @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    @Transactional
    public Object registrarNegocio(@Valid @RequestBody Alta alta) {
        String foto = switch (alta.categoria()) {
            case "Restaurante" -> "puerto.jpg";
            case "Cafetería" -> "polo.jpg";
            case "Barbería" -> "melo.jpg";
            case "Salón de uñas" -> "salon.jpg";
            case "Veterinaria" -> "golf.webp";
            case "Taller" -> "inca.jpg";
            case "Lavandería" -> "balta.jpg";
            case "Servicios locales" -> "firenze.jpg";
            default -> throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_REQUEST,"Selecciona un tipo de negocio válido.");
        };
        if (alta.cuenta().rol() != pe.upn.yaesta.model.Rol.NEGOCIO)
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,"Se requiere una cuenta de propietario.");
        for (var sede : alta.sedes()) provincia(sede.distrito());
        var titular = auth.registrar(alta.cuenta());
        Long matriz = null;
        for (var sede : alta.sedes()) {
            var ficha = new Ficha(alta.nombre().trim(),alta.categoria(),sede.distrito(),sede.direccion(),
                    sede.telefono().trim(),"/images/locales/"+foto,matriz,1);
            long id = crear(titular.id(),ficha);
            if (matriz == null) matriz = id;
        }
        return java.util.Map.of("sedePrincipal",matriz);
    }

    @PostMapping
    @Transactional
    public long crear(@AuthenticationPrincipal Long usuario, @Valid @RequestBody Ficha ficha) {
        Long matriz = ficha.matrizId();
        if (matriz != null) {
            var principal = negocios.obtenerDelPropietario(matriz, usuario);
            if (principal.getMatrizId() != null) matriz = principal.getMatrizId();
        }
        var datos = new org.springframework.jdbc.core.namedparam.MapSqlParameterSource()
            .addValue("provincia_id", provincia(ficha.distrito()))
            .addValue("capacidad_simultanea", ficha.capacidadSimultanea()==null ? 1 : ficha.capacidadSimultanea())
            .addValue("nombre", ficha.nombre().trim()).addValue("categoria", ficha.categoria().trim())
            .addValue("distrito", ficha.distrito().trim()).addValue("direccion", ficha.direccion().trim())
            .addValue("contacto", ficha.contacto()).addValue("foto", ficha.foto())
            .addValue("matriz_id", matriz, java.sql.Types.BIGINT).addValue("propietario_id", usuario)
            .addValue("publicado", true).addValue("acepta_turnos", false).addValue("tolerancia_minutos", 5);
        long id = insertar.executeAndReturnKey(datos).longValue();
        db.update("INSERT INTO agenda_local (negocio_id,apertura,cierre,promo_hasta) VALUES (?,?,?,?)",id,
            java.sql.Time.valueOf("09:00:00"), java.sql.Time.valueOf("18:00:00"), java.sql.Date.valueOf("2000-01-01"));
        return id;
    }

    @PutMapping("/{id}")
    @Transactional
    public void editar(@AuthenticationPrincipal Long usuario, @PathVariable long id, @Valid @RequestBody Ficha f) {
        negocios.obtenerDelPropietario(id, usuario);
        db.update("UPDATE negocio SET latitud=CASE WHEN direccion=? AND distrito=? THEN latitud END, longitud=CASE WHEN direccion=? AND distrito=? THEN longitud END, provincia_id=?,nombre=?,categoria=?,distrito=?,direccion=?,contacto=?,foto=?,capacidad_simultanea=COALESCE(?,capacidad_simultanea) WHERE id=?",
            f.direccion().trim(), f.distrito().trim(), f.direccion().trim(), f.distrito().trim(),
            provincia(f.distrito()),f.nombre().trim(),f.categoria().trim(),f.distrito().trim(),f.direccion().trim(),f.contacto(),f.foto(),f.capacidadSimultanea(),id);
    }
}
