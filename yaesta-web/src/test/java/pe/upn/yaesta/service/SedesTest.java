package pe.upn.yaesta.service;

import static org.assertj.core.api.Assertions.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;
import pe.upn.yaesta.controller.GestionLocalController;
import pe.upn.yaesta.controller.GestionLocalController.Ficha;
import pe.upn.yaesta.model.*;
import pe.upn.yaesta.repository.UsuarioRepository;

@SpringBootTest
@ActiveProfiles("test")
class SedesTest {
    @Autowired GestionLocalController gestion;
    @Autowired NegocioService negocios;
    @Autowired JdbcTemplate db;
    @Autowired UsuarioRepository usuarios;

    private Ficha ficha(String nombre, Long matriz) {
        return new Ficha(nombre,"Barbería","Trujillo","Calle 123","","https://example.org/local.jpg",matriz,1);
    }

    @Test void propietarioAdministraSoloSusSedes() {
        db.execute("CREATE TABLE IF NOT EXISTS provincia(id int primary key,habilitada bit)");
        db.execute("CREATE TABLE IF NOT EXISTS distrito(provincia_id int,nombre varchar(60))");
        db.execute("ALTER TABLE negocio ADD COLUMN IF NOT EXISTS provincia_id int");
        db.execute("MERGE INTO provincia KEY(id) VALUES(1,1)");
        db.execute("MERGE INTO distrito KEY(provincia_id,nombre) VALUES(1,'Trujillo')");
        db.execute("CREATE TABLE IF NOT EXISTS agenda_local(negocio_id bigint primary key, apertura time,cierre time,promo_hasta date)");
        long titular = usuarios.save(new Usuario("Dueña",UUID.randomUUID()+"@test.local","hash",Rol.NEGOCIO)).getId();
        long otro = usuarios.save(new Usuario("Otro",UUID.randomUUID()+"@test.local","hash",Rol.NEGOCIO)).getId();
        long principal = gestion.crear(titular,ficha("Principal",null));
        long sede = gestion.crear(titular,ficha("Segunda sede",principal));
        gestion.editar(titular,sede,ficha("Sede Norte",principal));
        assertThat(negocios.buscar(sede).nombre()).isEqualTo("Sede Norte");
        assertThat(negocios.buscar(sede).matrizId()).isEqualTo(principal);
        assertThat(negocios.misNegocios(titular)).hasSize(2);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM agenda_local WHERE negocio_id=?",Integer.class,sede)).isEqualTo(1);
        assertThatThrownBy(()->gestion.editar(otro,sede,ficha("Ajena",null))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(()->gestion.crear(otro,ficha("Ajena",principal))).isInstanceOf(ResponseStatusException.class);
    }
}
