/* Página del creador: solo consulta. Lo que protege los datos son las reglas de Firestore, no esta página. */
(function () {
  "use strict";
  const C = window.HabitFlowCore, FB = window.firebase, $ = id => document.getElementById(id);
  const LIMIT = 500, DAY = 86400000, METALS = ["bronze", "silver", "gold", "platinum", "diamond"];
  const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const plain = t => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const short = iso => { const d = C.fromISO(iso); return `${d.d} ${C.MONTHS[d.m].slice(0, 3).toLowerCase()}`; };
  const date = ms => (ms ? new Date(ms).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) : "Sin dato");
  let auth, db, people = [], duels = [], filter = "live";

  function ago(ms) {
    const minutes = Math.floor((Date.now() - ms) / 60000);
    if (minutes < 1) return "Ahora mismo";
    if (minutes < 60) return `Hace ${minutes} min`;
    if (minutes < 1440) return `Hace ${C.plural(Math.floor(minutes / 60), "hora", "horas")}`;
    if (minutes < 43200) return `Hace ${C.plural(Math.floor(minutes / 1440), "día", "días")}`;
    return date(ms);
  }
  const show = id => ["adminLoading", "adminLogin", "adminDenied", "adminPanel"].forEach(x => { $(x).hidden = x !== id; });
  const phase = view => ({ waiting: "soon", soon: "soon", live: "live", closing: "live" })[view.status] || "over";

  // ---------- Datos ----------
  async function load() {
    $("adminError").textContent = "";
    $("adminRefresh").disabled = true;
    try {
      const [cards, games] = await Promise.all([
        db.collection("directory").orderBy("seenAt", "desc").limit(LIMIT).get({ source: "server" }),
        db.collection("duels").orderBy("closeAt", "desc").limit(LIMIT).get({ source: "server" })
      ]);
      const now = C.today();
      people = cards.docs.map(doc => { const d = doc.data(); return { id: doc.id, name: String(d.name || "Sin nombre"), level: Math.max(1, Number(d.level) || 1), habits: Number(d.habits) || 0, createdAt: Number(d.createdAt) || 0, seenAt: d.seenAt.toMillis() }; });
      duels = games.docs.map(doc => ({ ...doc.data(), code: doc.id })).filter(C.validDuel).map(d => C.duelView(d, "", now));
      $("adminNote").textContent = [cards, games].some(x => x.size === LIMIT) ? `Se muestran las ${LIMIT} entradas más recientes.` : "";
      $("adminTime").textContent = `Actualizado a las ${new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}.`;
      show("adminPanel");
      draw();
    } catch (error) {
      if (error.code === "permission-denied") show("adminDenied");
      else { show("adminPanel"); $("adminError").textContent = "No se han podido leer los datos. Comprueba la conexión y pulsa «Actualizar»."; }
    }
    $("adminRefresh").disabled = false;
  }

  // ---------- Pantalla ----------
  function draw() {
    const since = days => people.filter(p => Date.now() - p.seenAt < days * DAY).length;
    const facts = [["Personas", people.length], ["Activas en 24 horas", since(1)], ["Activas en 7 días", since(7)], ["Altas en 30 días", people.filter(p => Date.now() - p.createdAt < 30 * DAY).length], ["Competiciones en curso", duels.filter(v => phase(v) === "live").length]];
    $("adminFacts").innerHTML = facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join("");
    drawDuels();
    drawPeople();
  }
  const STATUS = {
    waiting: () => "Esperando a que entre alguien", expired: () => "No entró nadie", final: () => "Terminada", closing: () => "Resultado provisional",
    soon: v => (v.toStart === 1 ? "Empieza mañana" : `Empieza en ${C.plural(v.toStart, "día", "días")}`),
    live: v => (v.toEnd === 0 ? "Termina hoy" : v.toEnd === 1 ? "Termina mañana" : `Quedan ${C.plural(v.toEnd, "día", "días")}`)
  };
  function drawDuels() {
    document.querySelectorAll("[data-phase]").forEach(b => {
      b.setAttribute("aria-pressed", String(b.dataset.phase === filter));
      b.querySelector("span").textContent = duels.filter(v => phase(v) === b.dataset.phase).length;
    });
    const list = duels.filter(v => phase(v) === filter);
    if (filter !== "over") list.sort((a, b) => a.duel.closeAt - b.duel.closeAt);
    $("adminDuels").innerHTML = list.map(v => `<details class="admin-duel"><summary><strong>${C.DUEL.kinds[v.duel.kind].label}, ${short(v.duel.start)} al ${short(v.duel.end)}</strong><span>${C.plural(v.players.length, "persona", "personas")}</span><span>${STATUS[v.status](v)}</span></summary>
      <table class="rank"><thead><tr><th scope="col">Puesto</th><th scope="col">Nombre</th><th scope="col" class="num">Cumplido</th><th scope="col" class="num">Puntos</th></tr></thead><tbody>${v.players.map(p => `<tr><td class="place">${p.place}</td><th scope="row">${esc(p.name)}</th><td class="num">${p.score.pct} %</td><td class="num">${p.score.points}</td></tr>`).join("")}</tbody></table></details>`).join("")
      || `<p class="admin-empty">${{ live: "No hay ninguna competición en curso.", soon: "No hay ninguna por empezar.", over: "Todavía no ha terminado ninguna." }[filter]}</p>`;
  }
  function drawPeople() {
    const q = plain($("adminSearch").value.trim()), order = $("adminOrder").value;
    const list = people.filter(p => plain(p.name).includes(q)).sort((a, b) => (order === "name" ? a.name.localeCompare(b.name, "es") : b[order] - a[order]));
    const playing = new Map();
    duels.filter(v => phase(v) === "live").forEach(v => v.duel.members.forEach(id => playing.set(id, (playing.get(id) || 0) + 1)));
    $("adminPeople").innerHTML = list.length ? `<table class="rank people"><thead><tr><th scope="col">Nombre</th><th scope="col">Última visita</th><th scope="col">Alta</th><th scope="col">Nivel</th><th scope="col" class="num">Hábitos</th><th scope="col" class="num">Compitiendo en</th></tr></thead><tbody>${list.map(p => {
      const tier = C.tierOf(p.level);
      return `<tr><th scope="row">${esc(p.name)}</th><td data-label="Última visita">${ago(p.seenAt)}</td><td data-label="Alta">${date(p.createdAt)}</td><td data-label="Nivel"><i class="dot ${METALS[tier.tier]}"></i>${tier.title}, ${p.level}</td><td class="num" data-label="Hábitos">${p.habits}</td><td class="num" data-label="Compitiendo en">${playing.get(p.id) || 0}</td></tr>`;
    }).join("")}</tbody></table>` : `<p class="admin-empty">${people.length ? "Nadie con ese nombre." : "Todavía no hay nadie. Cada persona aparece aquí la próxima vez que abra HabitFlow con su cuenta."}</p>`;
  }

  // ---------- Entrada ----------
  const MESSAGES = { "auth/network-request-failed": "Sin conexión.", "auth/too-many-requests": "Demasiados intentos. Espera unos minutos." };
  $("adminLogin").addEventListener("submit", async e => {
    e.preventDefault();
    const button = e.target.querySelector("button");
    button.disabled = true; $("adminLoginMessage").textContent = "";
    try { await auth.signInWithEmailAndPassword($("adminEmail").value.trim(), $("adminPassword").value); $("adminPassword").value = ""; }
    catch (error) { $("adminLoginMessage").textContent = MESSAGES[error.code] || "Correo o contraseña incorrectos."; }
    button.disabled = false;
  });
  const leave = () => auth.signOut();
  document.querySelectorAll("[data-leave]").forEach(b => b.addEventListener("click", leave));
  $("adminRefresh").addEventListener("click", load);
  $("adminSearch").addEventListener("input", drawPeople);
  $("adminOrder").addEventListener("change", drawPeople);
  document.querySelectorAll("[data-phase]").forEach(b => b.addEventListener("click", () => { filter = b.dataset.phase; drawDuels(); }));

  const config = window.HabitFlowFirebaseConfig || {};
  if (!config.apiKey || !FB) { $("adminLoading").textContent = "Falta configurar Firebase."; return; }
  FB.initializeApp(config);
  auth = FB.auth(); db = FB.firestore();
  auth.onAuthStateChanged(user => {
    people = []; duels = [];
    if (!user) { $("adminPeople").textContent = $("adminDuels").textContent = ""; show("adminLogin"); return; }
    $("adminWho").textContent = user.email;
    show("adminLoading"); load();
  });
})();
