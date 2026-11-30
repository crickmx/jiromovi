const fs = require('fs');
const path = require('path');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { SessionManager } = require('./sessionManager');
const { SupabaseSync } = require('./supabaseSync');

const app = express();
app.use(express.json({ limit: '50mb' }));

const PORT = process.env.PORT || 3100;
const API_KEY = process.env.API_KEY;
const ADMIN_API_KEY = process.env.ADMIN_API_KEY;

if (!API_KEY) {
  console.error('FATAL: API_KEY is required. Refusing to start without an API key.');
  process.exit(1);
}

if (!ADMIN_API_KEY) {
  console.error('FATAL: ADMIN_API_KEY is required. Refusing to start without a separate admin API key.');
  process.exit(1);
}

if (API_KEY === ADMIN_API_KEY) {
  console.error('FATAL: ADMIN_API_KEY must be different from API_KEY.');
  process.exit(1);
}

const sessionManager = new SessionManager();
const supabaseSync = new SupabaseSync();

// Latido: cada minuto comprueba que las sesiones que dicen 'connected' tengan
// el socket realmente abierto. Sin esto, una caída que no dispara
// `connection.update` deja WhatsApp mudo y la pantalla diciendo "conectado".
setInterval(() => {
  sessionManager.vigilarSesiones(supabaseSync).catch((err) => {
    console.error('[Vigilante] error:', err.message);
  });
}, 60 * 1000);

const limiterOptions = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
};
app.use(rateLimit({
  ...limiterOptions,
  windowMs: 60 * 1000,
  limit: 120,
}));

const sensitiveRouteLimiter = rateLimit({
  ...limiterOptions,
  windowMs: 60 * 1000,
  limit: 20,
});

// Auth middleware
function auth(req, res, next) {
  const key = req.headers['x-api-key'] || req.headers['apikey'];
  if (key !== API_KEY) {
    return res.status(401).json({ error: 'Invalid API key' });
  }
  next();
}

function adminAuth(req, res, next) {
  const key = req.headers['x-api-key'] || req.headers['apikey'];
  if (key !== ADMIN_API_KEY) {
    return res.status(401).json({ error: 'Invalid admin API key' });
  }
  next();
}

// Health check
/**
 * ¿Cuántas sesiones tienen credenciales en disco? Sirve para saber si un
 * reinicio del contenedor se comió la vinculación de WhatsApp: si tras
 * reconectar vale 0, el disco del servicio no es persistente y cada deploy
 * obliga a escanear el QR otra vez.
 */
function credencialesEnDisco() {
  try {
    const dir = path.join(process.cwd(), 'sessions');
    if (!fs.existsSync(dir)) return { dir_existe: false, sesiones_con_creds: 0 };
    const conCreds = fs.readdirSync(dir).filter((u) => {
      try { return fs.existsSync(path.join(dir, u, 'creds.json')); } catch { return false; }
    });
    return { dir_existe: true, sesiones_con_creds: conCreds.length };
  } catch (error) {
    return { error: error.message };
  }
}

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    sessions: sessionManager.getActiveCount(),
    uptime: process.uptime(),
    storage: credencialesEnDisco(),
    // Marca de despliegue: si no aparece en /health, Railway sigue con la
    // versión anterior y los cambios del servidor no están corriendo.
    build: '2026-11-30-socket-instrumentado',
  });
});

// Get session status
app.get('/session/:userId/status', auth, (req, res) => {
  const { userId } = req.params;
  const session = sessionManager.getSession(userId);
  if (!session) {
    return res.json({ status: 'no_session', connected: false });
  }
  res.json({
    status: session.status,
    connected: session.status === 'connected',
    phone: session.phone || null,
    name: session.name || null,
    connectedAt: session.connectedAt || null,
    // Diagnóstico: un socket "abierto" que no recibe ningún evento no entrega
    // mensajes aunque diga 'connected'.
    ws_abierto: session.sock ? (session.sock.ws?.isOpen ?? session.sock.ws?.readyState === 1) : false,
    segundos_sin_eventos: session.ultimoEvento ? Math.round((Date.now() - session.ultimoEvento) / 1000) : null,
    eventos: session.contadorEventos || {},
  });
});

// Connect (generate QR)
app.post('/session/:userId/connect', sensitiveRouteLimiter, auth, async (req, res) => {
  const { userId } = req.params;
  try {
    const result = await sessionManager.connect(userId, supabaseSync);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get current QR code
app.get('/session/:userId/qr', auth, (req, res) => {
  const { userId } = req.params;
  const session = sessionManager.getSession(userId);
  if (!session) {
    return res.json({ qr: null, status: 'no_session' });
  }
  res.json({
    qr: session.qrCode || null,
    qrBase64: session.qrBase64 || null,
    status: session.status,
    connected: session.status === 'connected',
  });
});

// Disconnect
app.post('/session/:userId/disconnect', auth, async (req, res) => {
  const { userId } = req.params;
  try {
    await sessionManager.disconnect(userId);
    await supabaseSync.updateSessionStatus(userId, 'disconnected');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Send text message
app.post('/session/:userId/send-message', sensitiveRouteLimiter, auth, async (req, res) => {
  const { userId } = req.params;
  const { to, message, quotedMessageId } = req.body;

  if (!to || !message) {
    return res.status(400).json({ error: 'Missing "to" or "message"' });
  }

  try {
    const result = await sessionManager.sendMessage(userId, to, message, quotedMessageId);
    await supabaseSync.saveOutboundMessage(userId, to, message, result.key?.id);
    res.json({ success: true, messageId: result.key?.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Send media (file/image/audio)
app.post('/session/:userId/send-media', sensitiveRouteLimiter, auth, async (req, res) => {
  const { userId } = req.params;
  const { to, mediaBase64, mimeType, filename, caption } = req.body;

  if (!to || !mediaBase64 || !mimeType) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    const result = await sessionManager.sendMedia(userId, to, {
      base64: mediaBase64,
      mimeType,
      filename: filename || 'file',
      caption: caption || '',
    });
    await supabaseSync.saveOutboundMessage(userId, to, caption || `[${mimeType}]`, result.key?.id, {
      mediaType: mimeType.split('/')[0],
      filename,
    });
    res.json({ success: true, messageId: result.key?.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get conversations list
app.get('/session/:userId/conversations', auth, (req, res) => {
  const { userId } = req.params;
  const session = sessionManager.getSession(userId);
  if (!session || session.status !== 'connected') {
    return res.json({ conversations: [] });
  }
  res.json({ conversations: session.conversations || [] });
});

// Get messages for a conversation
// :phone can be a phone number (individual) or a group JID (e.g. "1234567890-1234567890@g.us")
app.get('/session/:userId/messages/:phone', auth, (req, res) => {
  const { userId, phone } = req.params;
  const limit = parseInt(req.query.limit) || 50;
  const session = sessionManager.getSession(userId);
  if (!session || session.status !== 'connected') {
    return res.json({ messages: [] });
  }
  const messages = sessionManager.getMessagesFromStore(session, phone, limit);
  res.json({ messages });
});

// Manual history sync — re-syncs in-memory messages to Supabase
// Useful after reconnect when messages.set / messaging-history.set already fired
app.post('/session/:userId/sync-history', auth, async (req, res) => {
  const { userId } = req.params;
  const session = sessionManager.getSession(userId);
  if (!session || session.status !== 'connected') {
    return res.status(409).json({ success: false, error: 'Sesión no conectada' });
  }
  // Reenviar todo el store puede tardar minutos (descarga la multimedia de cada
  // mensaje). Se contesta en el acto y sigue en segundo plano: si se espera aquí,
  // el proxy corta a los 30 s y la pantalla muestra "Signal timed out" mientras
  // el trabajo continúa igual.
  const enMemoria = Object.values(session.messageStore || {}).reduce((s, m) => s + m.length, 0);
  res.json({ success: true, iniciado: true, total: enMemoria });
  try {
    const result = await sessionManager.triggerHistorySync(userId, supabaseSync);
    console.log(`[${userId}] sync-history manual terminado:`, JSON.stringify(result));
  } catch (err) {
    console.error(`[${userId}] sync-history manual falló:`, err.message);
  }
});

// Get memory store stats (for diagnostics)
app.get('/session/:userId/store-stats', auth, (req, res) => {
  const { userId } = req.params;
  const session = sessionManager.getSession(userId);
  if (!session) {
    return res.json({ error: 'No session' });
  }
  const store = session.messageStore || {};
  const stats = Object.entries(store).map(([key, msgs]) => ({
    key,
    count: msgs.length,
    oldest: msgs[0]?.timestamp ? new Date(msgs[0].timestamp).toISOString() : null,
    newest: msgs[msgs.length - 1]?.timestamp ? new Date(msgs[msgs.length - 1].timestamp).toISOString() : null,
  }));
  res.json({
    conversations: stats.length,
    totalMessages: stats.reduce((sum, s) => sum + s.count, 0),
    details: stats,
  });
});

// List all active sessions (admin)
app.get('/admin/sessions', adminAuth, (req, res) => {
  const sessions = sessionManager.getAllSessions();
  res.json({ sessions });
});

// Cierre ordenado: Railway reinicia el contenedor en cada deploy y, sin esto,
// la instancia vieja y la nueva se pelean por las mismas credenciales.
for (const senal of ['SIGTERM', 'SIGINT']) {
  process.on(senal, async () => {
    console.log(`[shutdown] ${senal}: cerrando sesiones de WhatsApp`);
    try {
      const cerradas = await sessionManager.shutdownAll();
      console.log(`[shutdown] ${cerradas} sesión(es) cerradas`);
    } catch (error) {
      console.log(`[shutdown] error: ${error.message}`);
    }
    process.exit(0);
  });
}

app.listen(PORT, () => {
  console.log(`MOVI WhatsApp Server running on port ${PORT}`);
  console.log(`Sessions directory: ./sessions`);

  // Reengancha las sesiones vinculadas al arrancar. El contenedor no conserva
  // el disco: las credenciales viven en el bucket, y sin este paso un reinicio
  // de Railway dejaba WhatsApp muerto hasta que alguien pulsara Conectar.
  setTimeout(async () => {
    try {
      const ids = await supabaseSync.sesionesRespaldadas();
      console.log(`[Arranque] sesiones con credenciales respaldadas: ${ids.length}`);
      for (const userId of ids) {
        const actual = sessionManager.getSession(userId);
        if (actual && actual.status === 'connected') continue;
        try {
          const r = await sessionManager.connect(userId, supabaseSync);
          console.log(`[Arranque] ${userId}: ${r.status}`);
        } catch (err) {
          console.error(`[Arranque] ${userId}: ${err.message}`);
        }
      }
    } catch (err) {
      console.error(`[Arranque] error: ${err.message}`);
    }
  }, 3000);
});
