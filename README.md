# Mi Iglesia

App privada para la congregacion (se instala en el celular como una app).

- **Inicio**: versiculo del dia, proximos eventos, cumpleanos de hoy y muro con anuncios, testimonios y fotos. Los hermanos reaccionan con "Amen" y comentan.
- **Chat**: grupos por ministerio (General, Jovenes, Alabanza, Damas, Varones, Intercesion) y mensajes privados. Llegan en tiempo real.
- **Oracion**: peticiones (pueden ser anonimas) y boton "Orare por esto". Se marcan como "Dios respondio".
- **Agenda**: cultos, reuniones y actividades (con opcion de repetir cada semana) y cumpleanos del mes.
- **Predicas**: videos de YouTube con cita biblica y notas.
- **Miembros**: directorio, filtro por ministerio, invitacion por WhatsApp y herramientas del administrador.

## Roles

| Rol | Que puede hacer |
|---|---|
| Miembro | Publicar testimonios y fotos, chatear, pedir oracion |
| Lider | Ademas: anuncios, eventos, predicas, crear grupos de chat, borrar publicaciones |
| Pastor | Ademas: ver telefonos y gestionar todas las peticiones de oracion |
| Administrador | Ademas: cambiar roles, asignar claves temporales, eliminar miembros y grupos |

**La primera persona que se registra queda como administrador.**

## Correr en tu PC (Laragon)

1. Enciende MySQL en Laragon.
2. Copia `.env.example` como `.env` y cambia `CHURCH_NAME` por el nombre de tu iglesia.
3. En la carpeta del proyecto:
   ```
   npm install
   npm start
   ```
4. Abre http://localhost:3000 y registrate primero (quedaras como administrador).

La base de datos `mi_iglesia` y sus tablas se crean solas.

## Publicar en internet

Funciona con cualquier servidor con Node 20+ y MySQL o MariaDB (por ejemplo Dokploy, Railway o un VPS). Usa el `Dockerfile` y define `DATABASE_URL=mysql://usuario:clave@host:3306/mi_iglesia` y `CHURCH_NAME`. Usa HTTPS para que se pueda instalar como app.

## Estructura

```
server.js        API (Express) + tiempo real (SSE)
db.js            conexion MySQL
schema.sql       tablas
public/          la app web (HTML, CSS, JS, iconos, service worker)
icons/           script para regenerar los iconos
```

Para cambiar colores o el logo, edita `public/css/styles.css` y `icons/make_icons.py`.
