# Dios es Amor

App privada para la congregacion (se instala en el celular como una app).

- **Inicio**: versiculo del dia, proximos eventos, cumpleanos de hoy y muro con anuncios, testimonios y fotos. Los hermanos reaccionan con "Amen" y comentan.
- **Chat**: grupos por ministerio (General, Jovenes, Alabanza, Damas, Varones, Intercesion) y mensajes privados. Llegan en tiempo real.
- **Oracion**: peticiones (pueden ser anonimas) y boton "Orare por esto". Se marcan como "Dios respondio".
- **Agenda**: cultos, reuniones y actividades (con opcion de repetir cada semana) y cumpleanos del mes.
- **Predicas**: videos de YouTube con cita biblica y notas.
- **Miembros**: directorio, filtro por ministerio, invitacion por WhatsApp y herramientas del administrador.

## Super Admin, roles y permisos

- **Super Admin (uno solo):** la primera persona que se registra. Tiene todo y es el **unico** que asigna roles y permisos. Puede traspasar el cargo a otra persona (confirmando con su contrasena); el anterior queda como pastor.
- **Registros con aprobacion:** quien se registra queda "en espera" hasta que un pastor (o el Super Admin) lo aprueba.

| Rol | Permisos por defecto |
|---|---|
| Pastor | Todos: anuncios, eventos, predicas, grupos, moderar el muro, peticiones de oracion, ver telefonos, aprobar/suspender/gestionar miembros |
| Lider | Anuncios, eventos, predicas y grupos de chat |
| Miembro | Ninguno extra: publica testimonios y fotos, chatea y pide oracion |

El Super Admin puede dar o quitar cualquier permiso a cualquier persona (Miembros → ⋮ → Rol y permisos). Un pastor no puede gestionar a otro pastor ni al Super Admin.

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

Funciona con Node 20+ y **PostgreSQL** o **MySQL/MariaDB** (Dokploy, Railway, un VPS...). Usa el `Dockerfile`, define `CHURCH_NAME` y la conexion de una de estas formas:

```
# PostgreSQL
DATABASE_URL=postgresql://usuario:clave@host:5432/base
# MySQL / MariaDB
DATABASE_URL=mysql://usuario:clave@host:3306/base
# O datos sueltos (con DB_PORT=5432 se usa PostgreSQL)
DB_HOST=...  DB_PORT=5432  DB_DATABASE=...  DB_USERNAME=...  DB_PASSWORD=...
```

En PostgreSQL las tablas se crean en el schema `iglesia` (cambiable con `DB_SCHEMA`), asi no chocan con tablas antiguas de la misma base. Si la base exige SSL agrega `PGSSL=true`.

Si algo falla, abre `/api/health`: muestra a que host se intenta conectar y un consejo. Usa HTTPS para que se pueda instalar como app.

## Estructura

```
server.js        API (Express) + tiempo real (SSE)
db.js            conexion MySQL
schema.sql       tablas
public/          la app web (HTML, CSS, JS, iconos, service worker)
icons/           script para regenerar los iconos
```

Para cambiar colores o el logo, edita `public/css/styles.css` y `icons/make_icons.py`.

## Verificacion del telefono por WhatsApp

Al registrarse, la app puede enviar un codigo de 6 numeros por WhatsApp para comprobar que el numero es real. Se activa al definir estas variables (WhatsApp Cloud API de Meta):

| Variable | Valor |
|---|---|
| `WHATSAPP_TOKEN` | Token de acceso permanente (usuario del sistema en Meta Business) |
| `WHATSAPP_PHONE_ID` | "Identificador del numero de telefono" en WhatsApp > Configuracion de la API |
| `WHATSAPP_TEMPLATE` | Nombre de la plantilla de categoria **Autenticacion** (por defecto `codigo_verificacion`) |
| `WHATSAPP_LANG` | Idioma de la plantilla (por defecto `es`) |
| `WHATSAPP_COPY_BUTTON` | `0` si la plantilla no tiene boton "Copiar codigo" |

Sin esas variables el registro funciona igual que antes (solo con la aprobacion del pastor). `PHONE_VERIFY_DEBUG=1` sirve para probar: el codigo se escribe en el log del servidor en vez de enviarse.
