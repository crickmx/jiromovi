const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } = require('@whiskeysockets/baileys');
const QRCode = require('qrcode');
const pino = require('pino');
const path = require('path');
const fs = require('fs');

const SESSIONS_DIR = path.join(process.cwd(), 'sessions');
const MAX_REINTENTOS = 20;
// Sin teléfono vinculado, cada 408 es un QR que nadie escaneó.
const MAX_REINTENTOS_SIN_VINCULAR = 2;

if (!fs.existsSync(SESSIONS_DIR)) {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
}

/**
 * Baileys avisa por su logger cosas que no llegan por ningún evento (fallos de
 * descifrado, cierres de sesión). En Railway esos mensajes se pierden, y son la
 * única pista cuando un dispositivo vinculado no recibe mensajes. Se guardan en
 * memoria y cada sesión los vuelca a la auditoría agrupados.
 */
const logsBaileys = [];
let volcarLogs = null;

function registrarLogBaileys(linea) {
  try {
    for (const trozo of String(linea).split('\n')) {
      if (!trozo.trim()) continue;
      const j = JSON.parse(trozo);
      if (j.level < 40) continue; // sólo warn y error
      logsBaileys.push(`${new Date(j.time || Date.now()).toISOString().slice(11, 19)} ${j.msg || ''}`.trim());
    }
    if (logsBaileys.length > 200) logsBaileys.splice(0, logsBaileys.length - 200);
    if (volcarLogs) volcarLogs();
  } catch {
    /* pino también manda líneas que no son JSON */
  }
}

const logger = pino({ level: 'warn' }, { write: registrarLogBaileys });

/**
 * ¿El socket está realmente abierto? El estado `status` es una bandera que se
 * queda pegada en 'connected' cuando la conexión se cae, así que no sirve para
 * decidir si hay que reconectar. La verdad está en el WebSocket.
 */
function socketVivo(session) {
  const ws = session && session.sock && session.sock.ws;
  if (!ws) return false;
  try {
    if (typeof ws.isOpen === 'boolean') return ws.isOpen;
    return ws.readyState === 1; // WebSocket.OPEN
  } catch {
    return false;
  }
}

class SessionManager {
  constructor() {
    this.sessions = new Map();
  }

  getSession(userId) {
    return this.sessions.get(userId) || null;
  }

  getActiveCount() {
    let count = 0;
    for (const s of this.sessions.values()) {
      if (s.status === 'connected') count++;
    }
    return count;
  }

  /**
   * Latido: si una sesión dice 'connected' pero su socket ya está cerrado, se
   * reconstruye. Es la red de seguridad contra el caso en que el evento
   * `connection.update` de la caída no llega (dura 5 días con WhatsApp muerto y
   * la pantalla diciendo "conectado", como pasó el 25-nov-2026).
   */
  async vigilarSesiones(supabaseSync) {
    for (const [userId, session] of this.sessions.entries()) {
      if (session.status !== 'connected') continue;
      if (socketVivo(session)) continue;
      console.log(`[${userId}] Vigilante: 'connected' sin socket abierto, reenganchando`);
      await supabaseSync.logAudit(userId, 'vigilante_reconecta', {}).catch(() => {});
      if (session.reconnectTimer) continue; // ya hay un reintento en camino
      try {
        await this.connect(userId, supabaseSync);
      } catch (err) {
        console.error(`[${userId}] Vigilante: ${err.message}`);
      }
    }
  }

  getAllSessions() {
    const result = [];
    for (const [userId, s] of this.sessions.entries()) {
      result.push({
        userId,
        status: s.status,
        phone: s.phone,
        name: s.name,
        connectedAt: s.connectedAt,
        // Diagnóstico de sordera: "conectado" con el WebSocket abierto y sin
        // ningún evento en minutos es exactamente el síntoma de "no llegan
        // mensajes" (30-nov-2026).
        ws_abierto: socketVivo(s),
        segundos_sin_eventos: s.ultimoEvento ? Math.round((Date.now() - s.ultimoEvento) / 1000) : null,
        eventos: s.contadorEventos || {},
      });
    }
    return result;
  }

  // Returns messages from memory store — key can be phone number OR full JID
  getMessagesFromStore(session, key, limit = 50) {
    if (!session) return [];
    // Try exact key first (could be JID like "1234@g.us"), then phone digits
    const direct = session.messageStore?.[key];
    if (direct) return direct.slice(-limit);
    // Try phone digits only (strip "@s.whatsapp.net")
    const phone = key.split('@')[0];
    return (session.messageStore?.[phone] || []).slice(-limit);
  }

  // `intentos` sólo lo pasa el reintento automático: una petición de fuera
  // (botón, cron, arranque) empieza la cuenta de cero.
  async connect(userId, supabaseSync, { intentos = 0 } = {}) {
    const existing = this.sessions.get(userId);
    // Sólo se considera "ya conectada" si el socket sigue ABIERTO. Con la
    // bandera sola, una conexión muerta deja la sesión zombi: status
    // 'connected', sin socket, y ningún reintento la reengancha porque
    // connect() contesta already_connected (el cron tampoco la ve: filtra por
    // 'disconnected'/'error').
    if (existing?.status === 'connected' && socketVivo(existing)) {
      return { status: 'already_connected', connected: true };
    }

    // La sesión que se sustituye no puede seguir reintentando por su cuenta:
    // su 'close' o su temporizador tumbarían el socket nuevo.
    if (existing) {
      existing.reemplazada = true;
      if (existing.reconnectTimer) clearTimeout(existing.reconnectTimer);
      existing.reconnectTimer = null;
    }
    if (existing?.sock) {
      try { existing.sock.end(); } catch {}
    }

    const sessionDir = path.join(SESSIONS_DIR, userId);
    // El contenedor no conserva el disco: si las credenciales no están, se
    // traen del respaldo (bucket privado) antes de abrir el socket. Así un
    // deploy no obliga a escanear el QR de nuevo.
    await supabaseSync.restaurarCredenciales(userId, sessionDir).catch(() => {});

    const { state, saveCreds: escribirCreds } = await useMultiFileAuthState(sessionDir);
    const saveCreds = async () => {
      await escribirCreds();
      supabaseSync.respaldarCredenciales(userId, sessionDir).catch(() => {});
    };
    const { version } = await fetchLatestBaileysVersion();
    // Queda en la auditoría: si WhatsApp cambia el protocolo y los mensajes dejan
    // de llegar, la versión es lo primero que hay que mirar.
    supabaseSync.logAudit(userId, 'baileys_version', { version: version.join('.') }).catch(() => {});

    const sessionData = {
      status: 'connecting',
      qrCode: null,
      qrBase64: null,
      phone: null,
      name: null,
      sock: null,
      connectedAt: null,
      conversations: [],
      messageStore: {},     // keyed by phone (individual) or full JID (group)
      groupMetadata: {},    // keyed by group JID
      intentos,
      vinculada: Boolean(state.creds.me),
    };
    this.sessions.set(userId, sessionData);

    // Vuelca lo que loguea Baileys a la auditoría, agrupado y con un mínimo de
    // 15 s entre escrituras (pino puede emitir ráfagas).
    volcarLogs = () => {
      if (!logsBaileys.length) return;
      if (Date.now() - (sessionData.ultimoVolcadoLog || 0) < 15000) return;
      sessionData.ultimoVolcadoLog = Date.now();
      const lote = logsBaileys.splice(0, logsBaileys.length).slice(-20);
      supabaseSync.logAudit(userId, 'baileys_log', { lineas: lote }).catch(() => {});
    };

    const sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
      printQRInTerminal: false,
      generateHighQualityLinkPreview: false,
      syncFullHistory: true,
    });

    sessionData.sock = sock;

    // ─── Connection Updates ─────────────────────────────────────
    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        sessionData.status = 'qr_pending';
        sessionData.qrCode = qr;
        try {
          sessionData.qrBase64 = await QRCode.toDataURL(qr, { width: 300, margin: 2 });
        } catch {}
        await supabaseSync.updateSessionStatus(userId, 'qr_pending');
        console.log(`[${userId}] QR code generated`);
      }

      if (connection === 'open') {
        sessionData.status = 'connected';
        sessionData.intentos = 0;
        sessionData.vinculada = true;
        sessionData.qrCode = null;
        sessionData.qrBase64 = null;
        sessionData.connectedAt = new Date().toISOString();

        const me = sock.user;
        if (me) {
          sessionData.phone = me.id.split(':')[0].split('@')[0];
          sessionData.name = me.name || null;
        }

        await supabaseSync.updateSessionStatus(userId, 'connected', {
          phone: sessionData.phone,
          connectedAt: sessionData.connectedAt,
        });

        console.log(`[${userId}] WhatsApp connected: ${sessionData.phone}`);

        // Los grupos llegan sólo con su JID: el asunto hay que pedirlo aparte.
        // Sin esto la bandeja muestra "1203634…@g.us" o "Grupo de WhatsApp"
        // para todos, y la lista no se parece a la del teléfono.
        setTimeout(async () => {
          try {
            const grupos = await sock.groupFetchAllParticipating();
            let conNombre = 0;
            for (const [jid, meta] of Object.entries(grupos || {})) {
              const asunto = meta && meta.subject;
              if (!asunto) continue;
              const idx = sessionData.conversations.findIndex((c) => c.phone === jid);
              if (idx >= 0) sessionData.conversations[idx].name = asunto;
              await supabaseSync.updateGroupConversationName(userId, jid, asunto).catch(() => {});
              conNombre++;
            }
            console.log(`[${userId}] grupo(s) con nombre: ${conNombre}`);
          } catch (err) {
            console.log(`[${userId}] grupos sin nombre: ${err.message}`);
          }
        }, 5000).unref?.();

        // El chat puede venir sólo con lid (identificador interno, no marcable).
        // Se intenta resolver el teléfono real con el mapeo de Baileys y, si no,
        // preguntando a WhatsApp; sin esto la bandeja no puede mostrar número.
        setTimeout(async () => {
          try {
            const { data: conversaciones } = await supabaseSync.supabase
              .from('whatsapp_conversations')
              .select('id, remote_phone')
              .eq('user_id', userId)
              .is('remote_pn', null)
              .limit(300);
            const soloLid = (conversaciones || [])
              .filter((c) => /^\d{14,}$/.test(c.remote_phone || ''))
              .slice(0, 80);

            const mapping = sock.signalRepository && sock.signalRepository.lidMapping;
            let resueltos = 0;
            for (const conv of soloLid) {
              try {
                let pn = null;
                if (mapping && typeof mapping.getPNForLID === 'function') {
                  const r = await mapping.getPNForLID(`${conv.remote_phone}@lid`);
                  const limpio = String(r || '').split('@')[0].replace(/\D/g, '');
                  if (limpio.length >= 10) pn = limpio;
                }
                if (!pn && typeof sock.onWhatsApp === 'function') {
                  const info = await sock.onWhatsApp(`${conv.remote_phone}@lid`).catch(() => []);
                  const jid = (Array.isArray(info) && info[0] && info[0].jid) || '';
                  if (jid && !/@lid$/.test(jid)) {
                    const limpio = String(jid).split('@')[0].replace(/\D/g, '');
                    if (limpio.length >= 10) pn = limpio;
                  }
                }
                if (pn) {
                  await supabaseSync.supabase
                    .from('whatsapp_conversations')
                    .update({ remote_pn: pn })
                    .eq('id', conv.id);
                  resueltos++;
                }
                await new Promise((r) => setTimeout(r, 120));
              } catch {
                /* un chat sin resolver no debe parar al resto */
              }
            }
            console.log(`[${userId}] teléfonos reales resueltos: ${resueltos}/${soloLid.length}`);
          } catch (err) {
            console.log(`[${userId}] no se pudo resolver teléfonos: ${err.message}`);
          }
        }, 12000).unref?.();
      }

      if (connection === 'close') {
        if (sessionData.reemplazada) return;
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

        // Suelta el socket SIEMPRE antes de reintentar. Si se deja puesto, la
        // bandera 'connected' sobrevive a la caída y la sesión se queda zombi
        // (WhatsApp deja de sincronizar y en la pantalla sigue diciendo
        // "conectado").
        try { sessionData.sock?.end?.(); } catch {}
        sessionData.sock = null;
        sessionData.status = 'disconnected';
        sessionData.connectedAt = null;
        sessionData.qrCode = null;
        sessionData.qrBase64 = null;
        await supabaseSync.updateSessionStatus(userId, 'disconnected').catch(() => {});

        if (shouldReconnect) {
          sessionData.intentos = (sessionData.intentos || 0) + 1;
          const sinVincular = statusCode === 408 && !sessionData.vinculada && !state.creds.me;
          if (sinVincular && sessionData.intentos > MAX_REINTENTOS_SIN_VINCULAR) {
            // Queda 'disconnected': pide QR nuevo cuando la persona pulse Conectar.
            console.log(`[${userId}] QR sin escanear; se deja de reintentar`);
            return;
          }
          if (sessionData.intentos > MAX_REINTENTOS) {
            // Se rinde y deja el relevo al cron de reconexión (cada 5 min,
            // sólo toca estados 'disconnected'/'error'): insistir cada 3 s
            // llenaba el audit log sin arreglar nada.
            await supabaseSync.updateSessionStatus(userId, 'error').catch(() => {});
            console.log(`[${userId}] Reintentos agotados (code ${statusCode}); lo retoma el cron`);
            return;
          }
          const espera = Math.min(3000 * sessionData.intentos, 60000);
          console.log(`[${userId}] Reconnecting... (code ${statusCode}, intento ${sessionData.intentos}, en ${espera / 1000}s)`);
          await supabaseSync.logAudit(userId, 'reconnect', { reason: statusCode, intento: sessionData.intentos });
          if (sessionData.reconnectTimer) clearTimeout(sessionData.reconnectTimer);
          sessionData.reconnectTimer = setTimeout(() => {
            sessionData.reconnectTimer = null;
            this.connect(userId, supabaseSync, { intentos: sessionData.intentos });
          }, espera);
        } else {
          sessionData.status = 'disconnected';
          sessionData.qrCode = null;
          sessionData.qrBase64 = null;
          sessionData.sock = null;
          try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch {}
          // Si el teléfono cerró la sesión, el respaldo también se borra: si no,
          // el arranque siguiente restauraría credenciales muertas y pediría QR
          // en bucle.
          await supabaseSync.borrarCredenciales(userId).catch(() => {});
          await supabaseSync.updateSessionStatus(userId, 'disconnected');
          console.log(`[${userId}] Logged out`);
        }
      }
    });

    // ─── Credentials ────────────────────────────────────────────
    sock.ev.on('creds.update', saveCreds);

    // ─── Chats Sync (initial chat list) ─────────────────────────
    sock.ev.on('chats.set', ({ chats }) => {
      console.log(`[${userId}] chats.set: ${chats.length} chats received`);

      for (const chat of chats) {
        if (!chat.id || chat.id === 'status@broadcast') continue;

        const isGroup = chat.id.includes('@g.us');
        const key = isGroup ? chat.id : chat.id.split('@')[0];
        const name = chat.name || chat.notify || key;
        const lastMsg = chat.conversationTimestamp
          ? new Date(chat.conversationTimestamp * 1000).toISOString()
          : new Date().toISOString();

        const idx = sessionData.conversations.findIndex(c => c.phone === key);
        if (idx < 0) {
          sessionData.conversations.push({
            phone: key,
            name,
            lastMessage: '',
            lastMessageAt: lastMsg,
            unreadCount: chat.unreadCount || 0,
            isGroup,
          });
        }
      }

      sessionData.conversations.sort((a, b) =>
        new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      );

      // Persist to Supabase
      supabaseSync.syncChats(userId, chats);
    });

    sock.ev.on('chats.update', (updates) => {
      for (const update of updates) {
        if (!update.id) continue;
        const isGroup = update.id.includes('@g.us');
        const key = isGroup ? update.id : update.id.split('@')[0];
        const idx = sessionData.conversations.findIndex(c => c.phone === key);
        if (idx >= 0) {
          if (update.unreadCount !== undefined) sessionData.conversations[idx].unreadCount = update.unreadCount;
          if (update.name) sessionData.conversations[idx].name = update.name;
        }
      }
    });

    // ─── Contacts Sync ──────────────────────────────────────────
    // Baileys 6.7 emite `contacts.upsert` con los contactos que llegan del
    // teléfono; sin este manejador los nombres solo aparecían al emparejar.
    sock.ev.on('contacts.upsert', (contactos) => {
      if (!Array.isArray(contactos) || contactos.length === 0) return;
      console.log(`[${userId}] contacts.upsert: ${contactos.length} contactos`);
      supabaseSync.syncContacts(userId, contactos).catch(() => {});
    });

    sock.ev.on('groups.upsert', (grupos) => {
      for (const g of grupos || []) {
        if (!g.id || !g.subject) continue;
        const idx = sessionData.conversations.findIndex((c) => c.phone === g.id);
        if (idx >= 0) sessionData.conversations[idx].name = g.subject;
        supabaseSync.updateGroupConversationName(userId, g.id, g.subject).catch(() => {});
      }
    });

    sock.ev.on('contacts.set', ({ contacts }) => {
      console.log(`[${userId}] contacts.set: ${contacts.length} contacts received`);

      for (const contact of contacts) {
        if (!contact.id || contact.id === 'status@broadcast') continue;
        const isGroup = contact.id.includes('@g.us');
        const key = isGroup ? contact.id : contact.id.split('@')[0];
        const name = contact.notify || contact.name || contact.verifiedName;
        if (!name) continue;
        const idx = sessionData.conversations.findIndex(c => c.phone === key);
        if (idx >= 0) sessionData.conversations[idx].name = name;
      }
      supabaseSync.syncContacts(userId, contacts);
    });

    sock.ev.on('contacts.update', (updates) => {
      for (const contact of updates) {
        if (!contact.id) continue;
        const isGroup = contact.id.includes('@g.us');
        const key = isGroup ? contact.id : contact.id.split('@')[0];
        const name = contact.notify || contact.name || contact.verifiedName;
        if (!name) continue;
        const idx = sessionData.conversations.findIndex(c => c.phone === key);
        if (idx >= 0) sessionData.conversations[idx].name = name;

        if (isGroup) {
          supabaseSync.updateGroupConversationName(userId, contact.id, name);
        } else {
          supabaseSync.updateConversationName(userId, key, name);
          supabaseSync.upsertContact(userId, key, contact).catch(() => {});
        }
      }
    });

    // ─── Group Metadata ──────────────────────────────────────────
    sock.ev.on('groups.update', (updates) => {
      for (const update of updates) {
        if (!update.id) continue;
        const groupJid = update.id;
        if (update.subject) {
          sessionData.groupMetadata[groupJid] = {
            ...(sessionData.groupMetadata[groupJid] || {}),
            subject: update.subject,
          };
          const idx = sessionData.conversations.findIndex(c => c.phone === groupJid);
          if (idx >= 0) sessionData.conversations[idx].name = update.subject;
          supabaseSync.updateGroupConversationName(userId, groupJid, update.subject);
        }
      }
    });

    sock.ev.on('group-participants.update', ({ id: groupJid, participants, action }) => {
      console.log(`[${userId}] group-participants.update: ${action} in ${groupJid}`);
      // Update participant list in memory if we track it
      if (!sessionData.groupMetadata[groupJid]) {
        sessionData.groupMetadata[groupJid] = {};
      }
    });

    // ─── messages.set (full initial message set from WhatsApp) ───
    sock.ev.on('messages.set', async ({ messages: msgs, isLatest }) => {
      console.log(`[${userId}] messages.set: ${msgs.length} messages received (isLatest=${isLatest})`);

      let stored = 0;
      for (const msg of msgs) {
        if (!msg.message && !msg.messageStubType) continue;

        const remoteJid = msg.key?.remoteJid;
        if (!remoteJid || remoteJid === 'status@broadcast') continue;

        const isGroup = remoteJid.includes('@g.us');
        const key = isGroup ? remoteJid : remoteJid.split('@')[0];
        const isFromMe = msg.key?.fromMe || false;
        const pushName = msg.pushName || (isGroup ? null : key);
        const content = supabaseSync.extractMessageContent(msg);
        if (!content) continue;

        const msgTimestamp = msg.messageTimestamp
          ? (typeof msg.messageTimestamp === 'number' ? msg.messageTimestamp : Number(msg.messageTimestamp))
          : Math.floor(Date.now() / 1000);

        if (!sessionData.messageStore[key]) sessionData.messageStore[key] = [];
        const existsInStore = sessionData.messageStore[key].some(m => m.id === msg.key.id);
        if (!existsInStore) {
          const senderJid = isGroup && !isFromMe
            ? (msg.key?.participant || msg.participant || null)
            : null;
          const senderName = isGroup && !isFromMe
            ? (pushName || senderJid?.split('@')[0] || null)
            : null;

          sessionData.messageStore[key].push({
            id: msg.key.id,
            from: isFromMe ? 'me' : (isGroup ? (senderJid || key) : key),
            fromName: isFromMe ? 'me' : (senderName || pushName || key),
            content: content.text,
            mediaType: content.mediaType,
            timestamp: msgTimestamp * 1000,
            direction: isFromMe ? 'outbound' : 'inbound',
            isGroup,
            senderJid: senderJid || undefined,
          });
          stored++;
        }
      }

      // Sort and trim
      for (const key of Object.keys(sessionData.messageStore)) {
        sessionData.messageStore[key].sort((a, b) => a.timestamp - b.timestamp);
        if (sessionData.messageStore[key].length > 500) {
          sessionData.messageStore[key] = sessionData.messageStore[key].slice(-500);
        }
      }

      console.log(`[${userId}] messages.set: stored ${stored} in memory`);

      // Persist to Supabase
      supabaseSync.syncHistoryBatch(userId, msgs, sock).catch(err => {
        console.error(`[${userId}] messages.set sync error:`, err.message);
      });
    });

    // ─── Messages (real-time new + history append) ──────────────
    sock.ev.on('messages.upsert', async ({ messages: msgs, type }) => {
      // Diagnóstico: que el socket RECIBA es lo primero que hay que poder ver.
      // Sin esta línea, "no llegan mensajes" no distingue socket sordo de
      // guardado roto (el 30-nov el socket estaba conectado y no recibía nada).
      supabaseSync.logAudit(userId, 'upsert', {
        tipo: type || null,
        cantidad: msgs.length,
        jids: msgs.slice(0, 10).map((m) => `${m.key?.remoteJid || '?'}${m.key?.fromMe ? ' (mío)' : ''}`),
        conContenido: msgs.filter((m) => m.message || m.messageStubType).length,
        // Si el sobre llega pero no se puede descifrar, aquí se ve el tipo crudo
        // (p. ej. senderKeyDistributionMessage) en vez de desaparecer en silencio.
        tiposCrudos: msgs.slice(0, 5).map((m) => Object.keys(m.message || {}).join('|') || 'sin_message'),
      }).catch(() => {});
      for (const msg of msgs) {
        if (!msg.message && !msg.messageStubType) continue;

        const remoteJid = msg.key.remoteJid;
        if (!remoteJid || remoteJid === 'status@broadcast') continue;

        const isGroup = remoteJid.includes('@g.us');
        // Store key: full JID for groups, phone number for individuals
        const key = isGroup ? remoteJid : remoteJid.split('@')[0];
        const isFromMe = msg.key.fromMe || false;
        const pushName = msg.pushName || (isGroup ? null : key);

        // For groups: participant field tells us who sent in the group
        const senderJid = isGroup && !isFromMe
          ? (msg.key?.participant || msg.participant || null)
          : null;
        const senderName = isGroup && !isFromMe
          ? (pushName || senderJid?.split('@')[0] || null)
          : null;

        const content = supabaseSync.extractMessageContent(msg);
        if (!content) continue;

        const msgTimestamp = msg.messageTimestamp
          ? (typeof msg.messageTimestamp === 'number' ? msg.messageTimestamp : Number(msg.messageTimestamp))
          : Math.floor(Date.now() / 1000);

        // Store in memory
        if (!sessionData.messageStore[key]) sessionData.messageStore[key] = [];
        const existsInStore = sessionData.messageStore[key].some(m => m.id === msg.key.id);
        if (!existsInStore) {
          sessionData.messageStore[key].push({
            id: msg.key.id,
            from: isFromMe ? 'me' : (isGroup ? (senderJid || key) : key),
            fromName: isFromMe ? 'me' : (senderName || pushName || key),
            content: content.text,
            mediaType: content.mediaType,
            timestamp: msgTimestamp * 1000,
            direction: isFromMe ? 'outbound' : 'inbound',
            isGroup,
            senderJid: senderJid || undefined,
          });
          sessionData.messageStore[key].sort((a, b) => a.timestamp - b.timestamp);
          if (sessionData.messageStore[key].length > 500) {
            sessionData.messageStore[key] = sessionData.messageStore[key].slice(-500);
          }
        }

        // Update conversation list
        this.updateConversationList(sessionData, key, isFromMe ? null : (senderName || pushName), content.text || `[${content.mediaType}]`, isFromMe, isGroup);

        // Nombre y teléfono real del contacto: el lid del chat no es ninguno de los dos.
        if (!isFromMe && pushName && pushName !== key && !isGroup) {
          supabaseSync.updateContactPushName(
            userId,
            key,
            pushName,
            this.telefonoReal(msg),
            /@lid$/.test(remoteJid) ? remoteJid : null,
          ).catch(() => {});
        }

        // Persist ALL messages to Supabase (not just type===notify)
        if (isFromMe) {
          await supabaseSync.saveOutboundMessage(userId, isGroup ? remoteJid : key, content.text || `[${content.mediaType}]`, msg.key.id, {
            mediaType: content.mediaType !== 'text' ? content.mediaType : null,
            mimeType: content.mimeType,
            filename: content.filename,
          });
        } else {
          await supabaseSync.saveInboundMessage(
            userId,
            isGroup ? remoteJid : key,
            senderName || pushName,
            content,
            msg.key.id,
            msgTimestamp * 1000,
            senderJid
          );
        }

        // Download media for new messages only
        if (content.hasMedia && type === 'notify') {
          const convKey = isGroup ? remoteJid : key;
          const conv = isGroup
            ? await supabaseSync.getOrCreateGroupConversation(userId, remoteJid, null)
            : await supabaseSync.getOrCreateConversation(userId, key, pushName);
          if (conv) {
            supabaseSync.downloadAndStoreMedia(userId, conv.id, msg, content, sock).catch(() => {});
          }
        }
      }
    });

    // ─── Historical Messages Batch ──────────────────────────────
    sock.ev.on('messaging-history.set', ({ messages: msgs, isLatest, progress, syncType }) => {
      const label = syncType ? `syncType=${syncType}` : '';
      const prog = progress !== undefined ? ` progress=${progress}%` : '';
      console.log(`[${userId}] messaging-history.set: ${msgs.length} messages received (isLatest=${isLatest}${prog} ${label})`);

      // Diagnóstico: queda en la base qué lote mandó WhatsApp y si es el último.
      // Sin esto, "no se sincronizó" es indistinguible de "WhatsApp no lo mandó".
      supabaseSync.logAudit(userId, 'history_lote', {
        mensajes: msgs.length, syncType: syncType || null,
        progress: progress ?? null, isLatest: !!isLatest,
      }).catch(() => {});

      // Store all in memory
      let stored = 0;
      // El historial trae el nombre de cada chat que ha escrito; es la única
      // fuente de nombres cuando el contacto no está en la agenda del teléfono.
      const contactosHistorial = new Map();
      for (const msg of msgs) {
        if (!msg.message && !msg.messageStubType) continue;
        const remoteJid = msg.key?.remoteJid;
        if (!remoteJid || remoteJid === 'status@broadcast') continue;

        const isGroup = remoteJid.includes('@g.us');
        const key = isGroup ? remoteJid : remoteJid.split('@')[0];
        const isFromMe = msg.key?.fromMe || false;
        const content = supabaseSync.extractMessageContent(msg);
        if (!content) continue;

        const msgTimestamp = msg.messageTimestamp
          ? (typeof msg.messageTimestamp === 'number' ? msg.messageTimestamp : Number(msg.messageTimestamp))
          : Math.floor(Date.now() / 1000);

        const senderJid = isGroup && !isFromMe
          ? (msg.key?.participant || msg.participant || null)
          : null;
        const pushName = msg.pushName || (isGroup ? senderJid?.split('@')[0] : key) || key;

        if (!isFromMe && !isGroup && msg.pushName && msg.pushName !== key) {
          contactosHistorial.set(key, {
            nombre: msg.pushName,
            pn: this.telefonoReal(msg),
            jid: /@lid$/.test(remoteJid) ? remoteJid : null,
          });
        }

        if (!sessionData.messageStore[key]) sessionData.messageStore[key] = [];
        const exists = sessionData.messageStore[key].some(m => m.id === msg.key.id);
        if (!exists) {
          sessionData.messageStore[key].push({
            id: msg.key.id,
            from: isFromMe ? 'me' : (senderJid || key),
            fromName: isFromMe ? 'me' : pushName,
            content: content.text,
            mediaType: content.mediaType,
            timestamp: msgTimestamp * 1000,
            direction: isFromMe ? 'outbound' : 'inbound',
            isGroup,
            senderJid: senderJid || undefined,
          });
          stored++;
        }
      }

      // Sort all and trim
      for (const key of Object.keys(sessionData.messageStore)) {
        sessionData.messageStore[key].sort((a, b) => a.timestamp - b.timestamp);
        if (sessionData.messageStore[key].length > 500) {
          sessionData.messageStore[key] = sessionData.messageStore[key].slice(-500);
        }
      }

      console.log(`[${userId}] messaging-history.set: stored ${stored}/${msgs.length} new in memory`);
      console.log(`[${userId}] messaging-history.set: ${contactosHistorial.size} contactos con nombre`);

      // Los nombres del historial se guardan una vez por chat, no por mensaje.
      for (const [phone, datos] of contactosHistorial) {
        supabaseSync.updateContactPushName(userId, phone, datos.nombre, datos.pn, datos.jid).catch(() => {});
      }

      // Persist to Supabase in background
      supabaseSync.syncHistoryBatch(userId, msgs, sock).catch(err => {
        console.error(`[${userId}] History sync error:`, err.message);
      });
    });

    // Cualquier otro evento de historial (p. ej. messaging-history.status, que
    // dice si WhatsApp TERMINÓ de mandarlo) queda en la auditoría: es la única
    // ventana a un proceso que no controlamos. El nombre exacto del evento puede
    // cambiar entre versiones de Baileys, por eso se filtra por patrón.
    if (typeof sock.ev.process === 'function') {
      sock.ev.process(async (events) => {
        sessionData.ultimoEvento = Date.now();
        for (const nombre of Object.keys(events || {})) {
          sessionData.contadorEventos = sessionData.contadorEventos || {};
          sessionData.contadorEventos[nombre] = (sessionData.contadorEventos[nombre] || 0) + 1;
          if (!/history/i.test(nombre) || nombre === 'messaging-history.set') continue;
          const payload = JSON.stringify(events[nombre]);
          await supabaseSync.logAudit(userId, 'history_evento', {
            evento: nombre,
            payload: payload.length > 400 ? payload.slice(0, 400) : payload,
          }).catch(() => {});
        }
      });
    }

    // ─── Message Status Updates ─────────────────────────────────
    sock.ev.on('messages.update', (updates) => {
      for (const { key, update } of updates) {
        if (!key?.id || !update?.status) continue;
        const statusNames = { 2: 'sent', 3: 'delivered', 4: 'read' };
        const status = statusNames[update.status];
        if (status) {
          supabaseSync.updateMessageStatus(userId, key.id, status);
        }
      }
    });

    // ─── Message Reaction Updates ────────────────────────────────
    sock.ev.on('messages.reaction', (reactions) => {
      // Log only, no need to persist reactions for now
      for (const { key, reaction } of reactions) {
        if (reaction?.text) {
          console.log(`[${userId}] Reaction ${reaction.text} on message ${key?.id}`);
        }
      }
    });

    // Wait for first QR or connection
    await new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        if (sessionData.qrBase64 || sessionData.status === 'connected') {
          clearInterval(checkInterval);
          resolve();
        }
      }, 500);
      setTimeout(() => { clearInterval(checkInterval); resolve(); }, 15000);
    });

    return {
      status: sessionData.status,
      qr: sessionData.qrCode,
      qrBase64: sessionData.qrBase64,
      connected: sessionData.status === 'connected',
    };
  }

  async disconnect(userId) {
    const session = this.sessions.get(userId);
    if (!session) return;

    if (session.sock) {
      try { await session.sock.logout(); } catch {}
      try { session.sock.end(); } catch {}
    }

    session.status = 'disconnected';
    session.sock = null;
    session.qrCode = null;
    session.qrBase64 = null;

    const sessionDir = path.join(SESSIONS_DIR, userId);
    try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch {}
    await supabaseSync.borrarCredenciales(userId).catch(() => {});
  }

  async sendMessage(userId, to, text, quotedId) {
    const session = this.sessions.get(userId);
    if (!session || session.status !== 'connected' || !session.sock) {
      throw new Error('Session not connected');
    }

    const jid = this.formatJid(to);
    const options = {};
    if (quotedId) {
      options.quoted = { key: { id: quotedId, remoteJid: jid } };
    }

    const result = await session.sock.sendMessage(jid, { text }, options);

    const isGroup = jid.includes('@g.us');
    const key = isGroup ? jid : jid.split('@')[0].replace(/\D/g, '');

    if (!session.messageStore[key]) session.messageStore[key] = [];
    session.messageStore[key].push({
      id: result.key.id,
      from: 'me',
      content: text,
      timestamp: Date.now(),
      direction: 'outbound',
      status: 'sent',
    });

    this.updateConversationList(session, key, null, text, true, isGroup);
    return result;
  }

  async sendMedia(userId, to, { base64, mimeType, filename, caption }) {
    const session = this.sessions.get(userId);
    if (!session || session.status !== 'connected' || !session.sock) {
      throw new Error('Session not connected');
    }

    const jid = this.formatJid(to);
    const buffer = Buffer.from(base64, 'base64');

    let msgContent;
    const type = mimeType.split('/')[0];

    if (type === 'image') {
      msgContent = { image: buffer, caption, mimetype: mimeType };
    } else if (type === 'video') {
      msgContent = { video: buffer, caption, mimetype: mimeType };
    } else if (type === 'audio') {
      msgContent = { audio: buffer, mimetype: mimeType, ptt: mimeType.includes('ogg') };
    } else {
      msgContent = { document: buffer, mimetype: mimeType, fileName: filename, caption };
    }

    return session.sock.sendMessage(jid, msgContent);
  }

  // Manual history sync trigger — re-fires syncHistoryBatch from what we have in memory
  async triggerHistorySync(userId, supabaseSync) {
    const session = this.sessions.get(userId);
    if (!session) throw new Error('No session found');
    if (session.status !== 'connected') throw new Error('Session not connected');

    const allMessages = [];
    for (const msgs of Object.values(session.messageStore)) {
      for (const m of msgs) {
        // Convert memory format back to minimal message format for syncHistoryBatch
        allMessages.push({
          key: { id: m.id, fromMe: m.direction === 'outbound', remoteJid: m.isGroup ? m.from : `${m.from}@s.whatsapp.net` },
          message: { conversation: m.content || '' },
          messageTimestamp: Math.floor(m.timestamp / 1000),
          pushName: m.fromName,
        });
      }
    }

    console.log(`[${userId}] Manual history sync: ${allMessages.length} messages from memory`);
    const synced = await supabaseSync.syncHistoryBatch(userId, allMessages, session.sock);
    return { synced, total: allMessages.length };
  }

  /**
   * El teléfono real (PN) de un chat. Cuando WhatsApp direcciona por `lid`
   * (14-16 dígitos, no marcable) el número llega aparte en `remoteJidAlt` o
   * `participantAlt`. Devolverlo importa: sin él la bandeja solo tiene lids.
   */
  telefonoReal(msg) {
    const alt = msg?.key?.remoteJidAlt || msg?.key?.participantAlt || null;
    if (!alt || /@lid$/.test(String(alt))) return null;
    const digitos = String(alt).split('@')[0].replace(/\D/g, '');
    return digitos || null;
  }

  /**
   * Cierra los sockets sin desvincular (no borra credenciales). Railway manda
   * SIGTERM antes de matar el contenedor: si el socket se cierra limpio, la
   * instancia nueva hereda la vinculación en vez de pelearse con la vieja
   * (lo que WhatsApp resuelve con un 401 y obliga a escanear el QR otra vez).
   */
  async shutdownAll() {
    const abiertas = [...this.sessions.values()].filter((s) => s && s.sock);
    for (const session of abiertas) {
      try {
        session.sock.end(undefined);
      } catch {
        /* el socket ya estaba cerrado */
      }
    }
    if (abiertas.length) await new Promise((r) => setTimeout(r, 800));
    this.sessions.clear();
    return abiertas.length;
  }

  updateConversationList(sessionData, key, name, lastMessage, fromMe = false, isGroup = false) {
    const idx = sessionData.conversations.findIndex(c => c.phone === key);
    const conv = {
      phone: key,
      name: name || (idx >= 0 ? sessionData.conversations[idx].name : key),
      lastMessage: lastMessage || '',
      lastMessageAt: new Date().toISOString(),
      unreadCount: fromMe ? 0 : (idx >= 0 ? (sessionData.conversations[idx].unreadCount || 0) + 1 : 1),
      isGroup,
    };

    if (idx >= 0) {
      sessionData.conversations[idx] = { ...sessionData.conversations[idx], ...conv };
    } else {
      sessionData.conversations.unshift(conv);
    }

    sessionData.conversations.sort((a, b) =>
      new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
    );
  }

  formatJid(to) {
    // Already a full JID
    if (to.includes('@')) return to;
    let clean = to.replace(/\D/g, '');
    if (clean.length === 10) clean = `52${clean}`;
    return `${clean}@s.whatsapp.net`;
  }
}

module.exports = { SessionManager };
