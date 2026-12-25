# Atelier HabitFlow

App de hábitos con cuenta en la nube (Firebase) que también funciona sin conexión. La misma cuenta sirve en el móvil y en el ordenador.

## Publicar
Sube todo el contenido de esta carpeta a la raíz del repositorio. `.github/workflows/pages.yml` ejecuta `build.mjs`, que copia la web a `dist/`, y la publica. También funciona sin ese flujo, con Pages en la rama `main` y la carpeta `/(root)`.

Si ya tenías publicada la versión anterior, la primera visita de cada dispositivo todavía puede mostrarla. Recarga una vez en cada uno. Tus datos se convierten solos y no se pierde ninguna marca.

## Archivos
- `index.html`: la página, con las vistas y los diálogos.
- `src/core.js`: la lógica, sin interfaz: fechas, rachas, estadísticas, coach y CSV.
- `src/app.js`: la interfaz.
- `src/sync.js`: cuenta y sincronización con Firebase.
- `src/auth.js`: cuenta local, solo si `src/firebase-config.js` está vacío.
- `src/styles.css`: diseño, modo oscuro, móvil e impresión.
- `sw.js`, `manifest.json`, `icons/`: instalación como aplicación y uso sin conexión.
- `vendor/`: Chart.js, Firebase y las tipografías, incluidos para no depender de otras webs.
- `src/duels.js` y `src/arena.js`: competiciones por código, perfil, niveles y trofeos. Los puntos y los límites se cambian en `DUEL` y `TIERS`, al principio de `src/core.js`.
- `admin.html`: página del creador, solo para consultar. `src/directory.js` guarda la ficha mínima que se ve en ella. Solo la puede usar la cuenta cuyo identificador está en `isCreator()`, en `firestore.rules`.
- `src/race.js` y `src/year.js`: la carrera animada y «Tu año en HabitFlow».
- `firestore.rules`: las reglas de seguridad, para copiarlas en Firebase.

- `privacidad.html`: borrador de la política de privacidad. **Antes de publicar, rellena quién es el responsable y su correo**, y que lo revise alguien que sepa de protección de datos si vas a tener usuarios.

## Sin cuenta
Quien entra por primera vez ve la presentación y puede empezar sin registrarse, con la tabla vacía. Lo que apunte se queda en su navegador y pasa a su cuenta cuando la crea.

## Configurar Firebase
En la consola del proyecto:
1. **Authentication → Sign-in method**: activa «Correo electrónico/contraseña».
2. **Firestore Database → Rules**: pega el contenido de `firestore.rules`, todo, sustituyendo lo que haya. Cada persona solo puede leer y escribir su documento; en las competiciones, cada jugador solo puede cambiar su parte. Sin estas reglas la sección Competir no funciona.
3. **Authentication → Settings → Authorized domains**: añade tu dominio, por ejemplo `tu-usuario.github.io`.

La `apiKey` de `src/firebase-config.js` es pública por diseño. Lo que protege los datos son las reglas.

## Cómo se guardan los datos
Cada usuario tiene un documento, `users/{uid}`:

| Campo | Contenido |
| --- | --- |
| `habitsById` | Hábitos por identificador: nombre, categoría, meta, frecuencia, días, cantidad, momento, hora, color, motivo, archivo y orden |
| `checks` | `mes-hábito-día: true` |
| `amounts` | Cantidad de los hábitos que se cuentan (vasos, páginas…), con la misma clave |
| `skips` | `mes-día: true` en los días de descanso |
| `plans` | Retos y rutinas, en texto JSON |
| `moods` | `mes-día: 1 a 5` |
| `notes` | `mes-día: texto` |
| `profile` | Nombre y fecha de alta |
| `habits` | Copia en el formato antiguo, por si un dispositivo sigue con la versión anterior |

El mes va de 0 a 11. Las claves sin año son de 2027, el formato original; los demás años lo llevan delante, por ejemplo `2028_0-3-15`.

Cada cambio sube solo lo que ha cambiado. Si dos dispositivos modifican exactamente lo mismo sin conexión, gana el último que se sube.

## Criterios
- **Racha**: días seguidos con alguna marca. Cruza meses y años. Los días de descanso y los días en que no toca nada no la rompen, y hoy tampoco mientras no acabe.
- **Cumplimiento**: cada hábito cuenta como máximo hasta su meta, así que uno no compensa a otro.
- **Cambiar la frecuencia**: las marcas anteriores se conservan y siguen contando.

## Recordatorios
La app no envía avisos. Los hábitos con hora se descargan como un archivo de calendario (`.ics`), y es el calendario quien avisa. Si cambias la hora, hay que volver a descargarlo.

## Coach
Sin clave responde con tus datos y sin conexión. Si pegas una clave de Gemini, la pregunta y un resumen de tus hábitos se envían a Google. El modelo se cambia en `GEMINI_MODEL`, en `src/app.js`.

## Al cambiar el código
Los archivos de `src/` se actualizan solos. Si cambias algo de `vendor/` o `icons/`, sube el número de `CACHE` en `sw.js`.

## Propio de esta versión
`src/variant.js` añade Plan (retos y rutinas con temporizador), Informe semanal y mensual, el buscador (Ctrl o ⌘ + K) y la tendencia de 30 días. Los cálculos están en `challengeStatus` y `report`, en `src/core.js`.

## Uso comercial
GitHub Pages no permite alojar un negocio en línea ni un servicio de pago. Si empiezas a cobrar, pasa la web a otro alojamiento, por ejemplo Firebase Hosting. Los archivos son los mismos.
