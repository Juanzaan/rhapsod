# Panel

[English](dashboard.md)

Abrir el panel en `http://127.0.0.1:8080/`. Para un servidor remoto, usar el túnel SSH de [despliegue](deployment.es.md). La consola reúne reproducción, cola, sonido, radio, usuarios del servidor, chat y diagnóstico.

## Inicio de sesión

El panel abre en su propia página de ingreso y pide `RHAPSOD_PANEL_USER` y `RHAPSOD_PANEL_PASSWORD`. Al ingresar se guarda una cookie de sesión por siete días. La sesión se mantiene tras reiniciar el bot, y cambiar el usuario o la contraseña cierra todas las sesiones. **Salir** cierra la sesión de este navegador. Si la sesión termina con una página abierta, el panel vuelve al ingreso y luego a esa misma página.

Los scripts, Prometheus y la aplicación de Windows siguen usando autenticación básica: `curl -u admin http://127.0.0.1:8080/api/health` funciona como antes.

## Reproducción y cola

La parte superior de la consola muestra la canción actual sobre un tanque de agua en movimiento. El nivel del agua sigue la posición de reproducción y el agua se calma cuando el bot está en pausa. Al cambiar de canción, el color nuevo inunda el panel y un título se derrite hasta formar el siguiente.

Cada persona tiene su propio color, calculado a partir de su nombre en TeamSpeak. Lo comparten sus canciones, sus mensajes del chat y su entrada en la lista de canales, y el panel toma el color de quien pidió la canción actual. El último color se guarda en este navegador y lo usan las demás páginas del panel.

**La noche** muestra la canción actual y la cola de izquierda a derecha, con la hora de inicio de cada pista y la hora en que termina la música. El ancho de cada bloque sigue la duración. Las pistas posteriores a una transmisión en vivo o a una sin duración conocida indican "Después", porque no se sabe cuándo empiezan. La flecha pasa una pista al primer lugar y la cruz la quita. Si la cola no entra, un enlace debajo indica cuántas pistas faltan y desplaza la tira.

Buscar por título, artista o enlace compatible. Seleccionar la casilla de próxima pista para insertar antes de la cola pendiente. Si falla una solicitud, el texto se conserva para repetirla. Anterior, pausa, salto, parada y volumen controlan la sesión compartida.

Cada botón indica que está trabajando hasta que el bot responde; mientras tanto, un segundo clic no hace nada. Detener también vacía la cola, así que con canciones en espera pregunta antes: el botón se pone rojo y un segundo clic dentro de los cuatro segundos confirma. Vaciar cola pregunta de la misma forma. Si no suena nada, el botón de saltar queda desactivado y el principal lleva al cuadro de búsqueda. El botón del parlante silencia el bot y recupera el volumen anterior. En la página de configuración, Descartar deshace todos los cambios sin guardar.

Cada canción en cola tiene un botón para escucharla ahora (pasa al primer lugar y se salta la actual; las demás se conservan), otro para que sea la próxima y otro para quitarla. Con el mouse también se pueden arrastrar para cambiar el orden. El historial muestra las canciones pasadas con un botón para agregarlas otra vez. La barra espaciadora pausa y reanuda, y `/` lleva al cuadro de búsqueda.

La página del servidor muestra a todas las personas conectadas; al pulsar una, el bot va a su canal. La página de configuración ofrece reiniciar el bot después de guardar y avisa antes de salir con cambios sin guardar. El asistente parte de la configuración actual, así que se puede repetir sin perderla.

Al pasar el cursor sobre la barra de progreso se muestra el tiempo de ese punto; pulsar para cambiar de posición. Con el foco en la barra, las flechas avanzan o retroceden cinco segundos; Inicio y Fin seleccionan los extremos. Las transmisiones sin duración conocida no admiten búsqueda de posición. Las barras del botón de pausa se mueven mientras el bot reproduce; son decorativas, no un espectro de audio.

La sección de sonido permite repetir, activar la reproducción automática y buscar radio. Listas y estadísticas utilizan el contexto de comandos del bot; no representan la biblioteca personal de un usuario TeamSpeak. Letras, historial y esas listas se muestran en la sección de salida.

## Fondo y movimiento

Elegir Niebla, Atardecer, Océano o Blanco en el selector de fondo al pie de cualquier página. El agua se dibuja localmente en un canvas; no hay imágenes externas, bibliotecas de animación ni solicitudes de seguimiento.

Si el panel pierde contacto con el bot, las secciones de reproducción, cola y servidor se ven en gris y el estado indica "Reconectando" hasta la siguiente actualización correcta.

El botón de movimiento detiene el agua, la animación del título y las transiciones entre páginas. Es el único control de movimiento: el panel no sigue la opción de reducir movimiento del sistema operativo. Las preferencias se guardan en este navegador, separadas de la configuración del bot, y las pestañas ocultas pausan la animación. Sin almacenamiento del navegador, los controles siguen funcionando durante la visita actual.

## Ajustes, comandos y asistente

Las demás páginas utilizan los mismos colores, agua y tipografía, y muestran la canción actual en el encabezado. Los ajustes se agrupan por servicio y se rotulan por su significado, con el nombre de la variable junto a cada etiqueta; los valores de solo lectura se identifican y los secretos ocultos se conservan. Los campos editados se marcan y la barra de guardado cuenta los cambios pendientes hasta guardarlos. Los comandos admiten búsqueda por nombre, alias o descripción, incluido `!` al principio; las coincidencias se resaltan y los argumentos requeridos se muestran completos. Pulsar un comando copia su nombre, por ejemplo `!radio`, al portapapeles. El asistente ofrece configuración guiada y acceso a la consola.

## Servidor y canales vacíos

La página del servidor muestra cantidades de canales y usuarios visibles, búsqueda, expansión y contracción y movimiento de canal accesible por teclado. La búsqueda conserva canales superiores como contexto. Los canales cuyo padre no está disponible aparecen en la raíz.

Los clientes de voz no pueden ejecutar `channellist` (el servidor responde `command not found`), por lo que Rhapsod lee la lista de canales que el servidor envía a cada cliente al entrar y sigue sus avisos cuando un canal se crea, cambia de nombre, se mueve o se borra. La lista trae todos los canales, incluidos los vacíos; por eso el panel muestra las mismas salas que un cliente normal. El panel aplica esos cambios en menos de un minuto; las entradas y los movimientos se ven de inmediato.

Si el panel informa una vista limitada, el servidor no envió la lista de canales y el árbol muestra solo los canales con usuarios visibles. No hace falta ningún permiso especial en el servidor. El botón de actualización vuelve a leer la instantánea actual.

## Verificación de páginas

Cambiar el ambiente y recargar para comprobar persistencia. Pausar el movimiento, recargar y confirmar que el agua queda quieta. Cerrar la sesión y confirmar que abrir `/settings` pide la contraseña y luego vuelve a esa página. En pantallas estrechas, las secciones se apilan y los controles siguen accesibles.

Comparar canal, cola y conexión con TeamSpeak. La prueba de YouTube es manual; un indicador sin probar no significa éxito. Las solicitudes del panel afectan a todos los oyentes.
