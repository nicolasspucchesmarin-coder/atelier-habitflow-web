/* Acceso local, solo si no hay configuración de Firebase: la cuenta se guarda en este dispositivo.
   Separa perfiles en un mismo navegador; no cifra los datos. */
(function () {
  "use strict";

  const USERS_KEY = "habitflow_local_users_v1";
  const SESSION_KEY = "habitflow_local_session_v1";
  const PBKDF2_ITERATIONS = 120000;
  const listeners = new Set();

  let currentUser = null;

  function readJson(key, fallback) {
    try {
      const raw = globalThis.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      globalThis.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      return false;
    }
    return true;
  }

  function randomSalt() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  }

  function toHex(buffer) {
    return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, "0")).join("");
  }

  function fallbackHash(text) {
    // Solo si crypto.subtle no existe (contexto no seguro).
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h1 = (h1 ^ c) * 16777619 >>> 0;
      h2 = ((h2 ^ c) + Math.imul(h1, 31)) >>> 0;
    }
    return ("00000000" + h1.toString(16)).slice(-8) + ("00000000" + h2.toString(16)).slice(-8);
  }

  async function hashPassword(password, salt) {
    const material = `${salt}:${password}`;
    const Encoder = globalThis.TextEncoder;
    const subtle = globalThis.crypto?.subtle;
    if (!Encoder || !subtle) return "fallback$" + fallbackHash(material);
    try {
      const data = new Encoder().encode(material);
      const key = await subtle.importKey("raw", data, "PBKDF2", false, ["deriveBits"]);
      const bits = await subtle.deriveBits(
        { name: "PBKDF2", salt: new Encoder().encode(salt), iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
        key,
        256
      );
      return "pbkdf2$" + toHex(bits);
    } catch {
      return "fallback$" + fallbackHash(material);
    }
  }

  function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function findUser(email) {
    const users = readJson(USERS_KEY, {});
    return users[normalizeEmail(email)] || null;
  }

  function publicUser(record) {
    return record ? { name: record.name || "", email: record.email, createdAt: record.createdAt || null } : null;
  }

  function notify() {
    listeners.forEach(fn => {
      try { fn(currentUser); } catch (error) { console.error(error); }
    });
  }

  function restoreSession() {
    const email = readJson(SESSION_KEY, null);
    const record = email ? findUser(email) : null;
    currentUser = publicUser(record);
    return currentUser;
  }

  async function signup(email, password, name) {
    const cleanEmail = normalizeEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw Object.assign(new Error("Correo no válido"), { code: "invalid-email" });
    }
    if (!password || password.length < 6) {
      throw Object.assign(new Error("Contraseña demasiado corta"), { code: "weak-password" });
    }
    const users = readJson(USERS_KEY, {});
    if (users[cleanEmail]) {
      throw Object.assign(new Error("Ya existe una cuenta con ese correo"), { code: "exists" });
    }
    const salt = randomSalt();
    const hash = await hashPassword(password, salt);
    users[cleanEmail] = { email: cleanEmail, name: String(name || "").trim(), salt, hash, createdAt: Date.now() };
    if (!writeJson(USERS_KEY, users)) {
      throw Object.assign(new Error("No se pudo guardar la cuenta"), { code: "storage" });
    }
    writeJson(SESSION_KEY, cleanEmail);
    currentUser = publicUser(users[cleanEmail]);
    notify();
    return currentUser;
  }

  async function login(email, password) {
    const cleanEmail = normalizeEmail(email);
    const record = findUser(cleanEmail);
    const candidate = await hashPassword(password, record?.salt || "0000000000000000");
    if (!record || candidate !== record.hash) {
      throw Object.assign(new Error("Correo o contraseña incorrectos"), { code: "bad-credentials" });
    }
    writeJson(SESSION_KEY, cleanEmail);
    currentUser = publicUser(record);
    notify();
    return currentUser;
  }

  function logout() {
    try { globalThis.localStorage.removeItem(SESSION_KEY); } catch {}
    currentUser = null;
    notify();
  }

  function getUser() {
    return currentUser;
  }

  function onAuthChange(callback) {
    listeners.add(callback);
    return () => listeners.delete(callback);
  }

  // Recuperación local: en este dispositivo no hay correo que enviar, así que se
  // restablece la contraseña verificando el nombre que se usó al crear la cuenta.
  async function resetPassword(email, name, newPassword) {
    const cleanEmail = normalizeEmail(email);
    if (!newPassword || newPassword.length < 6) {
      throw Object.assign(new Error("Contraseña demasiado corta"), { code: "weak-password" });
    }
    const users = readJson(USERS_KEY, {});
    const record = users[cleanEmail];
    if (!record) {
      throw Object.assign(new Error("No hay ninguna cuenta con ese correo"), { code: "no-account" });
    }
    const stored = (record.name || "").trim().toLowerCase();
    if (!stored || stored !== String(name || "").trim().toLowerCase()) {
      throw Object.assign(new Error("El nombre no coincide"), { code: "bad-recovery" });
    }
    const salt = randomSalt();
    users[cleanEmail] = { ...record, salt, hash: await hashPassword(newPassword, salt) };
    if (!writeJson(USERS_KEY, users)) {
      throw Object.assign(new Error("No se pudo guardar la contraseña"), { code: "storage" });
    }
    writeJson(SESSION_KEY, cleanEmail);
    currentUser = publicUser(users[cleanEmail]);
    notify();
    return currentUser;
  }

  async function changePassword(currentPassword, newPassword) {
    if (!currentUser) throw Object.assign(new Error("Sin sesión"), { code: "no-session" });
    const users = readJson(USERS_KEY, {});
    const record = users[currentUser.email];
    if (!record) throw Object.assign(new Error("Cuenta no encontrada"), { code: "no-account" });
    if (!newPassword || newPassword.length < 6) {
      throw Object.assign(new Error("Contraseña demasiado corta"), { code: "weak-password" });
    }
    const candidate = await hashPassword(currentPassword, record.salt);
    if (candidate !== record.hash) {
      throw Object.assign(new Error("La contraseña actual no es correcta"), { code: "bad-credentials" });
    }
    const salt = randomSalt();
    users[currentUser.email] = { ...record, salt, hash: await hashPassword(newPassword, salt) };
    if (!writeJson(USERS_KEY, users)) {
      throw Object.assign(new Error("No se pudo guardar la contraseña"), { code: "storage" });
    }
    return true;
  }

  function deleteAccount() {
    if (!currentUser) return;
    const users = readJson(USERS_KEY, {});
    delete users[currentUser.email];
    writeJson(USERS_KEY, users);
    try { globalThis.localStorage.removeItem(SESSION_KEY); } catch {}
    currentUser = null;
    notify();
  }

  restoreSession();

  window.HabitFlowAuth = {
    signup, login, logout, getUser, onAuthChange, normalizeEmail,
    resetPassword, changePassword, deleteAccount
  };
})();
