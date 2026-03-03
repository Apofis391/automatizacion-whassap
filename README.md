# Automático WhatsApp (checklist + recordatorios)

Esto automatiza WhatsApp Web con `whatsapp-web.js` (no es API oficial) para:
- Enviar una **Encuesta (Poll)** de WhatsApp con varias opciones (tareas).
- Reenviar recordatorios en un horario.
- **Parar** los recordatorios cuando **tú (admin)** ya votaste **todas** las opciones de esa encuesta.

## Requisitos
- Windows 10/11
- Node.js LTS (ideal 18 o 20)
- WhatsApp en tu teléfono (para escanear QR)

## Instalación
En PowerShell, dentro de esta carpeta:

```powershell
npm install
```

Crea tu `.env` desde el ejemplo:

```powershell
Copy-Item .env.example .env
```

Edita `.env` y define al menos:
- `TIMEZONE=America/Guayaquil`
- `REMINDER_EVERY_HOURS` (2 o 3)

### Múltiples usuarios (recomendado)
Edita [data/recipients.json](data/recipients.json) para definir varios destinatarios con tareas distintas.

Ejemplo:
```json
[
  {
    "name": "Marcelo",
    "chat": "593978789942",
    "pollTitle": "Tareas Marcelo (hoy)",
    "tasks": ["Tarea A", "Tarea B", "Tarea C"]
  }
]
```

Cada destinatario recibe su propia encuesta con sus tareas.

Importante para que NO se confundan encuestas entre usuarios:
- Define `pollTitle` incluyendo el nombre del usuario, por ejemplo: `"Tareas Marcelo (hoy)"`.
- El bot manda 1 encuesta por destinatario (chat).

### Modo simple (un solo chat)
Si no quieres usar `recipients.json`, puedes usar:
- `TARGET_CHAT=593...`
- [data/tasks.json](data/tasks.json)

### Cómo poner TARGET_CHAT
- **Contacto (recomendado para empezar):** pon solo dígitos con código país.
  - Ej: `593995685525` (Ecuador)
- **Grupo:** necesitas el id que termina en `@g.us`.
  - Tip: inicia el bot, escribe `!debug` en ese chat, y el bot te responde con `from=...`.
  - Copia ese `from` como `TARGET_CHAT`.

## Ejecutar

```powershell
npm start
```

### Dejarlo encendido (Windows)
Opciones comunes:
- **En una ventana abierta:** deja corriendo `npm start`.
- **Con PM2 (si usas Node en producción):**
  - `npm i -g pm2`
  - `pm2 start src/index.js --name automatico-whatsapp`
  - `pm2 save`
  - `pm2 logs automatico-whatsapp`
- **Programador de tareas de Windows:** crea una tarea que ejecute `npm start` al iniciar sesión.

- Se abrirá un Chrome controlado por Puppeteer (por defecto `HEADLESS=0`).
- Escanea el QR en WhatsApp → **Dispositivos vinculados**.

## Cómo se marca “hecho”
Se marca directamente en la **Encuesta (Poll)** de WhatsApp, votando las opciones.

Importante:
- El bot **solo** considera tus votos (la cuenta que escaneó el QR) para detener recordatorios.
- Si otros votan, no detiene el recordatorio.

## Prueba rápida (cada 30 segundos)
En `.env`:
- `TEST_EVERY_SECONDS=30`

Esto manda recordatorios cada 30s para pruebas. Para producción, deja `TEST_EVERY_SECONDS=0`.

## Producción: recordatorio cada 2 horas (Ecuador)
En `.env`:
- `REMINDER_EVERY_HOURS=2`
- `START_HOUR=9`
- `END_HOUR=21`
- `TIMEZONE=America/Guayaquil`

## Evitar spam a todos a la vez (lotes)
Para que no envíe a todos los usuarios al mismo tiempo, el bot envía en lotes:
- `BATCH_SIZE=5` → envía a 5 usuarios
- `BATCH_DELAY_SECONDS=60` → espera 1 minuto y envía a los siguientes 5

Si tienes más de 5 usuarios, seguirá así sucesivamente hasta terminar.

## Editar tareas (modo simple)
Modifica [data/tasks.json](data/tasks.json):

```json
[
  {"id": 1, "title": "Llamar al cliente"},
  {"id": 2, "title": "Enviar reporte"}
]
```

## Notas importantes
- Esto **no es oficial**: WhatsApp puede cambiar WhatsApp Web y romper el bot.
- Mantén el proceso corriendo (por ejemplo, en una PC o servidor) para que los recordatorios sigan.
- Si cierras sesión de WhatsApp Web, tendrás que re-escanear.
