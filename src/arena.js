/* Competiciones por código, perfil con niveles y trofeos. Las cuentas están en core.js y la nube en duels.js. */
(function () {
  "use strict";
  const C = window.HabitFlowCore, UI = window.HabitFlowUI, $ = id => document.getElementById(id);
  const { esc, short, daysText, fail } = UI;
  const people = n => C.plural(n, "persona", "personas"), points = n => C.plural(n, "punto", "puntos");
  const pretty = code => `${code.slice(0, 3)} ${code.slice(3)}`;
  const planId = code => `d${code}`;
  const service = () => window.HabitFlowDuels;
  let latest = null, owner = null, stop = null, duels = [], fresh = false, problem = "", openCode = "", pushTimer = 0, earned = null, sent = {};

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
    <div class="page-header"><div><h1 class="page-title">Competir</h1><p class="page-desc">Gana quien cumple mejor sus propios hábitos. Los demás ven tu puntuación, nunca qué hábitos tienes.</p></div>
      <div class="controls"><button class="btn-secondary" type="button" data-duel="join">Entrar con un código</button><button class="btn-primary" type="button" data-duel="create">Crear competición</button></div></div>
    <div id="arenaBody"></div>`);
  UI.addView("profile", "Perfil", "arena", `<div id="profileBody"></div>`);

  const kindName = kind => C.DUEL.kinds[kind].label;
  const range = d => `${short(C.fromISO(d.start))} al ${short(C.fromISO(d.end))}`;
  const bars = days => `<span class="day-bars" aria-hidden="true">${days.map(p => `<i class="${p === 100 ? "full" : ""}" style="--h:${p === null ? 0 : Math.max(p, 6)}%"></i>`).join("")}</span>`;
  const nameOf = p => `${esc(p.name)}${p.me ? " <em>tú</em>" : ""}`;

  function podium(view) {
    const top = view.players.slice(0, 3), order = top.length === 3 ? [top[1], top[0], top[2]] : top;
    return `<ol class="podium">${order.map(p => `<li class="step-${Math.min(p.place, 3)}${p.me ? " me" : ""}" style="order:0">${medal([2, 1, 0][Math.min(p.place, 3) - 1], p.place, "duel")}<strong>${nameOf(p)}</strong><span>${points(p.score.points)}</span></li>`).join("")}</ol>`;
  }
  function table(view) {
    return `<div class="rank-wrap"><table class="rank"><thead><tr><th scope="col">Puesto</th><th scope="col">Nombre</th><th scope="col" class="num">Cumplido</th><th scope="col" class="num">Días perfectos seguidos</th><th scope="col" class="num">Total</th></tr></thead><tbody>${view.players.map(p => {
      const tier = C.tierOf(p.level), s = p.score;
      return `<tr class="${p.me ? "me" : ""}"><td class="place">${p.place}</td><th scope="row">${nameOf(p)}<small><i class="dot ${METALS[tier.tier]}"></i>${tier.title}, nivel ${p.level}</small>${bars(s.days)}</th><td class="num">${s.pct} %<small>${s.done} de ${s.due}</small></td><td class="num">+${s.bonus}<small>${daysText(s.full)} ${s.full === 1 ? "perfecto" : "perfectos"}</small></td><td class="num total">${s.points}</td></tr>`;
    }).join("")}</tbody></table></div>`;
  }
  // Una frase con lo que le interesa a quien juega: a quién tiene cerca.
  function chase(view) {
    const { me, players } = view, at = players.indexOf(me);
    const ahead = players.slice(0, at).reverse().find(p => p.place < me.place), behind = players.slice(at + 1).find(p => p.place > me.place);
    if (ahead) { const gap = ahead.score.points - me.score.points; return gap ? `${esc(ahead.name)} te saca ${points(gap)}.` : `Empatas a puntos con ${esc(ahead.name)}, que tiene más días perfectos.`; }
    if (!behind) return "Vais empatados.";
    const gap = me.score.points - behind.score.points;
    return gap ? `Vas en cabeza, con ${points(gap)} de ventaja sobre ${esc(behind.name)}.` : `Vas en cabeza por tener más días perfectos que ${esc(behind.name)}.`;
  }
  const invite = d => `<div class="invite"><p>Código para entrar</p><b class="code" aria-label="${d.code.split("").join(" ")}">${pretty(d.code)}</b><button class="btn-secondary" type="button" data-duel="share" data-code="${d.code}">Compartir</button></div>`;

  function when(view) {
    if (view.status === "soon" || (view.status === "waiting" && view.toStart > 0)) return view.toStart === 1 ? "Empieza mañana" : `Empieza en ${daysText(view.toStart)}`;
    if (view.status === "live" || view.status === "waiting") return view.toEnd === 0 ? "Termina hoy" : view.toEnd === 1 ? "Termina mañana" : `Quedan ${daysText(view.toEnd)}`;
    if (view.status === "closing") return "Resultado provisional: hoy aún se pueden apuntar marcas";
    return "Terminada";
  }
  function live(view) {
    const d = view.duel, bonus = C.DUEL.kinds[d.kind].bonus;
    return `<section class="duel"><div class="duel-head"><div><h2>${kindName(d.kind)}</h2><p>${range(d)}. ${when(view)}.</p></div>${view.canJoin ? invite(d) : ""}</div>
      ${podium(view)}<p class="chase">${chase(view)}</p>${table(view)}
      <p class="rule">Total = porcentaje cumplido + ${points(bonus)} por cada día perfecto que encadenas al anterior. Hoy solo cuenta lo que ya has marcado.</p></section>`;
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

  function drawArena() {
    const { state, now } = latest, user = window.HabitFlowApp.user(), api = service(), body = $("arenaBody");
    const done = C.listPlans(state, "duel").filter(p => p.result).reverse();
    const history = done.length ? `<section class="duel"><h2>Anteriores</h2><ul class="past">${done.map(past).join("")}</ul></section>` : "";
    if (!api || (user.guest && !api.guests)) {
      body.innerHTML = `<div class="plan-empty"><p>Para competir necesitas una cuenta: así los demás pueden ver tu puntuación.</p>${api ? '<button class="btn-primary" type="button" data-go="signup">Crear cuenta</button>' : ""}</div>${history}`;
      return;
    }
    const views = duels.map(d => C.duelView(d, owner, now)).filter(v => v.me);
    const running = views.filter(v => v.status === "live" && v.players.length > 1 || v.status === "closing").sort((a, b) => a.toEnd - b.toEnd);
    const waiting = views.filter(v => v.status === "waiting" || v.status === "soon").sort((a, b) => a.toStart - b.toStart);
    if (!running.some(v => v.duel.code === openCode)) openCode = running.length ? running[0].duel.code : "";
    const tabs = running.length > 1 ? `<div class="switch duel-tabs" role="group" aria-label="Competiciones en marcha">${running.map(v => `<button type="button" data-duel="open" data-code="${v.duel.code}" aria-pressed="${v.duel.code === openCode}">${kindName(v.duel.kind)}, hasta el ${short(C.fromISO(v.duel.end))}</button>`).join("")}</div>` : "";
    const none = !running.length && !waiting.length ? `<div class="plan-empty"><p>${done.length ? "Ahora no estás en ninguna competición." : "Crea una competición, comparte el código y veréis quién cumple más. Necesitas al menos 3 hábitos."}</p></div>` : "";
    body.innerHTML = (problem ? `<p class="account-message" data-error role="alert">${problem}</p>` : "") + none + tabs + running.filter(v => v.duel.code === openCode).map(live).join("") + waiting.map(pending).join("") + history;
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
    if (action === "open") { openCode = code; drawArena(); return; }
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

  // ---------- Puntuación propia ----------
  function sync() {
    clearTimeout(pushTimer);
    if (!latest || !fresh) return;
    pushTimer = setTimeout(() => {
      const { state, now } = latest, api = service();
      duels.forEach(duel => {
        const plan = C.listPlans(state, "duel").find(p => p.id === planId(duel.code)), mine = duel.players[owner];
        if (!plan || !mine) return;
        const view = C.duelView(duel, owner, now);
        if (view.status === "final") { if (!plan.result) window.HabitFlowApp.savePlan(plan.id, { ...plan, result: C.duelResult(view) }, ""); return; }
        if (view.status === "expired") return;
        const tally = C.duelTally(state, plan, now), next = { ...mine, level: C.totals(state).level, need: tally.need, done: tally.done };
        const key = JSON.stringify([next.level, next.need, next.done]);
        // No se repite lo ya enviado: dos dispositivos con datos distintos se estarían corrigiendo sin parar.
        if (key === sent[duel.code] || key === JSON.stringify([mine.level, mine.need, mine.done])) return;
        sent[duel.code] = key;
        api.update(duel.code, owner, next).catch(() => { delete sent[duel.code]; });
      });
    }, 600);
  }
  function follow() {
    const user = window.HabitFlowApp.user(), api = service(), next = user && api && (!user.guest || api.guests) ? user.uid : null;
    if (user && !next) owner = user.uid;
    if (next === (stop && owner)) return;
    if (stop) stop();
    stop = null; duels = []; fresh = false; sent = {};
    if (!next) { problem = ""; return; }
    owner = next;
    stop = api.watch(next, (list, isLive) => { duels = list.filter(C.validDuel); fresh = isLive; problem = ""; redraw(); sync(); }, error => { stop = null; problem = explain(error); redraw(); });
  }
  function redraw() { if (latest && latest.view === "arena") drawArena(); if (latest && latest.view === "profile") drawProfile(); }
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
