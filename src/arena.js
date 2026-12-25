/* Competiciones por código, perfil con niveles y trofeos. Las cuentas están en core.js y la nube en duels.js. */
(function () {
  "use strict";
  const C = window.HabitFlowCore, UI = window.HabitFlowUI, $ = id => document.getElementById(id);
  const { esc, short, daysText, fail } = UI;
  const people = n => C.plural(n, "persona", "personas"), points = n => C.plural(n, "punto", "puntos");
  const pretty = code => `${code.slice(0, 3)} ${code.slice(3)}`;
  const planId = code => `d${code}`;
  const service = () => window.HabitFlowDuels, Race = window.HabitFlowRace;
  let latest = null, owner = null, stop = null, duels = [], fresh = false, problem = "", openCode = "", pushTimer = 0, earned = null, sent = {}, passing = {}, cheered = {}, lookAllowed = true, sending = {}, passTimer = 0, settled = true;

  // ---------- Medallas ----------
  const METALS = ["bronze", "silver", "gold", "platinum", "diamond"];
  const around = (n, draw) => Array.from({ length: n }, (_, i) => draw((i * 360) / n)).join("");
  const RIMS = {
    marks: () => around(60, a => `<path d="M50 5v3.5" transform="rotate(${a} 50 50)"/>`),
    streak: () => around(12, a => `<path d="M50 3.5q6 4.5 0 9q-6-4.5 0-9z" transform="rotate(${a} 50 50)"/>`),
    day: () => around(24, a => `<path d="M50 ${a % 30 ? 6 : 2}V11" transform="rotate(${a} 50 50)"/>`),
    duel: () => [1, -1].map(side => Array.from({ length: 9 }, (_, i) => `<path d="M50 92q-5-4.5 0-10q5 5.5 0 10z" transform="rotate(${side * (14 + i * 16)} 50 50) rotate(${side * -38} 50 87)"/>`).join("")).join("")
  };
  function medal(metal, text, rim, className = "") {
    const size = String(text).length > 3 ? 21 : String(text).length > 2 ? 26 : 36;
    return `<svg class="medal ${METALS[metal]} ${className}" viewBox="0 0 100 100" aria-hidden="true"><circle class="coin" cx="50" cy="50" r="35"/><circle cx="50" cy="50" r="31"/><g>${RIMS[rim]()}</g><text x="50" y="${50 + size * 0.34}" font-size="${size}">${text}</text></svg>`;
  }
  const FAMILY = { paso: "marks", cien: "marks", mil: "marks", racha7: "streak", racha30: "streak", racha100: "streak", dia: "day", semana: "day", dia50: "day", reto: "day" };
  const trophyMedal = t => medal(t.metal, t.goal, FAMILY[t.id] || "duel", t.earned ? "" : "locked");

  // ---------- Pantallas ----------
  UI.addView("arena", "Competir", "plan", `
    <div class="arena-status" id="arenaStatus" role="status"></div>
    <div class="page-header"><div><h1 class="page-title">Competir</h1><p class="page-desc">Gana quien cumple mejor sus propios hábitos. Los demás ven tu puntuación, nunca qué hábitos tienes.</p></div>
      <div class="controls"><button class="btn-secondary" type="button" data-duel="join">Entrar con un código</button><button class="btn-primary" type="button" data-duel="create">Crear competición</button></div></div>
    <div id="arenaBody"></div>`);
  UI.addView("profile", "Perfil", "arena", `<div id="profileBody"></div>`);

  const kindName = kind => C.DUEL.kinds[kind].label;
  const range = d => `${short(C.fromISO(d.start))} al ${short(C.fromISO(d.end))}`;
  const bars = days => `<span class="day-bars" aria-hidden="true">${days.map(p => `<i class="${p === 100 ? "full" : ""}" style="--h:${p === null ? 0 : Math.max(p, 6)}%"></i>`).join("")}</span>`;
  const nameOf = p => `${esc(p.name)}${p.me ? " <em>tú</em>" : ""}`;

  function table(view) {
    return `<div class="rank-wrap"><table class="rank"><thead><tr><th scope="col">Puesto</th><th scope="col">Nombre</th><th scope="col" class="num">Cumplido</th><th scope="col" class="num">Días perfectos seguidos</th><th scope="col" class="num">Total</th></tr></thead><tbody>${view.players.map(p => {
      const tier = C.tierOf(p.level), s = p.score;
      return `<tr class="${p.me ? "me" : ""}"><td class="place">${p.place}</td><th scope="row">${nameOf(p)}<small><i class="dot ${METALS[tier.tier]}"></i>${tier.title}, nivel ${p.level}</small>${bars(s.days)}</th><td class="num">${s.pct} %<small>${s.done} de ${s.due}</small></td><td class="num">+${s.bonus}<small>${daysText(s.full)} ${s.full === 1 ? "perfecto" : "perfectos"}</small></td><td class="num total">${s.points}</td></tr>`;
    }).join("")}</tbody></table></div>`;
  }
  const invite = d => `<div class="invite"><p>Código para entrar</p><b class="code" aria-label="${d.code.split("").join(" ")}">${pretty(d.code)}</b><button class="btn-secondary" type="button" data-duel="share" data-code="${d.code}">Compartir</button></div>`;

  function when(view) {
    if (view.status === "soon" || (view.status === "waiting" && view.toStart > 0)) return view.toStart === 1 ? "Empieza mañana" : `Empieza en ${daysText(view.toStart)}`;
    if (view.status === "live" || view.status === "waiting") return view.toEnd === 0 ? "Termina hoy" : view.toEnd === 1 ? "Termina mañana" : `Quedan ${daysText(view.toEnd)}`;
    if (view.status === "closing") return "Resultado provisional: hoy aún se pueden apuntar marcas";
    return "Terminada";
  }
  // Qué hace falta hoy para subir un puesto.
  function need(view) {
    if (view.status !== "live") return "";
    const { left, ahead, k, points: best } = C.duelNeed(view), habits = n => C.plural(n, "hábito", "hábitos");
    if (!left) return "Hoy ya has cumplido con todo. Ahora les toca a los demás.";
    if (!ahead) return `Vas en cabeza. Haz ${left === 1 ? "el hábito que te queda" : `los ${left} hábitos que te quedan`} hoy para no perder terreno.`;
    if (k) return `Con ${habits(k)} más hoy adelantas a ${esc(ahead.name)}.`;
    return `Hoy no alcanzas a ${esc(ahead.name)}, pero si completas el día te pones con ${points(best)} y le recortas.`.replace(" y le recortas", best > view.me.score.points ? " y le recortas distancia" : "");
  }
  function live(view) {
    const d = view.duel, bonus = C.DUEL.kinds[d.kind].bonus, ended = view.status !== "live";
    return `<section class="duel" data-code="${d.code}"><div class="duel-head"><div><h2>${kindName(d.kind)}</h2><p>${range(d)}. ${when(view)}.</p></div>${view.canJoin ? invite(d) : ""}</div>
      ${ended ? Race.podium(view) : ""}${passing.code === d.code && passing.text ? `<p class="passing" role="status">${passing.text}</p>` : ""}${Race.html(view, passing.code === d.code ? passing.ids : [])}
      ${ended ? "" : `<p class="need">${need(view)}</p>`}
      <div class="race-actions"><button class="btn-secondary" type="button" data-duel="replay" data-code="${d.code}">Repetir desde la salida</button><button class="btn-secondary" type="button" data-duel="look">Cambiar mi personaje</button></div>
      <p class="rule">Cada barra es lo que esa persona lleva hecho del total${ended ? "." : ", y la línea fina, por dónde iría sin haber fallado nada."} El puesto lo deciden los puntos.</p>
      <h3>De dónde salen los puntos</h3>${table(view)}
      <p class="rule">Total = porcentaje cumplido + ${points(bonus)} por cada día perfecto que encadenas al anterior.${ended ? "" : " Hoy solo cuenta lo que ya has marcado."}</p></section>`;
  }
  function pending(view) {
    const d = view.duel, alone = view.players.length < C.DUEL.minPlayers;
    return `<section class="duel"><div class="duel-head"><div><h2>${kindName(d.kind)}</h2><p>${range(d)}. ${when(view)}.</p></div>${view.canJoin ? invite(d) : ""}</div>
      <p class="chase">${alone ? "Todavía no ha entrado nadie. Comparte el código con quien quieras: podéis ser hasta 10." : `Ya sois ${view.players.length}: ${view.players.map(p => (p.me ? "tú" : esc(p.name))).join(", ")}.`}</p>
      ${alone && d.owner === owner ? `<button class="btn-link" type="button" data-duel="remove" data-code="${d.code}">Cancelar esta competición</button>` : ""}</section>`;
  }
  const OUTCOME = { win: "Victoria", draw: "Empate en cabeza", second: "Segundo puesto", third: "Tercer puesto" };
  function past(plan) {
    const r = plan.result, code = plan.id.slice(1), duel = duels.find(d => d.code === code), xp = C.duelXp(plan);
    const next = duel && duel.rematch, joined = next && duels.some(d => d.code === next);
    const again = !duel || joined ? "" : next ? `<button class="btn-primary" type="button" data-duel="join" data-code="${next}">Aceptar revancha</button>` : `<button class="btn-secondary" type="button" data-duel="rematch" data-code="${code}">Pedir revancha</button>`;
    return `<li>${medal(r.place <= 3 ? 3 - r.place : 0, r.place, "duel", r.place > 3 ? "locked" : "")}<div><strong>${OUTCOME[r.outcome] || `Puesto ${r.place}`}</strong><p>${kindName(plan.kind)} desde el ${short(C.fromISO(plan.start))}, con ${r.table.filter(p => p.id !== owner).map(p => esc(p.name)).join(", ")}</p></div><span class="gain">${points(r.points)}<small>${xp ? `+${xp} XP` : "Sin XP"}</small></span>${again}</li>`;
  }

  // Lo primero que se ve: si estás compitiendo y cómo vas.
  function drawStatus(running, waiting) {
    const v = running.find(x => x.duel.code === openCode), more = running.filter(x => x !== v && x.status === "live").length, next = waiting[0];
    const left = v && (v.status === "final" ? "La carrera ha terminado" : v.status === "closing" ? "Falta el resultado definitivo" : v.toEnd ? `${v.toEnd === 1 ? "Queda" : "Quedan"} ${daysText(v.toEnd)}` : "Termina hoy");
    const text = v ? `<strong>${v.status === "live" ? "Estás compitiendo." : "Has llegado a la meta."}</strong> ${v.status === "live" ? "Vas" : "Has quedado"} ${v.me.place}.º de ${v.players.length}. ${left}.${more ? ` Tienes ${more} ${more === 1 ? "carrera" : "carreras"} más en marcha.` : ""}`
      : next ? `<strong>Todavía no estás compitiendo.</strong> ${next.players.length < C.DUEL.minPlayers ? "Falta que alguien entre con tu código." : `Tu próxima carrera ${next.toStart === 1 ? "empieza mañana" : `empieza en ${daysText(next.toStart)}`}.`}`
      : "<strong>Ahora no estás compitiendo.</strong> Crea una carrera o entra con un código.";
    $("arenaStatus").className = `arena-status${v ? " on" : next ? " soon" : ""}`;
    if ($("arenaStatus").innerHTML !== `<i></i><p>${text}</p>`) $("arenaStatus").innerHTML = `<i></i><p>${text}</p>`;
  }
  // Compara el orden con el de la última visita para contar los adelantamientos.
  function overtakes(view) {
    const { code } = view.duel, key = `habitflow_order_v1:${owner}`;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
    const before = saved[code], order = Object.fromEntries(view.players.map(p => [p.id, p.place])), mine = order[owner];
    if (before && before[owner]) {
      const names = test => view.players.filter(p => !p.me && before[p.id] && test(before[p.id], order[p.id])).map(p => p);
      const up = names((was, is) => was < before[owner] && is > mine), down = names((was, is) => was > before[owner] && is < mine);
      const list = people => people.map(p => esc(p.name)).join(" y ");
      if (up.length || down.length) {
        const text = up.length ? `¡Has adelantado a ${list(up)}!` : `${list(down)} ${down.length === 1 ? "te ha adelantado" : "te han adelantado"}.`;
        passing = { code, text, ids: up.length ? [owner] : down.map(p => p.id) };
        clearTimeout(passTimer); passTimer = setTimeout(() => { passing = {}; const box = document.querySelector(".passing"); if (box) box.remove(); if (latest.view === "today") drawStrip(); }, 6000);
      }
    }
    saved[code] = order;
    // Solo se guarda lo de las carreras que siguen a la vista.
    try { localStorage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(saved).filter(([c]) => duels.some(d => d.code === c))))); } catch {}
  }
  function drawArena() {
    const { state, now } = latest, user = window.HabitFlowApp.user(), api = service(), body = $("arenaBody");
    const done = C.listPlans(state, "duel").filter(p => p.result).reverse();
    const history = done.length ? `<section class="duel"><h2>Anteriores</h2><ul class="past">${done.map(past).join("")}</ul></section>` : "";
    if (!api || (user.guest && !api.guests)) {
      drawStatus([], []);
      body.innerHTML = `${Race.idle(myself(), { name: "¿Quién corre contigo?" })}<div class="plan-empty"><p>Para competir necesitas una cuenta: así los demás pueden ver tu puntuación.</p>${api ? '<button class="btn-primary" type="button" data-go="signup">Crear cuenta</button>' : ""}</div>${history}`;
      return;
    }
    const all = views(), running = all.filter(v => v.status === "live" && v.players.length > 1 || v.status === "closing" || (v.status === "final" && v.toEnd >= -4)).sort((a, b) => (b.toEnd >= 0) - (a.toEnd >= 0) || a.toEnd - b.toEnd);
    const waiting = all.filter(v => v.status === "waiting" || v.status === "soon").sort((a, b) => a.toStart - b.toStart);
    if (!running.some(v => v.duel.code === openCode)) openCode = running.length ? running[0].duel.code : "";
    const tabs = running.length > 1 ? `<div class="switch duel-tabs" role="group" aria-label="Competiciones en marcha">${running.map(v => `<button type="button" data-duel="open" data-code="${v.duel.code}" aria-pressed="${v.duel.code === openCode}">${kindName(v.duel.kind)}, hasta el ${short(C.fromISO(v.duel.end))}</button>`).join("")}</div>` : "";
    const none = running.length ? "" : `${Race.idle(myself(), waiting.length && waiting[0].players.find(p => !p.me) || { name: "¿Quién corre contigo?" })}${waiting.length ? "" : `<ol class="how"><li><strong>Crea la carrera</strong><p>De una semana o de un mes. Necesitas al menos 3 hábitos.</p></li><li><strong>Comparte el código</strong><p>Podéis ser de 2 a 10 personas.</p></li><li><strong>Cumple y avanza</strong><p>Cada hábito que marcas lleva a tu personaje hacia la meta.</p></li></ol>`}<div class="race-actions"><button class="btn-secondary" type="button" data-duel="look">Cambiar mi personaje</button></div>`;
    drawStatus(running, waiting);
    const shown = running.find(v => v.duel.code === openCode);
    if (shown) overtakes(shown);
    body.innerHTML = (problem ? `<p class="account-message" data-error role="alert">${problem}</p>` : "") + none + tabs + running.filter(v => v.duel.code === openCode).map(live).join("") + waiting.map(pending).join("") + history;
    Race.start(body);
    if (shown && shown.status !== "live" && !cheered[openCode]) { cheered[openCode] = true; Race.confetti(body.querySelector(".podium")); }
  }

  // En «Hoy», tu carrera más cercana a la meta: así se ve el avance en el momento de marcar.
  const strip = document.createElement("section");
  strip.className = "today-race"; strip.hidden = true; strip.setAttribute("aria-label", "Tu carrera");
  document.querySelector(".today-layout").before(strip);
  function drawStrip() {
    const view = views().filter(v => v.status === "live" && v.players.length > 1).sort((a, b) => a.toEnd - b.toEnd)[0];
    strip.hidden = !view;
    if (!view) { strip.innerHTML = ""; return; }
    overtakes(view);
    const at = view.players.indexOf(view.me), rival = view.players[at ? at - 1 : 1], pass = passing.code === view.duel.code ? passing : {};
    strip.innerHTML = `<div class="today-race-head"><p role="status">${pass.text || need(view)}</p><button class="btn-link" type="button" data-duel="open" data-code="${view.duel.code}">Vas ${view.me.place}.º de ${view.players.length}. Ver la carrera</button></div>${Race.html(view, pass.ids || [], [view.me.id, rival.id])}`;
    Race.start(strip);
  }

  function drawProfile() {
    const { state, now } = latest, user = window.HabitFlowApp.user(), t = C.totals(state), record = C.duelRecord(state, owner), list = C.trophies(state, now);
    const got = list.filter(x => x.earned).length;
    const groups = [["Constancia", x => ["marks", "streak"].includes(FAMILY[x.id])], ["Días perfectos y retos", x => FAMILY[x.id] === "day"], ["Competiciones", x => !FAMILY[x.id]]];
    $("profileBody").innerHTML = `
      <div class="profile-top">${medal(t.tier, t.level, "duel", "crest")}<div><h1 class="page-title">${esc((!user.guest && user.name) || "Tu perfil")}</h1><p class="rank-name">${t.title}, nivel ${t.level}</p>
        <div class="xp-bar" role="progressbar" aria-label="Avance hasta el nivel ${t.level + 1}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${t.levelPct}"><div class="xp-fill" style="width:${t.levelPct}%"></div></div>
        <p class="page-desc">Te faltan ${t.toNext} XP para el nivel ${t.level + 1}. ${t.nextTier ? `${t.nextTier.title} empieza en el nivel ${t.nextTier.level}.` : "Has llegado al rango más alto."} Cada marca suma 25 XP.</p></div></div>
      <ol class="tiers">${C.TIERS.map(([from, name], i) => `<li class="${i === t.tier ? "now" : ""}">${medal(i, from, "marks", i > t.tier ? "locked" : "")}<strong>${name}</strong><span>${i === t.tier ? "Estás aquí" : `Desde el nivel ${from}`}</span></li>`).join("")}</ol>
      <dl class="record"><div><dt>Victorias</dt><dd>${record.wins}</dd></div><div><dt>Podios</dt><dd>${record.podiums}</dd></div><div><dt>Competiciones</dt><dd>${record.finished.length}</dd></div><div><dt>Mejor racha</dt><dd>${daysText(C.streaks(state, now).best)}</dd></div></dl>
      <section class="duel"><h2>Trofeos</h2><p class="page-desc">Tienes ${got} de ${list.length}.</p>${groups.map(([name, test]) => `<h3>${name}</h3><ul class="trophies">${list.filter(test).map(x => `<li class="${x.earned ? "" : "locked"}">${trophyMedal(x)}<strong>${x.name}</strong><p>${x.text}</p><span>${x.earned ? C.METAL_NAMES[x.metal] : `${x.value} de ${x.goal}`}</span></li>`).join("")}</ul>`).join("")}</section>
      ${record.rivals.length ? `<section class="duel"><h2>Cara a cara</h2><ul class="versus">${record.rivals.slice(0, 10).map(r => `<li><strong>${esc(r.name)}</strong><span>Por delante ${r.ahead === 1 ? "1 vez" : `${r.ahead} veces`}, por detrás ${r.behind}</span></li>`).join("")}</ul></section>` : ""}`;
  }

  // ---------- Personaje ----------
  const readLook = () => {
    try { const own = localStorage.getItem(`habitflow_look_v1:${owner}`); if (own) return own; } catch {}
    const played = duels.find(d => d.players[owner] && d.players[owner].look); // elegido en otro dispositivo
    return played ? played.players[owner].look : "";
  };
  const myself = () => ({ id: owner || "yo", me: true, look: readLook(), name: "Tú", level: C.totals(latest.state).level });
  const lookDialog = UI.dialog("lookDialog", "Tu personaje", `<div class="look-view" id="lookView"></div><div class="look-options" id="lookOptions"></div>`, "Guardar");
  $("lookDialogDelete").hidden = true;
  let draft = [];
  function drawLook() {
    const { level } = myself(), button = (part, i, name, inner, locked) => `<button type="button" data-part="${part}" data-value="${i}" aria-pressed="${draft[part] === i}" aria-label="${name}"${locked ? " disabled" : ""} class="${part === 1 ? `swatch kit-${i}` : "face-btn"}">${inner}</button>`;
    const with_ = (part, i) => Race.runner(draft.map((v, k) => (k === part ? i : v)), "stand");
    $("lookView").innerHTML = Race.runner(draft);
    $("lookOptions").innerHTML = `<fieldset><legend>Silueta</legend>${Array.from({ length: Race.STYLES }, (_, i) => button(0, i, `Silueta ${i + 1}`, with_(0, i))).join("")}</fieldset>
      <fieldset><legend>Color</legend>${Race.KITS.map((name, i) => button(1, i, name, "")).join("")}</fieldset>
      <fieldset class="extras"><legend>Accesorio</legend>${Race.EXTRAS.map(([name, from], i) => { const open = Race.unlocked(i, level); return `<div>${button(2, i, name, with_(2, i), !open)}<span>${open ? name : `${name}: ${C.tierOf(from).title}`}</span></div>`; }).join("")}</fieldset>`;
  }
  $("lookOptions").addEventListener("click", e => {
    const b = e.target.closest("[data-part]");
    if (!b) return;
    const { part, value } = b.dataset;
    draft[Number(part)] = Number(value); drawLook();
    $("lookOptions").querySelector(`[data-part="${part}"][data-value="${value}"]`).focus();
  });
  lookDialog.addEventListener("submit", e => {
    e.preventDefault();
    try { localStorage.setItem(`habitflow_look_v1:${owner}`, Race.encode(draft)); } catch {}
    lookDialog.close(); redraw(); sync();
  });

  // ---------- Crear y entrar ----------
  const nameField = id => `<label>Tu nombre en la clasificación<input type="text" id="${id}" maxlength="40" autocomplete="nickname" /></label><p class="field-hint" data-habits></p>`;
  const createDialog = UI.dialog("duelCreate", "Nueva competición", `
    <div class="switch" role="group" aria-label="Duración"><button type="button" data-kind="week">Una semana</button><button type="button" data-kind="month">Un mes</button></div>
    <label>Empieza<select id="duelStart"></select></label>${nameField("duelCreateName")}`, "Crear y obtener el código");
  const joinDialog = UI.dialog("duelJoin", "Entrar con un código", `
    <label>Código<input type="text" id="duelCode" class="code-input" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="7K2 MPX" /></label>${nameField("duelJoinName")}`, "Entrar");
  $("duelCreateDelete").hidden = $("duelJoinDelete").hidden = true;
  let kind = "week";
  const setKind = next => { kind = next; createDialog.querySelectorAll("[data-kind]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.kind === next))); };
  createDialog.addEventListener("click", e => { const b = e.target.closest("[data-kind]"); if (b) setKind(b.dataset.kind); });

  function prepare(el, nameId) {
    const n = C.duelHabits(latest.state, latest.now).length, user = window.HabitFlowApp.user();
    if (!$(nameId).value) $(nameId).value = user.guest ? "" : user.name;
    el.querySelector("[data-habits]").textContent = n < C.DUEL.minHabits ? `Para competir necesitas al menos ${C.DUEL.minHabits} hábitos activos y tienes ${n}.` : `Compites con tus ${n} hábitos de ahora. Aunque luego los cambies, la competición sigue contando estos.`;
    el.querySelector('[type="submit"]').disabled = n < C.DUEL.minHabits;
  }
  function openCreate() {
    const { now } = latest, monday = C.addDays(now, 7 - C.weekdayOf(now.y, now.m, now.d)), first = { ...C.addMonths(now.y, now.m, 1), d: 1 };
    const options = [["Mañana", C.addDays(now, 1)], ["Hoy", now], ["El lunes", monday], ["El día 1", first]];
    $("duelStart").innerHTML = options.map(([label, d]) => `<option value="${C.toISO(d)}">${label}, ${short(d)}</option>`).join("");
    setKind("week"); fail("duelCreate", ""); prepare(createDialog, "duelCreateName");
    createDialog.showModal();
  }
  function openJoin(code) {
    $("duelCode").value = code ? pretty(code) : ""; fail("duelJoin", ""); prepare(joinDialog, "duelJoinName");
    joinDialog.showModal();
  }
  const MESSAGES = {
    "duel/missing": "No hay ninguna competición con ese código. Revisa que esté bien escrito.", "duel/full": "Esa competición ya está completa.", "duel/already": "Ya estás en esa competición.",
    "duel/late": "Esa competición ya ha empezado y no admite a nadie más.", "permission-denied": "La nube no permite competir todavía: faltan las reglas nuevas de Firestore.", unavailable: "Sin conexión. Inténtalo cuando vuelvas a tener internet."
  };
  const explain = error => MESSAGES[error && error.code] || "No se ha podido completar. Inténtalo otra vez.";
  function entry(name, dates, code) {
    const habits = C.duelHabits(latest.state, latest.now), plan = { id: planId(code), type: "duel", kind: dates.kind, start: dates.start, habits };
    return { plan, player: { name, level: C.totals(latest.state).level, habits: habits.length, ...C.duelTally(latest.state, plan, latest.now) } };
  }
  async function submit(el, id, nameId, work) {
    const name = $(nameId).value.trim();
    if (!name) return fail(id, "Escribe el nombre que verán los demás.", $(nameId));
    const button = el.querySelector('[type="submit"]');
    button.disabled = true;
    try { await work(name); el.close(); window.HabitFlowApp.go("arena"); } catch (error) { fail(id, explain(error)); } finally { button.disabled = false; }
  }
  async function create(name, duelKind, start) {
    const code = C.newDuelCode(), dates = C.duelDates(duelKind, start), { plan, player } = entry(name, dates, code);
    await service().create(code, owner, dates, C.DUEL.maxPlayers, player);
    window.HabitFlowApp.savePlan(plan.id, plan, "Competición creada. Comparte el código.");
    return code;
  }
  createDialog.addEventListener("submit", e => { e.preventDefault(); submit(createDialog, "duelCreate", "duelCreateName", name => create(name, kind, C.fromISO($("duelStart").value))); });
  joinDialog.addEventListener("submit", e => {
    e.preventDefault();
    const code = C.cleanCode($("duelCode").value);
    if (code.length !== 6) { fail("duelJoin", "El código tiene 6 letras y números.", $("duelCode")); return; }
    submit(joinDialog, "duelJoin", "duelJoinName", async name => {
      const duel = await service().peek(code);
      if (!C.validDuel(duel)) throw { code: "duel/missing" };
      if (duel.members.includes(owner)) throw { code: "duel/already" };
      if (Date.now() >= duel.joinUntil) throw { code: "duel/late" };
      const { plan, player } = entry(name, duel, code);
      await service().join(code, owner, player);
      openCode = code;
      window.HabitFlowApp.savePlan(plan.id, plan, "Ya estás dentro.");
    });
  });
  async function share(code) {
    const url = `${location.origin}${location.pathname}?reto=${code}`, text = `Compite conmigo en HabitFlow. Código: ${pretty(code)}`;
    try {
      if (navigator.share && !service().guests) await navigator.share({ title: "HabitFlow", text, url });
      else { await navigator.clipboard.writeText(service().guests ? text : `${text}\n${url}`); window.HabitFlowApp.toast("Invitación copiada."); }
    } catch (error) { if (error.name !== "AbortError") window.HabitFlowApp.toast(`El código es ${pretty(code)}.`); }
  }
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-duel]");
    if (!b || !latest) return;
    const { duel: action, code } = b.dataset, api = service();
    if (action === "open") { openCode = code; if (latest.view === "arena") drawArena(); else window.HabitFlowApp.go("arena"); return; }
    if (action === "look") { draft = Race.look(myself()); drawLook(); lookDialog.showModal(); return; }
    if (action === "replay") {
      const view = views().find(v => v.duel.code === code), box = b.closest(".duel");
      b.disabled = true;
      await Race.replay(box.querySelector(".race"), view);
      b.disabled = false;
      if (view.status !== "live") Race.confetti(box.querySelector(".podium"));
      return;
    }
    if (!api || (window.HabitFlowApp.user().guest && !api.guests)) { window.HabitFlowApp.toast("Para competir necesitas una cuenta."); return; }
    if (action === "create") openCreate();
    else if (action === "join") openJoin(code);
    else if (action === "share") share(code);
    else {
      b.disabled = true;
      try {
        if (action === "remove") { await api.remove(code); window.HabitFlowApp.savePlan(planId(code), null, "Competición cancelada."); }
        else {
          const old = duels.find(d => d.code === code);
          if (C.duelHabits(latest.state, latest.now).length < C.DUEL.minHabits) window.HabitFlowApp.toast(`Necesitas al menos ${C.DUEL.minHabits} hábitos activos.`);
          else await api.rematch(code, await create(old.players[owner].name, old.kind, C.addDays(latest.now, 1)));
        }
      } catch (error) { window.HabitFlowApp.toast(explain(error)); }
      b.disabled = false;
    }
  });
  $("profileBtn").addEventListener("click", () => window.HabitFlowApp.go("profile"));

  window.HabitFlowArena = { medal, myself }; // lo usa src/year.js

  // ---------- Puntuación propia ----------
  // Lo que toca apuntar en una competición con los datos de este momento.
  function current(duel) {
    const { state, now } = latest, plan = C.listPlans(state, "duel").find(p => p.id === planId(duel.code)), mine = duel.players[owner];
    if (!plan || !mine || Date.now() >= duel.closeAt) return null;
    const { need, done } = C.duelTally(state, plan, now);
    return { ...mine, ...(lookAllowed && readLook() ? { look: readLook() } : {}), level: C.totals(state).level, need, done };
  }
  // En tu pantalla no se espera a la nube: tu parte sale siempre de lo que acabas de marcar.
  function views() {
    return duels.map(d => { const mine = current(d); return C.duelView(mine ? { ...d, players: { ...d.players, [owner]: mine } } : d, owner, latest.now); }).filter(v => v.me);
  }
  const mark = p => JSON.stringify([p.look, p.level, p.need, p.done]);
  // Sube los puntos en cuanto cambian. Si hay un envío en camino, espera a que acabe y manda solo lo último.
  function sync() {
    clearTimeout(pushTimer);
    if (!latest || !fresh) return;
    pushTimer = setTimeout(() => duels.forEach(duel => {
      const { state, now } = latest, { code } = duel, plan = C.listPlans(state, "duel").find(p => p.id === planId(code)), mine = duel.players[owner];
      if (!plan || !mine) return;
      const view = C.duelView(duel, owner, now);
      // El resultado se guarda con lo que tiene la nube, no con algo que aún esté por subir.
      if (view.status === "final") { if (!plan.result && settled) window.HabitFlowApp.savePlan(plan.id, { ...plan, result: C.duelResult(view) }, ""); return; }
      const next = view.status === "expired" ? null : current(duel), key = next && mark(next);
      // No se repite lo ya enviado: dos dispositivos con datos distintos se estarían corrigiendo sin parar.
      if (!next || key === sent[code] || key === mark(mine)) return;
      if (sending[code]) { sending[code].again = true; return; }
      const job = sending[code] = { again: false }, end = () => {
        if (sending[code] !== job) return;
        clearTimeout(job.limit); delete sending[code];
        if (job.again) sync();
      };
      job.limit = setTimeout(end, 3000); // con mala conexión no se queda esperando
      sent[code] = key;
      service().update(code, owner, next).catch(error => {
        delete sent[code];
        // Con las reglas anteriores no se puede guardar el personaje: se envían solo los puntos.
        if (error.code === "permission-denied" && next.look && !mine.look) { lookAllowed = false; job.again = true; }
      }).then(end);
    }), 0);
  }
  function follow() {
    const user = window.HabitFlowApp.user(), api = service(), next = user && api && (!user.guest || api.guests) ? user.uid : null;
    if (user && !next) owner = user.uid;
    if (next === (stop && owner)) return;
    if (stop) stop();
    stop = null; duels = []; fresh = false; sent = {}; sending = {};
    if (!next) { problem = ""; return; }
    owner = next;
    stop = api.watch(next, (list, isLive, saved = true) => { duels = list.filter(C.validDuel); fresh = isLive; settled = saved; problem = ""; redraw(); sync(); }, error => { stop = null; problem = explain(error); redraw(); });
  }
  function redraw() { if (latest && latest.view === "today") drawStrip(); if (latest && latest.view === "arena") drawArena(); if (latest && latest.view === "profile") drawProfile(); }
  function celebrate() {
    const user = window.HabitFlowApp.user(), list = C.trophies(latest.state, latest.now).filter(t => t.earned), ids = list.map(t => t.id);
    const added = earned && user && earned.uid === user.uid ? list.filter(t => !earned.ids.includes(t.id)) : [];
    earned = { uid: user && user.uid, ids };
    if (added.length === 1) window.HabitFlowApp.toast(`Trofeo conseguido: ${added[0].name}.`);
  }
  document.addEventListener("habitflow:render", ({ detail }) => {
    latest = detail;
    if (!window.HabitFlowApp || !window.HabitFlowApp.user()) return;
    follow(); redraw(); sync(); celebrate();
  });
  // Enlace de invitación: …/?reto=CÓDIGO
  const invited = C.cleanCode(new URLSearchParams(location.search).get("reto"));
  if (invited.length === 6) {
    const wait = setInterval(() => {
      const user = window.HabitFlowApp && window.HabitFlowApp.user();
      if (!latest || !user || user.guest || document.querySelector("dialog[open]")) return;
      clearInterval(wait);
      history.replaceState(null, "", location.pathname);
      window.HabitFlowApp.go("arena"); openJoin(invited);
    }, 500);
  }
})();
