/* Interfaz de HabitFlow: acceso, vistas, diálogos y copias. La lógica está en core.js. */
(function () {
  "use strict";

  const Core = window.HabitFlowCore;
  const Auth = window.HabitFlowAuth;
  const Sync = window.HabitFlowSync;
  const Chart = window.Chart;
  const cloudOn = Boolean(Sync && Sync.enabled);
  const $ = id => document.getElementById(id);
  const store = window.localStorage;

  const PREFS_KEY = "habitflow_local_prefs_v1"; // tema de este dispositivo
  const NOTICE_KEY = "habitflow_notice";        // aviso que se muestra tras recargar
  const GUEST_KEY = "habitflow_guest_v1";      // está probando la app sin cuenta
  const SEEN_KEY = "habitflow_seen_v1";        // ya ha entrado alguna vez: se salta la presentación
  const GUEST_ID = "invitado";
  const LEGACY_KEY = "atelier_habitflow_2027_v1";
  const stateKey = uid => `habitflow_state_v5:${uid}`;
  const oldStateKeys = uid => [`habitflow_2027_state_v4:${uid}`, `habitflow_2027_cloud_${uid}`];
  // Las versiones anteriores dejaban aquí el nombre y el correo del último usuario.
  ["habitflow_profile_v1", "habitflow_cloud_session_v1"].forEach(key => { try { store.removeItem(key); } catch {} });

  let state = Core.emptyState();
  let user = null;                 // { uid, email, name, createdAt }
  let now = Core.today();
  let day = now;                   // día que se ve en «Hoy»
  let month = { y: now.y, m: now.m }; // mes que se ve en «Seguimiento», «Insights» y «Datos»
  let view = "today";

  // ---------- Utilidades ----------
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const escapeHtml = text => String(text).replace(/[&<>"']/g, c => entities[c]);
  const sameDay = (a, b) => Core.ordinal(a) === Core.ordinal(b);
  const active = () => state.habits.filter(h => !Core.isArchived(h, now)); // sin los archivados
  const days = n => Core.plural(n, "día", "días");
  const readJson = key => { try { return JSON.parse(store.getItem(key) || "null"); } catch { return null; } };

  function toast(message, action) {
    const el = document.createElement("div");
    el.className = "toast";
    el.append(message);
    const timer = setTimeout(() => el.remove(), action ? 9000 : 2800);
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.addEventListener("click", () => { clearTimeout(timer); el.remove(); action.run(); });
      el.append(button);
    }
    $("toastRegion").replaceChildren(el);
  }

  // ---------- Tema ----------
  let dark = document.documentElement.classList.contains("dark"); // lo pone index.html antes de pintar
  function applyTheme() {
    document.documentElement.classList.toggle("dark", dark);
    $("themeIcon").textContent = dark ? "☀" : "◐";
    document.querySelector('meta[name="theme-color"]').content = dark ? "#121210" : "#FAF8F5";
  }
  $("themeToggle").addEventListener("click", () => {
    dark = !dark;
    try { store.setItem(PREFS_KEY, JSON.stringify({ dark })); } catch {}
    applyTheme();
    if (view === "dashboard") renderInsights();
  });
  applyTheme();

  // ---------- Estado ----------
  function persist() {
    try {
      store.setItem(stateKey(user.uid), JSON.stringify(state));
      $("storageStatus").textContent = "";
    } catch (error) {
      console.error("No se pudo guardar en este dispositivo", error);
      $("storageStatus").textContent = "No se pudo guardar en este dispositivo";
    }
  }
  // Todo cambio del usuario pasa por aquí.
  function commit() {
    if (!user) return;
    persist();
    if (cloudOn && !user.guest) Sync.save(state);
  }
  function replaceState(next) {
    state = next;
    commit();
    render();
  }
  const snapshotState = () => Core.normalizeState(JSON.parse(JSON.stringify(state)));
  function undoable(message, before) {
    toast(message, { label: "Deshacer", run: () => { replaceState(before); toast("Cambio deshecho"); } });
  }

  function loadState() {
    const saved = readJson(stateKey(user.uid)) || oldStateKeys(user.uid).map(readJson).find(Boolean);
    state = Core.normalizeState(saved);
    if (user.guest) { persist(); return; }
    // Lo apuntado antes de tener cuenta (modo de prueba) o con la primera versión se suma a la cuenta.
    const extras = [LEGACY_KEY, stateKey(GUEST_ID)].map(readJson).filter(Boolean).map(Core.normalizeState);
    const extra = extras.length ? extras.reduce((a, b) => Core.fromMaps(Core.applyPatch(Core.toMaps(a), Core.additivePatch(Core.toMaps(a), b)))) : null;
    if (extra && !cloudOn) state = Core.fromMaps(Core.applyPatch(Core.toMaps(state), Core.additivePatch(Core.toMaps(state), extra)));
    if (cloudOn) state = Sync.attach(state, extra);
    [GUEST_KEY, stateKey(GUEST_ID)].forEach(key => store.removeItem(key));
    persist();
    if (store.getItem(stateKey(user.uid))) oldStateKeys(user.uid).forEach(key => store.removeItem(key));
  }

  // Al salir no queda nada de la cuenta en este navegador; recargar vacía también el chat y la clave.
  function wipeLocal(uid) {
    [stateKey(uid), ...oldStateKeys(uid)].forEach(key => { try { store.removeItem(key); } catch {} });
  }
  function restart(notice) {
    try { if (notice) sessionStorage.setItem(NOTICE_KEY, notice); } catch {}
    location.reload();
  }

  // ---------- Acceso ----------
  const gate = $("authGate");
  const gateForm = $("gateForm");
  const GATE = {
    login: { title: "Iniciar sesión", submit: "Entrar", other: "Crear una cuenta", text: "Entra con tu correo y contraseña." },
    signup: { title: "Crear cuenta", submit: "Crear cuenta", other: "Ya tengo una cuenta", text: cloudOn ? "Una sola cuenta para el móvil y el ordenador." : "La cuenta se guarda solo en este dispositivo." },
    recover: { title: "Recuperar contraseña", submit: cloudOn ? "Enviar enlace" : "Cambiar contraseña", other: "Volver a iniciar sesión", text: cloudOn ? "Te enviaremos un enlace para elegir una contraseña nueva." : "Escribe el nombre que usaste al crear la cuenta y una contraseña nueva." }
  };
  let gateMode = "login";
  let gateBusy = false;

  function showMessage(el, text, isError = false) {
    el.textContent = text;
    el.toggleAttribute("data-error", isError);
  }
  function updateStrength() {
    const value = $("gatePassword").value;
    const score = [value.length >= 8, value.length >= 12, /[A-ZÁÉÍÓÚÑ]/.test(value) && /[a-záéíóúñ]/.test(value), /\d/.test(value), /[^\p{L}\d]/u.test(value)].filter(Boolean).length;
    const level = value.length < 6 ? 0 : Math.min(4, score);
    $("gateStrengthFill").style.width = value ? `${(level + 1) * 20}%` : "0";
    $("gateStrengthFill").style.background = level < 2 ? "var(--danger)" : level === 2 ? "var(--gold)" : "var(--ok)";
    $("gateStrengthLabel").textContent = !value ? "Mínimo 6 caracteres" : value.length < 6 ? "Demasiado corta" : ["Muy débil", "Débil", "Aceptable", "Buena", "Excelente"][level];
  }
  function setField(id, visible) {
    $(id).closest("label").hidden = !visible;
    $(id).disabled = !visible;
  }
  function setGateMode(mode) {
    gateMode = mode;
    const text = GATE[mode];
    $("gateTitle").textContent = text.title;
    $("gateDescription").textContent = text.text;
    $("gateSubmit").textContent = text.submit;
    $("gateSwitch").textContent = text.other;
    setField("gateName", mode === "signup" || (mode === "recover" && !cloudOn));
    setField("gatePassword", mode !== "recover");
    setField("gateNewPassword", mode === "recover" && !cloudOn);
    $("gatePassword").autocomplete = mode === "signup" ? "new-password" : "current-password";
    $("gatePassword").value = $("gateNewPassword").value = "";
    $("gateStrength").hidden = mode !== "signup";
    $("gateForgot").hidden = mode !== "login";
    showMessage($("gateMessage"), "");
    updateStrength();
  }
  function setGateBusy(busy) {
    gateBusy = busy;
    ["gateSubmit", "gateSwitch", "gateForgot"].forEach(id => { $(id).disabled = busy; });
    $("gateSubmit").textContent = busy ? "Un momento…" : GATE[gateMode].submit;
  }
  function openLanding() {
    ["splash", "appShell", "authGate"].forEach(id => { $(id).hidden = true; });
    $("landing").hidden = false;
    renderTryout();
  }
  // Primera pantalla sin sesión: la presentación, salvo que ya la conozca o haya un aviso que dar.
  function openStart() {
    let notice = null;
    try { notice = sessionStorage.getItem(NOTICE_KEY); } catch {}
    if (store.getItem(GUEST_KEY)) enterGuest();
    else if (notice || store.getItem(SEEN_KEY)) openGate("login");
    else openLanding();
  }
  function enterGuest() {
    store.setItem(GUEST_KEY, "1");
    enterApp({ uid: GUEST_ID, guest: true, name: "", email: "", createdAt: null });
  }
  function openGate(mode) {
    ["splash", "appShell", "landing"].forEach(id => { $(id).hidden = true; });
    gate.hidden = false;
    setGateMode(mode);
    let notice = "";
    try { notice = sessionStorage.getItem(NOTICE_KEY) || ""; sessionStorage.removeItem(NOTICE_KEY); } catch {}
    showMessage($("gateMessage"), notice);
    $(mode === "signup" ? "gateName" : "gateEmail").focus();
  }
  document.addEventListener("click", event => {
    const go = event.target.closest("[data-go]");
    if (!go) return;
    if (go.dataset.go === "try") enterGuest();
    else if (go.dataset.go === "back") { if (user) { gate.hidden = true; $("appShell").hidden = false; render(); } else openLanding(); }
    else openGate(go.dataset.go);
    window.scrollTo(0, 0);
  });

  const LOCAL_ERRORS = {
    "invalid-email": "Escribe un correo electrónico válido.",
    "weak-password": "Usa una contraseña de al menos 6 caracteres.",
    "exists": "Ya existe una cuenta con ese correo en este dispositivo.",
    "bad-credentials": "Correo o contraseña incorrectos.",
    "no-account": "No hay ninguna cuenta con ese correo en este dispositivo.",
    "bad-recovery": "El nombre no coincide con el de la cuenta.",
    "storage": "Este navegador no permite guardar datos."
  };
  const errorText = error => LOCAL_ERRORS[error && error.code] || (cloudOn ? Sync.message(error) : "No se pudo completar. Inténtalo de nuevo.");
  function passwordErrorText(error) {
    return ["bad-credentials", "auth/invalid-credential", "auth/wrong-password"].includes(error && error.code) ? "La contraseña actual no es correcta." : errorText(error);
  }

  $("gatePassword").addEventListener("input", updateStrength);
  $("gateSwitch").addEventListener("click", () => {
    setGateMode(gateMode === "login" ? "signup" : "login");
    $(gateMode === "signup" ? "gateName" : "gateEmail").focus();
  });
  $("gateForgot").addEventListener("click", () => { setGateMode("recover"); $("gateEmail").focus(); });

  gateForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (gateBusy) return;
    const name = $("gateName").value.trim();
    const email = $("gateEmail").value.trim();
    const password = $("gatePassword").value;
    const newPassword = $("gateNewPassword").value;
    const fail = (text, id) => { showMessage($("gateMessage"), text, true); $(id).focus(); };
    if (!$("gateName").disabled && !name) return fail("Escribe tu nombre.", "gateName");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Escribe un correo electrónico válido.", "gateEmail");
    if (gateMode !== "recover" && !password) return fail("Escribe tu contraseña.", "gatePassword");
    if (gateMode === "signup" && password.length < 6) return fail("Usa una contraseña de al menos 6 caracteres.", "gatePassword");
    showMessage($("gateMessage"), "");
    setGateBusy(true);
    try {
      const service = cloudOn ? Sync : { signUp: Auth.signup, signIn: Auth.login };
      if (gateMode === "signup") await service.signUp(email, password, name);
      else if (gateMode === "login") await service.signIn(email, password);
      else if (cloudOn) {
        await Sync.sendReset(email);
        showMessage($("gateMessage"), "Si ese correo tiene cuenta, recibirás un enlace para cambiar la contraseña. Mira también en spam.");
      } else await Auth.resetPassword(email, name, newPassword);
      $("gatePassword").value = $("gateNewPassword").value = "";
    } catch (error) {
      showMessage($("gateMessage"), errorText(error), true);
    } finally {
      setGateBusy(false);
    }
  });

  function renderAccount() {
    const name = user.guest ? "" : user.name || user.email.split("@")[0];
    $("accountGreeting").textContent = name ? `¡Hola, ${name}!` : "Modo de prueba";
    $("accountEmail").textContent = user.guest ? "Tus datos están solo en este navegador." : user.email;
    $("avatarInitial").textContent = name ? name[0].toUpperCase() : "·";
    $("guestBar").hidden = !user.guest;
    document.querySelectorAll("[data-account-only]").forEach(el => { el.hidden = user.guest; });
    $("syncBadge").hidden = !cloudOn || Boolean(user.guest);
    const cloud = cloudOn && !user.guest;
    $("cloudNote").textContent = cloud ? "Tus datos se guardan en este dispositivo y en la nube." : "Tus datos se guardan solo en este dispositivo.";
    document.querySelectorAll("[data-cloud-only]").forEach(el => { el.hidden = !cloud; });
  }
  function enterApp(next) {
    if (user && user.uid === next.uid) return;
    user = next;
    if (!user.guest) store.setItem(SEEN_KEY, "1");
    refreshToday();
    day = now;
    month = { y: now.y, m: now.m };
    renderAccount();
    loadState();
    $("splash").hidden = true;
    gate.hidden = true;
    $("landing").hidden = true;
    $("appShell").hidden = false;
    render();
  }

  // Menú de cuenta
  const accountMenu = $("accountMenu");
  function toggleMenu(open) {
    accountMenu.hidden = !open;
    $("accountButton").setAttribute("aria-expanded", String(open));
  }
  $("accountButton").addEventListener("click", () => toggleMenu(accountMenu.hidden));
  document.addEventListener("click", event => { if (!event.target.closest(".account-menu")) toggleMenu(false); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !accountMenu.hidden) { toggleMenu(false); $("accountButton").focus(); }
  });

  $("logoutAccount").addEventListener("click", async () => {
    toggleMenu(false);
    saveNote();
    const uid = user.uid;
    if (!cloudOn) { Auth.logout(); restart(); return; }
    $("logoutAccount").disabled = true;
    const settled = await Sync.settle();
    $("logoutAccount").disabled = false;
    if (!settled && !(await ask({
      title: "Hay cambios sin subir", action: "Cerrar sesión",
      text: "Se quedarán guardados en este navegador y se subirán cuando vuelvas a entrar aquí con esta cuenta."
    }))) return;
    try { await Sync.signOut(); } catch (error) { console.error(error); }
    wipeLocal(uid);
    restart();
  });

  $("deleteAccountBtn").addEventListener("click", async () => {
    toggleMenu(false);
    const uid = user.uid;
    const done = await ask({
      title: "Borrar cuenta y datos", action: "Borrar para siempre", danger: true, password: cloudOn,
      text: cloudOn ? "Se borrarán tu cuenta y todos tus datos, también en la nube y en tus otros dispositivos. No se puede deshacer." : "Se borrarán tu cuenta y todos tus datos de este dispositivo. No se puede deshacer.",
      run: password => (cloudOn ? Sync.deleteAccount(password) : Auth.deleteAccount())
    });
    if (!done) return;
    wipeLocal(uid);
    store.removeItem(SEEN_KEY);
    restart("Tu cuenta y tus datos se han borrado.");
  });

  // ---------- Diálogos ----------
  document.querySelectorAll("dialog").forEach(dialog => {
    dialog.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => dialog.close()));
  });

  // Pregunta antes de algo importante. Si hay «run», el diálogo espera a que termine y enseña el error.
  const askDialog = $("askDialog");
  let askOptions = null, askResolve = null, askResult = false;
  function ask(options) {
    askOptions = options; askResult = false;
    $("askTitle").textContent = options.title;
    $("askText").textContent = options.text;
    $("askSubmit").textContent = options.action;
    $("askSubmit").classList.toggle("btn-solid-danger", Boolean(options.danger));
    setField("askPassword", Boolean(options.password));
    $("askPassword").value = "";
    showMessage($("askMessage"), "");
    askDialog.showModal();
    return new Promise(resolve => { askResolve = resolve; });
  }
  $("askForm").addEventListener("submit", async event => {
    event.preventDefault();
    const password = $("askPassword").value;
    if (askOptions.password && !password) { showMessage($("askMessage"), "Escribe tu contraseña para confirmar.", true); return; }
    if (askOptions.run) {
      $("askSubmit").disabled = true;
      try { await askOptions.run(password); } catch (error) {
        console.error(error);
        showMessage($("askMessage"), passwordErrorText(error), true);
        return;
      } finally { $("askSubmit").disabled = false; }
    }
    askResult = true;
    askDialog.close();
  });
  askDialog.addEventListener("cancel", event => { if ($("askSubmit").disabled) event.preventDefault(); });
  askDialog.addEventListener("close", () => { $("askPassword").value = ""; askResolve(askResult); });

  // Contraseña
  $("changePasswordBtn").addEventListener("click", () => {
    toggleMenu(false);
    $("passwordForm").reset();
    showMessage($("passwordMessage"), "");
    $("passwordDialog").showModal();
  });
  $("passwordForm").addEventListener("submit", async event => {
    event.preventDefault();
    const current = $("pwdCurrent").value, next = $("pwdNew").value;
    const fail = text => showMessage($("passwordMessage"), text, true);
    if (!current) return fail("Escribe tu contraseña actual.");
    if (next.length < 6) return fail("La nueva contraseña debe tener al menos 6 caracteres.");
    if (next !== $("pwdRepeat").value) return fail("Las contraseñas nuevas no coinciden.");
    $("passwordSubmit").disabled = true;
    try {
      await (cloudOn ? Sync : Auth).changePassword(current, next);
      $("passwordForm").reset();
      $("passwordDialog").close();
      toast("Contraseña actualizada");
    } catch (error) { fail(passwordErrorText(error)); }
    finally { $("passwordSubmit").disabled = false; }
  });

  // Hábito: el mismo diálogo crea y edita
  const habitDialog = $("habitDialog");
  let editing = null;
  $("habitFreq").innerHTML = Object.entries(Core.FREQUENCIES).map(([key, label]) => `<option value="${key}">${label}</option>`).join("");
  $("habitDays").innerHTML = Core.WEEKDAYS.map((name, i) => `<button type="button" class="day-chip" data-weekday="${i}" aria-pressed="false" aria-label="${name}">${Core.WEEKDAYS_SHORT[i]}</button>`).join("");
  const dayChips = [...$("habitDays").children];
  const selectedDays = () => dayChips.filter(c => c.getAttribute("aria-pressed") === "true").map(c => Number(c.dataset.weekday));
  const selectDays = list => dayChips.forEach((c, i) => c.setAttribute("aria-pressed", String(list.includes(i))));

  $("habitMoment").innerHTML = Object.entries(Core.MOMENTS).map(([key, label]) => `<option value="${key}">${label}</option>`).join("");
  $("habitColors").innerHTML = Object.entries(Core.COLORS).map(([value, name]) => `<label class="swatch" title="${name}"><input type="radio" name="habitColor" value="${value}" aria-label="${name}"><i${value ? ` style="background:${value}"` : ""}></i></label>`).join("");

  function updateHabitForm(suggestGoal) {
    const freq = $("habitFreq").value;
    const chosen = selectedDays();
    if (freq === "weekly" && chosen.length !== 1) selectDays([chosen.length ? chosen[0] : 0]);
    $("habitDaysField").hidden = freq !== "weekly" && freq !== "custom";
    $("habitDaysLabel").textContent = freq === "weekly" ? "¿Qué día?" : "¿Qué días?";
    setField("habitTimes", freq === "times");
    setField("habitNewCat", $("habitCat").value === OTHER);
    const possible = Core.dueDaysInMonth({ freq, days: selectedDays(), times: Number($("habitTimes").value) || 1 }, now.y, now.m);
    if (suggestGoal && possible) $("habitGoal").value = freq === "daily" ? 22 : possible;
    $("habitGoalHint").textContent = possible ? `Este mes ${freq === "times" ? "serían unos" : "toca"} ${days(possible)}.` : "Elige al menos un día.";
  }
  const OTHER = "__otra";
  $("habitCat").addEventListener("change", () => { updateHabitForm(false); if ($("habitCat").value === OTHER) $("habitNewCat").focus(); });
  $("habitTimes").addEventListener("input", () => updateHabitForm(true));
  $("habitFreq").addEventListener("change", () => updateHabitForm(true));
  $("habitDays").addEventListener("click", event => {
    const chip = event.target.closest(".day-chip");
    if (!chip) return;
    if ($("habitFreq").value === "weekly") selectDays([Number(chip.dataset.weekday)]);
    else chip.setAttribute("aria-pressed", String(chip.getAttribute("aria-pressed") !== "true"));
    updateHabitForm(true);
  });

  function openHabit(id = null, preset = {}) {
    editing = state.habits.find(h => h.id === id) || null;
    const habit = editing || { name: "", cat: "Salud", goal: 22, freq: "daily", days: [], times: 3, target: 1, unit: "", moment: "any", time: "", color: "", why: "", ...preset };
    const categories = [...new Set([...Core.CATEGORIES, ...state.habits.map(h => h.cat), habit.cat])];
    $("habitDialogTitle").textContent = editing ? "Editar hábito" : "Nuevo hábito";
    $("habitSubmit").textContent = editing ? "Guardar cambios" : "Crear hábito";
    $("habitTools").hidden = !editing;
    $("habitArchive").textContent = editing && editing.archived ? "Recuperar" : "Archivar";
    $("habitName").value = habit.name;
    $("habitCat").innerHTML = `${categories.map(c => `<option${c === habit.cat ? " selected" : ""}>${escapeHtml(c)}</option>`).join("")}<option value="${OTHER}">Otra…</option>`;
    $("habitNewCat").value = "";
    $("habitGoal").value = habit.goal;
    $("habitFreq").value = habit.freq;
    $("habitTimes").value = habit.times || 3;
    $("habitTarget").value = habit.target;
    $("habitUnit").value = habit.unit;
    $("habitMoment").value = habit.moment;
    $("habitTime").value = habit.time;
    $("habitWhy").value = habit.why;
    document.querySelector(`[name="habitColor"][value="${habit.color}"]`).checked = true;
    $("habitMore").open = Boolean(habit.target > 1 || habit.time || habit.why || habit.color || habit.moment !== "any");
    selectDays(habit.days);
    updateHabitForm(false);
    showMessage($("habitMessage"), "");
    habitDialog.showModal();
    if (!editing) $("habitName").focus();
  }
  $("habitForm").addEventListener("submit", event => {
    event.preventDefault();
    const name = $("habitName").value.trim();
    const goal = Math.round(Number($("habitGoal").value));
    const freq = $("habitFreq").value;
    const chosen = selectedDays();
    const fail = text => showMessage($("habitMessage"), text, true);
    if (!name) return fail("Escribe un nombre para el hábito.");
    if (state.habits.some(h => h !== editing && h.name.toLowerCase() === name.toLowerCase())) return fail("Ya tienes un hábito con ese nombre.");
    if (freq === "custom" && !chosen.length) return fail("Elige al menos un día de la semana.");
    if (!(goal >= 1 && goal <= 31)) return fail("La meta debe estar entre 1 y 31 días.");
    const newCat = $("habitNewCat").value.trim();
    if ($("habitCat").value === OTHER && !newCat) return fail("Escribe el nombre de la categoría.");
    const values = Core.normalizeState({ habits: [{
      ...(editing || {}), id: editing ? editing.id : Core.newHabitId(), name, goal, freq,
      cat: $("habitCat").value === OTHER ? newCat : $("habitCat").value,
      days: freq === "weekly" || freq === "custom" ? chosen : [], times: $("habitTimes").value,
      target: $("habitTarget").value, unit: $("habitUnit").value, moment: $("habitMoment").value, time: $("habitTime").value,
      color: document.querySelector('[name="habitColor"]:checked').value, why: $("habitWhy").value,
      order: editing ? editing.order : nextOrder()
    }] }).habits[0];
    // Puede haber llegado un cambio de otro dispositivo con el diálogo abierto: se busca por id.
    state.habits = state.habits.some(h => h.id === values.id) ? state.habits.map(h => (h.id === values.id ? values : h)) : [...state.habits, values];
    commit();
    habitDialog.close();
    render();
    toast(editing ? "Hábito actualizado" : "Hábito creado");
  });
  $("habitRemove").addEventListener("click", () => {
    const before = snapshotState();
    const { id, name } = editing;
    state.habits = state.habits.filter(h => h.id !== id);
    for (const section of [state.checks, state.amounts]) for (const key of Object.keys(section)) if (Core.parseCheckKey(key).id === id) delete section[key];
    commit();
    habitDialog.close();
    render();
    undoable(`«${name}» eliminado con todas sus marcas`, before);
  });
  const nextOrder = () => Math.max(-1, ...state.habits.map(h => h.order)) + 1;
  function changeHabit(id, values) {
    state.habits = state.habits.map(h => (h.id === id ? { ...h, ...values } : h));
    commit();
    render();
  }
  $("habitArchive").addEventListener("click", () => {
    const before = snapshotState(), { id, name, archived } = editing;
    habitDialog.close();
    changeHabit(id, { archived: archived ? "" : Core.toISO(now) });
    undoable(archived ? `«${name}» vuelve a estar activo` : `«${name}» archivado. Su historial se conserva`, before);
  });
  function moveHabit(step) {
    const list = active(), from = list.findIndex(h => h.id === editing.id), to = from + step;
    if (from < 0 || to < 0 || to >= list.length) return;
    list.splice(to, 0, ...list.splice(from, 1));
    const order = new Map(list.map((h, i) => [h.id, i]));
    state.habits = state.habits.map(h => ({ ...h, order: order.has(h.id) ? order.get(h.id) : list.length + h.order })).sort((a, b) => a.order - b.order || a.id - b.id);
    editing = state.habits.find(h => h.id === editing.id);
    commit();
    render();
    showMessage($("habitMessage"), `Ahora está en el puesto ${to + 1} de ${list.length}.`);
  }
  $("habitUp").addEventListener("click", () => moveHabit(-1));
  $("habitDown").addEventListener("click", () => moveHabit(1));

  document.addEventListener("click", event => {
    const button = event.target.closest("[data-new-habit]");
    if (button) openHabit(null, button.dataset.name ? { name: button.dataset.name, cat: button.dataset.cat } : {});
  });
  // Ideas para quien empieza. No se añade nada hasta que la persona lo crea.
  const IDEAS = [["Beber agua", "Salud"], ["Leer", "Aprendizaje"], ["Caminar", "Fitness"], ["Meditar", "Mente"], ["Estudiar un idioma", "Aprendizaje"], ["Ahorrar", "Finanzas"]];
  const ideasHtml = `<div class="ideas"><span>¿Sin ideas?</span>${IDEAS.map(([name, cat]) => `<button type="button" class="chip-btn" data-new-habit data-name="${name}" data-cat="${cat}">${name}</button>`).join("")}</div>`;

  // Alta rápida, pegada a la tabla: escribir, Intro y a por el siguiente.
  $("quickForm").addEventListener("submit", event => {
    event.preventDefault();
    const name = $("quickName").value.trim();
    if (!name) { $("quickName").focus(); return; }
    if (state.habits.some(h => h.name.toLowerCase() === name.toLowerCase())) { toast("Ya tienes un hábito con ese nombre"); return; }
    state.habits = [...state.habits, Core.normalizeState({ habits: [{ id: Core.newHabitId(), name, cat: "Salud", freq: $("quickFreq").value, order: nextOrder() }] }).habits[0]];
    $("quickName").value = "";
    commit();
    render();
    $("quickName").focus();
  });
  $("quickMore").addEventListener("click", () => { const name = $("quickName").value.trim(); $("quickName").value = ""; openHabit(null, { name }); });
  $("quickFreq").innerHTML = ["daily", "weekdays"].map(key => `<option value="${key}">${Core.FREQUENCIES[key]}</option>`).join("");

  // Ficha de un hábito: rachas, últimas 16 semanas y reparto por día
  const detailDialog = $("detailDialog");
  let detailId = null;
  function openDetail(id) {
    const habit = state.habits.find(h => h.id === id);
    if (!habit) return;
    detailId = id;
    const detail = Core.habitDetail(state, habit, now), max = Math.max(1, ...detail.weekdays);
    $("detailTitle").textContent = habit.name;
    $("detailInfo").textContent = [habit.cat, Core.frequencyLabel(habit), habit.target > 1 ? `${habit.target} ${habit.unit}`.trim() : "", habit.time ? `a las ${habit.time}` : ""].filter(Boolean).join(" · ");
    $("detailWhy").textContent = habit.why;
    $("detailWhy").hidden = !habit.why;
    $("detailBody").style.setProperty("--h", habit.color || "var(--accent)");
    $("detailBody").innerHTML = `<dl class="detail-stats"><div><dt>Racha</dt><dd>${detail.current}</dd></div><div><dt>La mejor</dt><dd>${detail.best}</dd></div><div><dt>Total</dt><dd>${detail.total}</dd></div></dl>
      <h3>Últimas 16 semanas</h3><div class="detail-weeks" role="img" aria-label="${detail.weeks.flat().filter(d => d.checked).length} días hechos en 16 semanas">${detail.weeks.map(w => `<div>${w.map(d => `<i class="${d.checked ? "on" : d.future || !d.due ? "off" : ""}" title="${Core.toISO(d)}"></i>`).join("")}</div>`).join("")}</div>
      <h3>${detail.bestDay ? `Lo haces más los ${/s$/.test(detail.bestDay) ? detail.bestDay : `${detail.bestDay}s`}` : "Reparto por día"}</h3><div class="detail-days">${detail.weekdays.map((n, i) => `<div><span class="bar"><i style="height:${(n / max) * 100}%"></i></span><b>${n}</b>${Core.WEEKDAYS_SHORT[i]}</div>`).join("")}</div>`;
    detailDialog.showModal();
  }
  $("detailEdit").addEventListener("click", () => { detailDialog.close(); openHabit(detailId); });

  // ---------- Navegación ----------
  function showView(name) {
    saveNote();
    view = name;
    document.querySelectorAll(".nav-btn").forEach(b => {
      const active = b.dataset.view === name;
      b.classList.toggle("active", active);
      if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === `view-${name}`));
    window.scrollTo(0, 0);
    render();
    if (name === "monthly") scrollToToday();
  }
  document.querySelectorAll(".nav-btn").forEach(btn => btn.addEventListener("click", () => showView(btn.dataset.view)));

  function setDay(next) {
    saveNote();
    day = next;
    render();
  }
  $("dayPrev").addEventListener("click", () => setDay(Core.addDays(day, -1)));
  $("dayNext").addEventListener("click", () => setDay(Core.addDays(day, 1)));
  $("dayToday").addEventListener("click", () => { refreshToday(); setDay(now); });
  $("dayInput").addEventListener("change", () => { const next = Core.fromISO($("dayInput").value); if (next) setDay(next); else render(); });

  // Selector de mes, igual en las tres vistas que lo usan
  document.querySelectorAll("[data-month-nav]").forEach(nav => {
    nav.innerHTML = `<button class="icon-btn" type="button" data-step="-1" aria-label="Mes anterior">‹</button>
      <select data-month aria-label="Mes">${Core.MONTHS.map((m, i) => `<option value="${i}">${m}</option>`).join("")}</select>
      <select data-year aria-label="Año"></select>
      <button class="icon-btn" type="button" data-step="1" aria-label="Mes siguiente">›</button>`;
    nav.addEventListener("click", event => {
      const step = event.target.closest("[data-step]");
      if (step) setMonth(Core.addMonths(month.y, month.m, Number(step.dataset.step)));
    });
    nav.addEventListener("change", () => setMonth({ y: Number(nav.querySelector("[data-year]").value), m: Number(nav.querySelector("[data-month]").value) }));
  });
  function setMonth(next) {
    month = next;
    render();
    if (view === "monthly") scrollToToday();
  }
  function renderMonthNav() {
    const years = Core.yearsWithData(state);
    [now.y - 1, now.y, now.y + 1, month.y].forEach(y => years.add(y));
    const options = [...years].sort().map(y => `<option>${y}</option>`).join("");
    document.querySelectorAll("[data-month-nav]").forEach(nav => {
      nav.querySelector("[data-year]").innerHTML = options;
      nav.querySelector("[data-year]").value = month.y;
      nav.querySelector("[data-month]").value = month.m;
    });
  }

  // Si la app sigue abierta al pasar la medianoche, «Hoy» avanza solo.
  function refreshToday() {
    const current = Core.today();
    if (sameDay(current, now)) return false;
    if (sameDay(day, now)) { saveNote(); day = current; }
    if (month.y === now.y && month.m === now.m) month = { y: current.y, m: current.m };
    now = current;
    return true;
  }
  const checkMidnight = () => { if (refreshToday() && user) render(); };
  setInterval(checkMidnight, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkMidnight(); else saveNote(); });
  window.addEventListener("pagehide", saveNote);

  // ---------- Marcas, ánimo y nota ----------
  function toggleCheck(id, date) {
    const habit = state.habits.find(h => h.id === id);
    if (!habit) return;
    const key = Core.checkKey(date, id);
    if (state.checks[key]) { delete state.checks[key]; delete state.amounts[key]; }
    else if (Core.canMark(habit, date)) {
      state.checks[key] = true;
      if (habit.target > 1) state.amounts[key] = habit.target;
    } else return;
    commit();
    render();
  }
  // Hábitos con cantidad: se dan por hechos al llegar al objetivo.
  function addAmount(id, date, step) {
    const habit = state.habits.find(h => h.id === id);
    if (!habit || !(Core.canMark(habit, date) || Core.isChecked(state, habit, date))) return;
    const key = Core.checkKey(date, id);
    const value = Math.max(0, (state.amounts[key] ?? (state.checks[key] ? habit.target : 0)) + step);
    if (value) state.amounts[key] = value; else delete state.amounts[key];
    if (value >= habit.target) state.checks[key] = true; else delete state.checks[key];
    commit();
    render();
  }
  $("restBtn").addEventListener("click", () => {
    const key = Core.dayKey(day);
    if (state.skips[key]) delete state.skips[key]; else state.skips[key] = true;
    commit();
    render();
    toast(state.skips[key] ? "Día de descanso: no rompe tu racha" : "Vuelve a ser un día normal");
  });

  $("moodRow").addEventListener("click", event => {
    const btn = event.target.closest(".mood-btn");
    if (!btn) return;
    const key = Core.dayKey(day), value = Number(btn.dataset.mood);
    if (state.moods[key] === value) delete state.moods[key]; else state.moods[key] = value;
    commit();
    render();
  });

  // La nota recuerda a qué día pertenece desde la primera tecla: nada de lo que pase entre medias
  // (marcar un hábito, cambiar de día, un aviso de la nube) puede pisar lo escrito.
  const noteField = $("dayNote");
  let noteDraft = null; // clave del día con texto sin guardar
  let noteTimer = null;
  noteField.addEventListener("input", () => {
    noteDraft = Core.dayKey(day);
    $("dayNoteCount").textContent = `${noteField.value.length}/${Core.MAX_NOTE}`;
    $("dayNoteSaved").textContent = "Guardando…";
    clearTimeout(noteTimer);
    noteTimer = setTimeout(saveNote, 600);
  });
  noteField.addEventListener("blur", saveNote);
  function saveNote() {
    clearTimeout(noteTimer);
    if (!noteDraft || !user) return;
    const key = noteDraft, text = noteField.value.slice(0, Core.MAX_NOTE);
    noteDraft = null;
    if (text.trim()) state.notes[key] = text; else delete state.notes[key];
    commit();
    $("dayNoteSaved").textContent = "Guardado ✓";
    setTimeout(() => { if (!noteDraft) $("dayNoteSaved").textContent = ""; }, 1800);
  }

  // ---------- Vista: Hoy ----------
  const longDate = date => new Date(date.y, date.m, date.d, 12).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  function renderToday() {
    const isToday = sameDay(day, now), resting = Boolean(state.skips[Core.dayKey(day)]);
    const stats = Core.dayStats(state, day);
    const monthly = Core.monthStats(state, day.y, day.m, now);
    const streak = Core.streaks(state, day);
    const total = Core.totals(state);

    $("todayEyebrow").textContent = isToday ? "Hoy" : Core.ordinal(day) < Core.ordinal(now) ? "Día pasado" : "Día futuro";
    $("todayTitle").textContent = longDate(day);
    $("todaySubtitle").textContent = isToday ? "Tu ritual diario de constancia y bienestar." : "Estás viendo otro día. Lo que marques se guardará en esa fecha.";
    $("dayInput").value = Core.toISO(day);
    $("dayToday").hidden = isToday;
    $("restBtn").setAttribute("aria-pressed", String(resting));
    $("restBtn").textContent = resting ? "Quitar descanso" : "Descansar este día";
    $("restBtn").hidden = !active().length;

    $("kpiTodayLabel").textContent = isToday ? "Completados hoy" : "Completados ese día";
    $("kpiTodayDone").textContent = `${stats.done}/${stats.due}`;
    $("kpiTodayPct").textContent = stats.due ? `${stats.pct} % del día` : state.habits.length ? "Día de descanso" : "Aún no hay hábitos";
    $("kpiMonthPct").textContent = `${monthly.pct} %`;
    $("kpiMonthTotal").textContent = `${Core.plural(monthly.checks, "marca", "marcas")} en ${Core.MONTHS[day.m].toLowerCase()}`;
    $("kpiStreak").textContent = days(streak.current);
    $("kpiBestStreak").textContent = `Mejor racha: ${days(streak.best)}`;
    $("kpiXP").textContent = `${total.xp} XP`;
    $("kpiLevelText").textContent = `Nivel ${total.level} · ${total.title}`;
    $("todayRingFill").style.strokeDashoffset = String(100 - stats.pct);
    $("todayRingFill").style.opacity = stats.pct ? "1" : "0";
    $("todayRingText").textContent = `${stats.pct}%`;

    const mood = state.moods[Core.dayKey(day)];
    document.querySelectorAll(".mood-btn").forEach(btn => btn.setAttribute("aria-pressed", String(Number(btn.dataset.mood) === mood)));
    if (!noteDraft) {
      const note = state.notes[Core.dayKey(day)] || "";
      if (noteField.value !== note) noteField.value = note;
      $("dayNoteCount").textContent = `${note.length}/${Core.MAX_NOTE}`;
    }

    const list = $("todayList");
    if (!monthly.habits.some(h => !Core.isArchived(h, day) || Core.isChecked(state, h, day))) {
      $("todayListSub").textContent = "";
      list.innerHTML = `<div class="empty-state"><strong>Crea tu primer hábito</strong>Elige qué quieres hacer, qué días y cuántas veces al mes.<div class="empty-controls"><button class="btn-primary" type="button" data-new-habit>+ Nuevo hábito</button></div>${ideasHtml}</div>`;
      return;
    }
    const left = stats.due - stats.done;
    $("todayListSub").textContent = resting ? "Día de descanso. Tu racha sigue a salvo." : !stats.due ? "No hay nada pendiente." : left ? `Te ${left === 1 ? "queda" : "quedan"} ${left} de ${stats.due}.` : "Todo hecho. ¡Buen trabajo!";
    const focused = list.contains(document.activeElement) ? [document.activeElement.dataset.habit, document.activeElement.className.split(" ")[0]] : null;
    const rows = monthly.habits.map(h => ({ ...h, done: Core.isChecked(state, h, day), can: Core.canMark(h, day) })).filter(h => h.done || !Core.isArchived(h, day));
    const card = h => {
      const run = Core.streaks(state, day, h.id).current, open = h.can || h.done, amount = state.amounts[Core.checkKey(day, h.id)] ?? (h.done ? h.target : 0);
      const week = h.freq === "times" ? `${Core.weekCount(state, h, day)} de ${h.times} esta semana` : `${h.count}/${h.goal} este mes`;
      return `<div class="habit-row"${h.color ? ` style="--h:${h.color}"` : ""}><button type="button" class="habit-card${h.done ? " done" : ""}${open ? "" : " off"}" data-habit="${h.id}" aria-pressed="${h.done}"${open ? "" : " disabled"}>
        <span class="habit-main">
          <span class="habit-check" aria-hidden="true">${h.done ? "✓" : ""}</span>
          <span class="habit-text">
            <span class="habit-name">${escapeHtml(h.name)}</span>
            <span class="habit-meta">
              <span class="cat-tag">${escapeHtml(h.cat)}</span>
              ${h.freq === "daily" || h.freq === "times" ? "" : `<span class="freq-tag">${Core.frequencyLabel(h)}</span>`}
              <span class="habit-progress">${week}${run > 1 && h.freq !== "times" ? ` · racha de ${run}` : ""}${h.time ? ` · ${h.time}` : ""}</span>
            </span>
          </span>
        </span>
        <span class="habit-xp">${!open ? "No toca" : h.target > 1 ? `<b>${amount}/${h.target}</b> ${escapeHtml(h.unit)}` : `+${Core.XP_PER_CHECK} XP`}</span>
      </button>${h.target > 1 && open ? `<button type="button" class="habit-less" data-less="${h.id}" data-habit="${h.id}" aria-label="Quitar uno a ${escapeHtml(h.name)}"${amount ? "" : " disabled"}>−</button>` : ""}</div>`;
    };
    // Con momentos del día se agrupa; los que hoy no tocan van siempre al final.
    const usable = rows.filter(h => h.can || h.done), rest = rows.filter(h => !h.can && !h.done);
    const grouped = usable.some(h => h.moment !== "any");
    const group = (title, items) => (items.length ? `<h3 class="habit-group">${title}</h3>${items.map(card).join("")}` : "");
    list.innerHTML = (grouped ? ["morning", "afternoon", "night", "any"].map(key => group(Core.MOMENTS[key], usable.filter(h => h.moment === key))).join("") : usable.map(card).join(""))
      + (grouped ? group("Otros días", rest) : rest.map(card).join(""));
    if (focused) list.querySelector(`.${focused[1]}[data-habit="${focused[0]}"]`)?.focus({ preventScroll: true });
  }
  $("todayList").addEventListener("click", event => {
    const less = event.target.closest("[data-less]"), button = event.target.closest(".habit-card");
    if (less) addAmount(Number(less.dataset.less), day, -1);
    else if (button) {
      const id = Number(button.dataset.habit), habit = state.habits.find(h => h.id === id);
      if (habit.target > 1) addAmount(id, day, 1); else toggleCheck(id, day);
    }
  });

  // ---------- Vista: Seguimiento ----------
  const monthlyTable = $("monthlyTable");
  function renderMonthly() {
    const stats = Core.monthStats(state, month.y, month.m, now);
    const dates = Array.from({ length: stats.days }, (_, i) => ({ y: month.y, m: month.m, d: i + 1 }));
    const columnClass = date => (sameDay(date, now) ? "today-col" : Core.weekdayOf(date.y, date.m, date.d) > 4 ? "weekend-col" : "");
    const head = dates.map(date => `<th scope="col" class="${columnClass(date)}"><small>${Core.WEEKDAYS_SHORT[Core.weekdayOf(date.y, date.m, date.d)]}</small>${date.d}</th>`).join("");
    const body = stats.habits.map(h => {
      const name = escapeHtml(h.name);
      const cells = dates.map(date => {
        const checked = Core.isChecked(state, h, date), enabled = checked || Core.canMark(h, date);
        const amount = h.target > 1 ? state.amounts[Core.checkKey(date, h.id)] : 0;
        return `<td class="${columnClass(date)}"><button type="button" class="cell-box${checked ? " checked" : ""}${enabled ? "" : " off"}" data-habit="${h.id}" data-day="${date.d}" aria-label="${name}, día ${date.d}" aria-pressed="${checked}"${enabled ? "" : ' disabled title="No toca este día"'}>${amount && !checked ? amount : checked ? "✓" : ""}</button></td>`;
      }).join("");
      return `<tr><th scope="row" class="habit-col"><button type="button" class="habit-edit" data-edit="${h.id}" title="Ver la ficha"><strong>${h.color ? `<i class="dot" style="background:${h.color}"></i>` : ""}${name}</strong><span class="habit-edit-meta">${escapeHtml(h.cat)} · ${Core.frequencyLabel(h)}</span></button></th>${cells}<td class="row-total">${h.count}/${h.goal}</td><td class="row-pct${h.pct >= 100 ? " met" : ""}">${h.pct}%</td></tr>`;
    }).join("");
    const blank = `<tr class="blank"><th scope="row" class="habit-col">Tu tabla está vacía</th>${dates.map(date => `<td class="${columnClass(date)}"><span class="cell-box off"></span></td>`).join("")}<td></td><td></td></tr>`;
    $("monthlyIdeas").innerHTML = active().length ? "" : ideasHtml;
    monthlyTable.innerHTML = `<thead><tr><th scope="col" class="habit-col">Hábito</th>${head}<th scope="col">Hecho</th><th scope="col">%</th></tr></thead><tbody>${body || blank}</tbody>`;
  }
  function scrollToToday() {
    const cell = monthlyTable.querySelector("th.today-col");
    const wrap = monthlyTable.parentElement;
    wrap.scrollLeft = cell ? cell.offsetLeft - monthlyTable.querySelector("th.habit-col").offsetWidth - 60 : 0;
  }
  monthlyTable.addEventListener("click", event => {
    const edit = event.target.closest("[data-edit]");
    if (edit) { openDetail(Number(edit.dataset.edit)); return; }
    const cell = event.target.closest("button.cell-box");
    if (!cell) return;
    const { habit, day: d } = cell.dataset;
    toggleCheck(Number(habit), { ...month, d: Number(d) });
    monthlyTable.querySelector(`[data-habit="${habit}"][data-day="${d}"]`)?.focus({ preventScroll: true });
  });

  // ---------- Vista: Insights ----------
  let charts = [];
  function renderInsights() {
    const stats = Core.monthStats(state, month.y, month.m, now);
    const list = Core.insights(state, month.y, month.m, now);
    $("insightsList").innerHTML = (list.length ? list : ["Crea hábitos y marca días para ver observaciones."]).map(t => `<li>${escapeHtml(t)}</li>`).join("");
    $("rankingList").innerHTML = stats.habits.length
      ? [...stats.habits].sort((a, b) => b.pct - a.pct).map((h, i) => `<div class="ranking-row"><div class="rank">${i + 1}. ${escapeHtml(h.name)}<small>${escapeHtml(h.cat)}</small></div><div class="rank-val">${h.pct}% (${h.count}/${h.goal})</div></div>`).join("")
      : `<div class="empty-state compact">Crea hábitos en «Seguimiento» para ver el ranking.</div>`;

    charts.forEach(chart => chart.destroy());
    charts = [];
    if (!Chart) return;
    const css = getComputedStyle(document.documentElement);
    const color = name => css.getPropertyValue(name).trim();
    const muted = color("--text-muted"), accent = color("--accent"), grid = color("--border");
    const base = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } };
    const axis = { ticks: { color: muted }, grid: { display: false } };
    const categories = Object.entries(stats.categories);
    const percentOf = c => (c.goal ? Math.round((c.done / c.goal) * 100) : 0);
    $("dailyChart").setAttribute("aria-label", `Hábitos completados por día: ${stats.checks} marcas en el mes`);
    $("catChart").setAttribute("aria-label", `Cumplimiento por categoría: ${categories.map(([name, c]) => `${name} ${percentOf(c)} %`).join(", ") || "sin datos"}`);
    try {
      charts.push(new Chart($("dailyChart"), {
        type: "bar",
        data: { labels: stats.perDay.map((_, i) => i + 1), datasets: [{ label: "Completados", data: stats.perDay, backgroundColor: accent, borderRadius: 4 }] },
        options: { ...base, scales: { x: { ...axis, ticks: { color: muted, maxRotation: 0, autoSkipPadding: 8 } }, y: { beginAtZero: true, suggestedMax: 3, ticks: { color: muted, precision: 0 }, grid: { color: grid } } } }
      }));
      charts.push(new Chart($("catChart"), {
        type: "bar",
        data: { labels: categories.map(([name]) => name), datasets: [{ label: "Cumplimiento (%)", data: categories.map(([, c]) => percentOf(c)), backgroundColor: color("--gold"), borderRadius: 4, maxBarThickness: 28 }] },
        options: { ...base, indexAxis: "y", scales: { x: { min: 0, max: 100, ticks: { color: muted, callback: v => `${v}%` }, grid: { color: grid } }, y: axis } }
      }));
      const moods = Core.moodStats(state, month.y, month.m).values, byDay = new Map(moods.map(v => [v.d, v.value]));
      $("moodChart").closest(".card").hidden = moods.length < 2;
      if (moods.length > 1) charts.push(new Chart($("moodChart"), {
        type: "line",
        data: { labels: stats.perDay.map((_, i) => i + 1), datasets: [{ label: "Ánimo", data: stats.perDay.map((_, i) => byDay.get(i + 1) ?? null), borderColor: accent, backgroundColor: accent, spanGaps: true, tension: 0.3, pointRadius: 3 }] },
        options: { ...base, scales: { x: { ...axis, ticks: { color: muted, maxRotation: 0, autoSkipPadding: 8 } }, y: { min: 1, max: 5, ticks: { color: muted, stepSize: 1, callback: v => ["", "Agotado", "Bajo", "Equilibrado", "Enfocado", "Pleno"][v] }, grid: { color: grid } } } }
      }));
    } catch (error) { console.warn("Gráficas no disponibles", error); }
  }

  // ---------- Vista: Datos ----------
  function renderData() {
    $("annualTitle").textContent = `Resumen de ${month.y}`;
    $("annualTable").innerHTML = `<thead><tr><th scope="col">Mes</th><th scope="col">Marcas</th><th scope="col">Meta</th><th scope="col">Cumplimiento</th></tr></thead><tbody>${Core.MONTHS.map((name, m) => {
      const stats = Core.monthStats(state, month.y, m, now);
      return `<tr${stats.checks ? "" : ' class="quiet"'}><th scope="row">${name}</th><td>${stats.checks || "–"}</td><td>${stats.checks ? stats.goals : "–"}</td><td class="row-pct">${stats.checks ? `${stats.pct}%` : "–"}</td></tr>`;
    }).join("")}</tbody>`;
    const since = user.createdAt ? new Date(user.createdAt).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }) : "–";
    const rows = [...(user.guest ? [] : [["Nombre", user.name || "–"], ["Correo", user.email]]), ...(user.guest ? [] : [["Cuenta creada", since]]), ["Hábitos activos", active().length], ["Marcas totales", Core.totals(state).checks], ["Días con ánimo", Object.keys(state.moods).length], ["Notas", Object.keys(state.notes).length]];
    $("accountSummary").innerHTML = rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("");
  }

  function renderExtras() {
    const archived = state.habits.filter(h => Core.isArchived(h, now));
    $("archivedCard").hidden = !archived.length;
    $("archivedList").innerHTML = archived.map(h => `<li><span>${escapeHtml(h.name)}</span><button type="button" class="btn-link" data-restore="${h.id}">Recuperar</button></li>`).join("");
    renderDiary();
    const timed = active().filter(h => h.time).length;
    $("remindersBtn").disabled = !timed;
    $("remindersText").textContent = timed ? `${Core.plural(timed, "hábito tiene", "hábitos tienen")} hora. Descarga el archivo y ábrelo con tu calendario: te avisará aunque HabitFlow esté cerrado. Si cambias una hora, vuelve a descargarlo.` : "Pon una hora a un hábito, en «Más opciones», y podrás llevarlo a tu calendario para que te avise.";
  }
  function renderDiary() {
    const query = $("diarySearch").value.trim().toLowerCase();
    const notes = Object.entries(state.notes).map(([key, text]) => ({ ...Core.parseDayKey(key), text })).filter(n => n.text.toLowerCase().includes(query)).sort((a, b) => Core.ordinal(b) - Core.ordinal(a));
    $("diaryList").innerHTML = notes.slice(0, 50).map(n => `<li><button type="button" data-date="${Core.toISO(n)}"><b>${longDate(n)}</b>${escapeHtml(n.text)}</button></li>`).join("")
      || `<li class="card-sub">${query ? "Ninguna nota contiene eso." : "Las notas que escribas en «Hoy» aparecerán aquí."}</li>`;
  }
  $("diarySearch").addEventListener("input", renderDiary);
  $("diaryList").addEventListener("click", event => {
    const button = event.target.closest("[data-date]");
    if (button) { day = Core.fromISO(button.dataset.date); showView("today"); }
  });
  $("archivedList").addEventListener("click", event => {
    const button = event.target.closest("[data-restore]");
    if (button) { changeHabit(Number(button.dataset.restore), { archived: "" }); toast("Hábito recuperado"); }
  });
  $("remindersBtn").addEventListener("click", () => download("HabitFlow_recordatorios.ics", Core.reminders(state, now), "text/calendar;charset=utf-8"));

  // Imagen del mes para compartir, con los colores del estilo
  async function shareMonth() {
    const stats = Core.monthStats(state, month.y, month.m, now);
    const css = getComputedStyle(document.documentElement), color = name => css.getPropertyValue(name).trim();
    const canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.width = 1080; canvas.height = 1350;
    const font = (size, weight, family = "--font-sans") => { g.font = `${weight} ${size}px ${color(family)}`; };
    const fit = (text, width) => { let t = text; while (g.measureText(t).width > width && t.length > 1) t = `${t.slice(0, -2)}…`; return t; };
    await document.fonts.ready;
    g.fillStyle = color("--accent"); g.fillRect(0, 0, 1080, 1350);
    g.fillStyle = color("--on-accent");
    font(54, 700, "--font-serif"); g.fillText("HabitFlow", 80, 130);
    font(40, 500); g.fillText(`${Core.MONTHS[month.m]} de ${month.y}`, 80, 192);
    font(300, 700, "--font-serif"); g.fillText(`${stats.pct}%`, 66, 510);
    font(40, 500); g.fillText(`${Core.plural(stats.checks, "marca", "marcas")} · mejor racha: ${days(Core.streaks(state, now).best)}`, 80, 590);
    [...stats.habits].sort((a, b) => b.pct - a.pct).slice(0, 5).forEach((h, i) => {
      const y = 720 + i * 116;
      font(38, 600); g.fillText(fit(h.name, 740), 80, y); g.textAlign = "right"; g.fillText(`${h.pct}%`, 1000, y); g.textAlign = "left";
      g.globalAlpha = 0.25; g.fillRect(80, y + 22, 920, 18); g.globalAlpha = 1; g.fillRect(80, y + 22, 9.2 * h.pct, 18);
    });
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    const name = `HabitFlow_${monthName()}.png`, file = new File([blob], name, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ files: [file] }); return; } catch (error) { if (error.name === "AbortError") return; }
    }
    download(name, blob, "image/png");
  }
  $("shareBtn").addEventListener("click", shareMonth);

  function render() {
    if (!user) return;
    const total = Core.totals(state);
    $("sidebarLevel").textContent = `Nivel ${total.level}`;
    $("sidebarXP").textContent = `${total.xp} XP`;
    $("sidebarXPFill").style.width = `${total.levelPct}%`;
    renderMonthNav();
    if (view === "annual") renderExtras();
    ({ today: renderToday, monthly: renderMonthly, dashboard: renderInsights, annual: renderData }[view] || (() => {}))();
    // Aviso para añadidos visuales que quieran dibujar algo más con los mismos datos.
    document.dispatchEvent(new CustomEvent("habitflow:render", { detail: { state, day, now, month, view } }));
  }
  window.HabitFlowApp = {
    toggle: toggleCheck, showDay: setDay, go: showView, newHabit: () => openHabit(), detail: openDetail,
    replace: next => replaceState(Core.normalizeState(next)),
    complete(id, date) { if (!state.checks[Core.checkKey(date, id)]) toggleCheck(id, date); },
    // Guarda un reto o una rutina. Sin «plan», lo borra y deja deshacer.
    savePlan(id, plan, message) {
      const before = snapshotState();
      if (plan) state.plans[id] = JSON.stringify(Core.normalizePlan({ ...plan, id })); else delete state.plans[id];
      commit();
      render();
      if (!plan) undoable(message, before); else if (message) toast(message);
    },
    user: () => user && { uid: user.uid, name: user.name || (user.email || "").split("@")[0], guest: Boolean(user.guest) },
    toast
  };

  // ---------- Coach ----------
  const GEMINI_MODEL = "gemini-3.6-flash"; // modelos vigentes: https://ai.google.dev/gemini-api/docs/models
  function addMessage(text, who) {
    const div = document.createElement("div");
    div.className = `msg ${who}`;
    div.textContent = text;
    $("chatMessages").appendChild(div);
    $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
    return div;
  }
  function coachContext() {
    const stats = Core.monthStats(state, now.y, now.m, now);
    return [`Fecha: ${longDate(now)}.`, ...Core.insights(state, now.y, now.m, now),
      ...stats.habits.map(h => `Hábito «${h.name}» (${h.cat}, ${Core.frequencyLabel(h)}): ${h.count} de ${h.goal} días.`)].join("\n");
  }
  async function askGemini(key, question) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: "Eres un coach de hábitos. Responde en español, claro y breve, en texto sin formato y solo con los datos que te doy." }] },
        contents: [{ role: "user", parts: [{ text: `Mis datos:\n${coachContext()}\n\nMi pregunta: ${question}` }] }]
      })
    });
    if (!res.ok) throw new Error({ 400: "Google ha rechazado la petición. Revisa la clave.", 401: "La clave no es válida.", 403: "La clave no tiene permiso para usar Gemini.", 404: `El modelo ${GEMINI_MODEL} ya no está disponible.`, 429: "Has llegado al límite de uso de tu clave." }[res.status] || `Gemini ha fallado (error ${res.status}).`);
    const parts = (await res.json())?.candidates?.[0]?.content?.parts || [];
    const text = parts.map(p => p.text || "").join("").trim();
    if (!text) throw new Error("Gemini no ha devuelto respuesta.");
    return text;
  }
  async function sendChat(text) {
    const question = text.trim();
    if (!question || $("sendChatBtn").disabled) return;
    $("chatInput").value = "";
    addMessage(question, "user");
    const key = $("apiKeyInput").value.trim();
    if (!key) { addMessage(Core.coachReply(state, question, now), "ai"); return; }
    $("sendChatBtn").disabled = true;
    const bubble = addMessage("Pensando…", "ai");
    try { bubble.textContent = await askGemini(key, question); }
    catch (error) {
      const reason = error instanceof TypeError ? "No hay conexión con Gemini." : error.message;
      bubble.textContent = `${reason} Te respondo sin conexión:\n\n${Core.coachReply(state, question, now)}`;
    } finally { $("sendChatBtn").disabled = false; }
  }
  $("chatForm").addEventListener("submit", event => { event.preventDefault(); sendChat($("chatInput").value); });
  document.querySelectorAll("[data-prompt]").forEach(btn => btn.addEventListener("click", () => sendChat(btn.dataset.prompt)));

  // ---------- Exportar, importar y empezar de cero ----------
  function download(filename, content, type) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([content], { type }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const monthName = () => `${month.y}-${String(month.m + 1).padStart(2, "0")}`;
  $("exportDailyBtn").addEventListener("click", () => download(`HabitFlow_${monthName()}_diario.csv`, Core.dailyCsv(state, month.y, month.m), "text/csv;charset=utf-8"));
  $("exportSummaryBtn").addEventListener("click", () => download(`HabitFlow_${monthName()}_resumen.csv`, Core.summaryCsv(state, month.y, month.m), "text/csv;charset=utf-8"));
  $("exportJsonBtn").addEventListener("click", () => {
    download(`HabitFlow_copia_${Core.toISO(now)}.json`, JSON.stringify({ app: "Atelier HabitFlow", exportedAt: new Date().toISOString(), state }, null, 2), "application/json");
  });

  const everywhere = cloudOn ? "en este dispositivo, en la nube y en tus otros dispositivos" : "en este dispositivo";
  $("importJsonBtn").addEventListener("click", () => $("importJsonInput").click());
  $("importJsonInput").addEventListener("change", async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    let next = null;
    try {
      const parsed = JSON.parse(await file.text());
      const raw = parsed && parsed.state ? parsed.state : parsed;
      if (raw && Array.isArray(raw.habits)) next = Core.normalizeState(raw);
    } catch {}
    if (!next) { toast("Ese archivo no es una copia válida de HabitFlow"); return; }
    if (!(await ask({
      title: "Importar copia", action: "Importar",
      text: `La copia tiene ${Core.plural(next.habits.length, "hábito", "hábitos")} y ${Core.plural(Object.keys(next.checks).length, "marca", "marcas")}. Sustituirá tus datos actuales ${everywhere}.`
    }))) return;
    const before = snapshotState();
    replaceState(next);
    undoable("Copia importada", before);
  });
  $("resetBtn").addEventListener("click", async () => {
    if (!(await ask({ title: "Empezar de cero", action: "Borrar mis datos", danger: true, text: `Se borrarán todos tus hábitos, marcas, notas y ánimo${Object.keys(state.plans).length ? ", y tus retos y rutinas," : ""} ${everywhere}. Tu cuenta se mantiene.` }))) return;
    const before = snapshotState();
    replaceState(Core.emptyState());
    undoable("Datos borrados", before);
  });

  // ---------- Arranque ----------
  $("gateHint").textContent = cloudOn
    ? "Tus hábitos, notas y ánimo se guardan en la nube (Firebase, de Google) para verlos en todos tus dispositivos. También puedes apuntar sin conexión."
    : "Tus datos se quedan en este navegador. No hay copia en la nube.";
  // Prueba de la presentación: tres ejemplos que se pueden marcar. No se guardan en ningún sitio.
  const tryout = [["Leer 20 minutos", "Aprendizaje", 11], ["Salir a caminar", "Fitness", 8], ["Dormir 8 horas", "Descanso", 15]].map(([name, cat, count]) => ({ name, cat, count, done: false }));
  function renderTryout() {
    $("tryList").innerHTML = tryout.map((h, i) => `<button type="button" class="habit-card${h.done ? " done" : ""}" data-try="${i}" data-cat="${h.cat}" aria-pressed="${h.done}"><span class="habit-main"><span class="habit-check" aria-hidden="true">${h.done ? "✓" : ""}</span><span class="habit-text"><span class="habit-name">${h.name}</span><span class="habit-meta"><span class="cat-tag">${h.cat}</span><span class="habit-progress">${h.count + h.done} días este mes</span></span></span></span></button>`).join("");
    const done = tryout.filter(h => h.done).length;
    $("tryText").textContent = done === 3 ? "Día completo. Así de rápido es." : done ? `${done} de 3. Sigue.` : "Pruébalo: toca un hábito.";
  }
  $("tryList").addEventListener("click", event => {
    const button = event.target.closest("[data-try]");
    if (!button) return;
    const index = Number(button.dataset.try);
    tryout[index].done = !tryout[index].done;
    renderTryout();
    $("tryList").children[index].focus({ preventScroll: true });
  });

  // Atajos de teclado
  document.addEventListener("keydown", event => {
    if (!user || $("appShell").hidden || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest("input, textarea, select") || document.querySelector("dialog[open]")) return;
    const views = ["today", "monthly", "dashboard", "coach", "annual"];
    if (views[Number(event.key) - 1]) showView(views[Number(event.key) - 1]);
    else if (event.key.toLowerCase() === "n") { event.preventDefault(); openHabit(); }
    else if (event.key.toLowerCase() === "h") { refreshToday(); day = now; showView("today"); }
    else if (view === "today" && event.key === "ArrowLeft") setDay(Core.addDays(day, -1));
    else if (view === "today" && event.key === "ArrowRight") setDay(Core.addDays(day, 1));
    else if (event.key === "?") $("shortcutsDialog").showModal();
  });
  $("shortcutsBtn").addEventListener("click", () => { toggleMenu(false); $("shortcutsDialog").showModal(); });

  // Instalar como aplicación, donde el navegador lo permite
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); installPrompt = event; $("installBtn").hidden = false; });
  $("installBtn").addEventListener("click", async () => { toggleMenu(false); $("installBtn").hidden = true; await installPrompt.prompt(); });

  if (cloudOn) {
    Sync.onStatus = (text, status) => {
      $("syncBadge").dataset.state = status;
      $("syncBadge").title = text;
      $("syncText").textContent = text;
    };
    Sync.onData = next => { state = next; persist(); render(); };
    Sync.onProfile = name => { if (user && name !== user.name) { user.name = name; renderAccount(); } };
    Sync.start({
      onEnter: enterApp,
      onGate: () => {
        // La sesión se ha cerrado desde otra pestaña o dispositivo: no se deja nada a la vista.
        if (user && !user.guest) { wipeLocal(user.uid); restart("Tu sesión se ha cerrado. Vuelve a entrar."); return; }
        if (!user && gate.hidden) openStart();
      }
    });
  } else {
    const enterLocal = local => { if (local) enterApp({ uid: Auth.normalizeEmail(local.email), email: local.email, name: local.name, createdAt: local.createdAt }); };
    Auth.onAuthChange(enterLocal);
    if (Auth.getUser()) enterLocal(Auth.getUser()); else openStart();
  }

  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
  }
})();
