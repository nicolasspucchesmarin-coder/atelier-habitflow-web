/* Sincronización con Firebase (Authentication + Firestore).
   Cada usuario tiene un documento, users/{uid}. Cuando algo cambia se sube SOLO ese cambio, no el
   documento entero: así dos dispositivos pueden apuntar cosas distintas sin pisarse.
   Lo que aún no está confirmado se guarda en una cola local y se reenvía al volver a abrir. */
(function () {
  "use strict";

  const Core = window.HabitFlowCore;
  const cfg = window.HabitFlowFirebaseConfig || {};
  const FB = window.firebase;
  const api = { enabled: false };
  window.HabitFlowSync = api;
  if (!(cfg.apiKey && cfg.projectId && FB && FB.initializeApp)) return;

  let auth, db;
  try {
    FB.initializeApp(cfg);
    auth = FB.auth();
    auth.languageCode = "es"; // correos de Firebase en español
    db = FB.firestore();
    db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); // sin ella, la cola local basta
  } catch (error) {
    console.warn("Firebase no disponible; la app sigue en local", error);
    return;
  }

  const SCHEMA = 5;
  const NETWORK_WAIT = 12000;
  const outboxKey = id => `habitflow_outbox_v5:${id}`;
  const OLD_OUTBOX_KEY = "habitflow_outbox_v1";
  const failure = code => Object.assign(new Error(code), { code });

  let uid = null;
  let userDoc = null;
  let unsubscribe = null;
  let shadow = null;        // última versión conocida: lo que hay en la nube más lo que ya se ha enviado
  let outbox = {};          // parche con lo que falta por confirmar
  let candidate = null;     // datos de una versión anterior que hay que añadir a la nube una vez
  let serverSeen = false;
  let lastMeta = null;
  let writeError = "";
  let profileName = "";
  let leaving = false;

  function withTimeout(promise, ms, code) {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(failure(code)), ms); });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
  }

  // ---------- Estado visible ----------
  function updateStatus() {
    let text = "Sincronizando…", state = "idle";
    if (writeError) { text = writeError; state = "warn"; }
    else if (navigator.onLine === false) { text = Core.isEmptyPatch(outbox) ? "Sin conexión" : "Sin conexión: se subirá al volver"; state = "warn"; }
    else if (!Core.isEmptyPatch(outbox)) text = "Guardando…";
    else if (serverSeen && lastMeta && !lastMeta.fromCache) { text = "Sincronizado"; state = "ok"; }
    api.onStatus && api.onStatus(text, state);
  }

  // ---------- Cola local ----------
  function readOutbox() {
    try { return JSON.parse(localStorage.getItem(outboxKey(uid)) || "{}") || {}; } catch { return {}; }
  }
  function setOutbox(value) {
    outbox = value;
    try {
      if (Core.isEmptyPatch(value)) localStorage.removeItem(outboxKey(uid));
      else localStorage.setItem(outboxKey(uid), JSON.stringify(value));
    } catch {}
  }
  // La versión anterior guardaba el estado completo pendiente: se recupera sin borrar nada de la nube.
  function takeOldOutbox() {
    try {
      const all = JSON.parse(localStorage.getItem(OLD_OUTBOX_KEY) || "{}") || {};
      const mine = all[uid];
      if (!mine) return null;
      delete all[uid];
      if (Object.keys(all).length) localStorage.setItem(OLD_OUTBOX_KEY, JSON.stringify(all)); else localStorage.removeItem(OLD_OUTBOX_KEY);
      return Core.normalizeState(mine);
    } catch { return null; }
  }

  // ---------- Escrituras ----------
  function toFirestore(patch) {
    const data = {};
    for (const [section, changes] of Object.entries(patch)) {
      data[section] = {};
      for (const [key, value] of Object.entries(changes)) data[section][key] = value === null ? FB.firestore.FieldValue.delete() : value;
    }
    // Copia en el formato antiguo, por si otro dispositivo aún tiene abierta la versión anterior.
    if (patch.habitsById) data.habits = Core.fromMaps(shadow).habits;
    return data;
  }
  function send(patch, extra = {}) {
    if (!userDoc) return;
    const owner = uid;
    userDoc.set({ ...toFirestore(patch), ...extra }, { merge: true }).then(() => {
      if (uid !== owner) return;
      writeError = "";
      setOutbox(Core.subtractPatch(outbox, patch));
      updateStatus();
    }).catch(error => {
      if (uid !== owner) return;
      console.error("No se pudo guardar en la nube", error);
      writeError = error && error.code === "permission-denied" ? "La nube no permite guardar" : "No se pudo guardar en la nube";
      updateStatus();
    });
  }
  function push(patch, extra) {
    if (Core.isEmptyPatch(patch) && !extra) return;
    shadow = Core.applyPatch(shadow, patch);
    setOutbox(Core.mergePatch(outbox, patch));
    send(patch, extra);
    updateStatus();
  }
  api.save = state => { if (uid && shadow) push(Core.diff(shadow, Core.toMaps(state))); };

  // ---------- Lecturas ----------
  function readDocument(data) {
    const current = data.habitsById && typeof data.habitsById === "object" ? Object.values(data.habitsById) : [];
    const old = data.schema >= SCHEMA || !Array.isArray(data.habits) ? [] : data.habits;
    const known = new Set(current.map(h => String(h && h.id)));
    return Core.toMaps(Core.normalizeState({ ...data, habits: [...current, ...old.filter(h => h && !known.has(String(h.id)))] }));
  }

  function receive(snapshot) {
    lastMeta = snapshot.metadata;
    const fromServer = !snapshot.metadata.fromCache;
    // Hasta hablar con el servidor vale la copia de este dispositivo, que ya incluye lo pendiente.
    if (!serverSeen && !fromServer) { updateStatus(); return; }
    const firstTime = !serverSeen;
    serverSeen = true;

    if (!snapshot.exists) {
      // Cuenta nueva: se crea el documento. Si desaparece más tarde, no se vuelve a crear solo.
      if (firstTime) {
        const full = candidate ? Core.applyPatch(shadow, Core.additivePatch(shadow, candidate)) : shadow;
        candidate = null;
        const everything = Core.diff({}, full);
        shadow = full;
        push(everything, { schema: SCHEMA, profile: { name: profileName, createdAt: Date.now() } });
        deliver();
      }
      updateStatus();
      return;
    }

    const data = snapshot.data();
    const cloud = readDocument(data);
    const next = Core.applyPatch(cloud, outbox);
    const changed = !Core.isEmptyPatch(Core.diff(shadow, next));
    shadow = next;
    if (data.profile && data.profile.name) { profileName = data.profile.name; api.onProfile && api.onProfile(profileName); }
    if (changed) deliver();

    if (fromServer) {
      if (!(data.schema >= SCHEMA) && !snapshot.metadata.hasPendingWrites) {
        // Documento de la versión anterior: se añade el formato nuevo una vez.
        const extra = { schema: SCHEMA };
        if (!(data.profile && data.profile.name) && profileName) extra.profile = { name: profileName };
        push(Core.isEmptyPatch({ habitsById: shadow.habitsById }) ? {} : { habitsById: shadow.habitsById }, extra);
      }
      if (candidate) {
        const patch = Core.additivePatch(shadow, candidate);
        candidate = null;
        if (!Core.isEmptyPatch(patch)) { push(patch); deliver(); }
      }
    }
    updateStatus();
  }
  function deliver() { api.onData && api.onData(Core.fromMaps(shadow)); }

  function listen() {
    if (unsubscribe) unsubscribe();
    unsubscribe = userDoc.onSnapshot({ includeMetadataChanges: true }, receive, error => {
      unsubscribe = null;
      console.error("No se pudo leer de la nube", error);
      writeError = error && error.code === "permission-denied" ? "La nube no permite leer tus datos" : "No se pudo sincronizar";
      updateStatus();
    });
  }
  function wake() {
    if (userDoc && !unsubscribe) { writeError = ""; listen(); } // la escucha se corta tras un error
    updateStatus();
  }
  window.addEventListener("online", wake);
  window.addEventListener("offline", updateStatus);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") wake(); });

  // La app llama aquí cuando ya ha cargado su copia local.
  api.attach = (state, legacy) => {
    uid = auth.currentUser.uid;
    userDoc = db.collection("users").doc(uid);
    serverSeen = false; lastMeta = null; writeError = "";
    outbox = readOutbox();
    candidate = takeOldOutbox() || legacy || null;
    shadow = Core.applyPatch(Core.toMaps(state), outbox);
    if (!Core.isEmptyPatch(outbox)) send(outbox);
    listen();
    updateStatus();
    return Core.fromMaps(shadow);
  };
  function detach() {
    if (unsubscribe) unsubscribe();
    unsubscribe = null; userDoc = null; uid = null; shadow = null; outbox = {}; candidate = null;
  }
  api.hasPending = () => !Core.isEmptyPatch(outbox);

  // ---------- Cuenta ----------
  const messages = {
    "auth/invalid-email": "Escribe un correo electrónico válido.",
    "auth/missing-email": "Escribe tu correo electrónico.",
    "auth/missing-password": "Escribe tu contraseña.",
    "auth/email-already-in-use": "Ya existe una cuenta con ese correo. Pulsa «Ya tengo una cuenta».",
    "auth/weak-password": "Usa una contraseña de al menos 6 caracteres.",
    "auth/password-does-not-meet-requirements": "Esa contraseña no cumple los requisitos. Prueba con una más larga, con mayúsculas y números.",
    "auth/invalid-credential": "Correo o contraseña incorrectos.",
    "auth/wrong-password": "Correo o contraseña incorrectos.",
    "auth/user-not-found": "Correo o contraseña incorrectos.",
    "auth/user-disabled": "Esta cuenta está desactivada.",
    "auth/too-many-requests": "Demasiados intentos. Espera unos minutos y vuelve a probar.",
    "auth/network-request-failed": "Sin conexión. Necesitas internet para hacer esto.",
    "auth/requires-recent-login": "Cierra sesión, vuelve a entrar y repite el cambio.",
    "auth/operation-not-allowed": "Falta activar «Correo electrónico/contraseña» en Firebase Authentication.",
    "auth/configuration-not-found": "Falta activar Authentication en Firebase.",
    "auth/unauthorized-domain": "Este dominio no está autorizado en Firebase Authentication.",
    "permission-denied": "La nube no permite leer o guardar tus datos. Revisa las reglas de Firestore."
  };
  api.message = error => messages[error && error.code] || "No se pudo completar. Inténtalo de nuevo.";

  const describe = user => ({
    uid: user.uid,
    email: user.email,
    name: user.displayName || profileName || "",
    createdAt: Date.parse(user.metadata && user.metadata.creationTime) || null
  });
  const network = promise => withTimeout(promise, NETWORK_WAIT, "auth/network-request-failed");

  api.signUp = async (email, password, name) => {
    profileName = name;
    const { user } = await network(auth.createUserWithEmailAndPassword(email, password));
    user.updateProfile({ displayName: name }).catch(() => {}); // el nombre también va en el documento
  };
  api.signIn = async (email, password) => {
    profileName = "";
    await network(auth.signInWithEmailAndPassword(email, password));
  };
  api.sendReset = email => network(auth.sendPasswordResetEmail(email));

  async function reauthenticate(password) {
    const user = auth.currentUser;
    if (!user) throw failure("auth/requires-recent-login");
    await network(user.reauthenticateWithCredential(FB.auth.EmailAuthProvider.credential(user.email, password)));
    return user;
  }
  api.changePassword = async (current, next) => {
    const user = await reauthenticate(current);
    await network(user.updatePassword(next));
  };

  // Vacía la copia de Firestore de este navegador (falla sin más si hay otra pestaña abierta).
  async function clearCache() {
    try { await db.terminate(); await db.clearPersistence(); } catch {}
  }

  // Espera un momento a que suba lo pendiente. Devuelve true si no queda nada.
  api.settle = async () => {
    if (!api.hasPending()) return true;
    if (navigator.onLine !== false) { try { await withTimeout(db.waitForPendingWrites(), 4000, "timeout"); } catch {} }
    return !api.hasPending();
  };
  api.signOut = async () => {
    const pending = api.hasPending(); // si queda algo, se conserva la cola para el próximo inicio
    leaving = true;
    detach();
    await auth.signOut();
    if (!pending) await clearCache();
  };

  api.deleteAccount = async password => {
    // Primero la contraseña: Firebase no deja borrar la cuenta si la sesión es antigua, y así
    // nunca se borran los datos sin poder borrar también la cuenta.
    const user = await reauthenticate(password);
    const owner = uid, doc = userDoc;
    const backup = await network(doc.get({ source: "server" }));
    if (window.HabitFlowDuels) await network(window.HabitFlowDuels.forget(owner));
    if (window.HabitFlowDirectory) await network(window.HabitFlowDirectory.forget(owner));
    leaving = true;
    if (unsubscribe) { unsubscribe(); unsubscribe = null; }
    try {
      await network(doc.delete());
      await network(user.delete());
    } catch (error) {
      leaving = false;
      if (backup.exists && auth.currentUser) doc.set(backup.data()).catch(() => {});
      listen();
      throw error;
    }
    try { localStorage.removeItem(outboxKey(owner)); } catch {}
    detach();
    await clearCache();
  };

  // ---------- Arranque ----------
  api.enabled = true;
  api.start = ({ onEnter, onGate }) => {
    let answered = false;
    // Si Firebase tarda, se muestra el acceso; si luego recupera la sesión, se entra igualmente.
    const timer = setTimeout(() => { if (!answered) { answered = true; onGate(false); } }, 8000);
    auth.onAuthStateChanged(user => {
      clearTimeout(timer);
      answered = true;
      if (leaving) return;
      if (user) { onEnter(describe(user)); return; }
      const lostSession = Boolean(uid);
      detach();
      onGate(lostSession);
    });
  };
})();
