/* Pro elegante: buscador de acciones (Ctrl o ⌘ + K), tendencia de 30 días, retos, rutinas e informe. */
(function () {
  "use strict";
  const C = window.HabitFlowCore, $ = id => document.getElementById(id);
  const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const plain = t => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  let latest = null;

  const open = document.createElement("button");
  open.type = "button"; open.className = "cmd-btn";
  open.innerHTML = `Buscar <kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"} K</kbd>`;
  document.querySelector(".topbar-tools").prepend(open);
  const cmd = document.createElement("dialog");
  cmd.className = "cmd";
  cmd.setAttribute("aria-label", "Buscar hábitos y acciones");
  cmd.innerHTML = `<input type="text" id="cmdInput" placeholder="Marca un hábito o ve a una sección" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="cmdList" aria-label="Buscar" /><ul id="cmdList" role="listbox"></ul>`;
  document.body.append(cmd);
  let items = [], index = 0;
  function actions() {
    const app = window.HabitFlowApp, { state, now } = latest, habits = state.habits.filter(h => !C.isArchived(h, now));
    return [
      ...habits.filter(h => C.canMark(h, now) || C.isChecked(state, h, now)).map(h => ({ name: h.name, hint: C.isChecked(state, h, now) ? "Desmarcar hoy" : "Marcar hoy", run: () => app.toggle(h.id, now) })),
      { name: "Nuevo hábito", hint: "Crear", run: () => app.newHabit() },
      ...C.listPlans(state, "routine").map(r => ({ name: r.name, hint: "Empezar rutina", run: () => startRoutine(r) })),
      ...habits.map(h => ({ name: h.name, hint: "Ver ficha", run: () => app.detail(h.id) })),
      ...[["Hoy", "today"], ["Seguimiento", "monthly"], ["Retos y rutinas", "plan"], ["Informe", "report"], ["Competir", "arena"], ["Mi perfil", "profile"], ["Insights", "dashboard"], ["Coach", "coach"], ["Datos", "annual"]].map(([name, view]) => ({ name, hint: "Ir", run: () => app.go(view) }))
    ];
  }
  function draw() {
    const q = plain($("cmdInput").value.trim());
    items = actions().filter(a => plain(`${a.name} ${a.hint}`).includes(q)).slice(0, 30);
    index = Math.max(0, Math.min(index, items.length - 1));
    $("cmdList").innerHTML = items.map((a, i) => `<li role="presentation"><button type="button" role="option" tabindex="-1" data-i="${i}" aria-selected="${i === index}">${esc(a.name)}<small>${a.hint}</small></button></li>`).join("") || `<li style="padding:14px">No hay resultados.</li>`;
    $("cmdList").querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }
  function run(i) { if (items[i]) { cmd.close(); items[i].run(); } }
  function show() { if (!latest || document.querySelector("dialog[open]")) return; $("cmdInput").value = ""; index = 0; draw(); cmd.showModal(); $("cmdInput").focus(); }
  open.addEventListener("click", show);
  document.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !$("appShell").hidden) { e.preventDefault(); show(); } });
  $("cmdInput").addEventListener("input", () => { index = 0; draw(); });
  $("cmdInput").addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); index += e.key === "ArrowDown" ? 1 : -1; draw(); }
    else if (e.key === "Enter") { e.preventDefault(); run(index); }
  });
  $("cmdList").addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) run(Number(b.dataset.i)); });
  cmd.addEventListener("click", e => { if (e.target === cmd) cmd.close(); });

  const trend = document.createElement("div");
  trend.className = "card trend";
  document.querySelector("#view-today .kpi-grid").after(trend);
  document.addEventListener("habitflow:render", ({ detail }) => {
    latest = detail;
    if (detail.view !== "today") return;
    const { state, now } = detail;
    trend.hidden = !Object.keys(state.checks).length;
    if (trend.hidden) return;
    // El día de hoy aún no ha terminado, así que no entra en la media.
    const range = (from, n) => Array.from({ length: n }, (_, i) => C.dayStats(state, C.addDays(now, -(from + n) + i)));
    const mean = list => { const due = list.reduce((s, d) => s + d.due, 0); return due ? Math.round((list.reduce((s, d) => s + d.done, 0) / due) * 100) : 0; };
    const days = range(0, 30), rate = mean(days), before = mean(range(30, 30)), change = rate - before;
    // Media de 7 días para que se vea la tendencia y no el ruido.
    const wide = range(0, 36), points = days.map((_, i) => mean(wide.slice(i, i + 7)));
    const line = points.map((p, i) => `${(i / 29) * 600} ${110 - p}`).join("L");
    trend.innerHTML = `<div><h2 class="card-title">Últimos 30 días</h2><b>${rate} %</b><span class="${change < 0 ? "down" : "up"}">${change ? `${change > 0 ? "+" : "−"}${Math.abs(change)} puntos` : "Igual"} que los 30 anteriores</span></div><svg viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label="Tendencia: de ${points[0]} % a ${points[29]} %"><path d="M0 10H600M0 60H600M0 110H600" stroke="var(--border)" vector-effect="non-scaling-stroke"/><path d="M0 110L${line}L600 110z" fill="var(--lime)" opacity=".45"/><path d="M${line}" fill="none" stroke="var(--accent)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
  });

  // ---------- Secciones nuevas ----------
  const short = d => `${d.d} ${C.MONTHS[d.m].slice(0, 3).toLowerCase()}`;
  const daysText = n => C.plural(n, "día", "días");
  const newId = () => `p${C.newHabitId()}`;
  function addView(name, label, after, html) {
    const nav = document.createElement("button");
    nav.className = "nav-btn"; nav.dataset.view = name; nav.textContent = label;
    document.querySelector(`.nav-btn[data-view="${after}"]`).after(nav);
    const section = document.createElement("section");
    section.id = `view-${name}`; section.className = "view"; section.innerHTML = html;
    $(`view-${after}`).after(section);
  }
  addView("plan", "Plan", "monthly", `
    <div class="page-header"><div><h1 class="page-title">Retos y rutinas</h1><p class="page-desc">Ponte una fecha o haz varios hábitos seguidos.</p></div></div>
    <div class="plan-grid">
      <div class="card"><div class="plan-head"><h2 class="card-title">Retos</h2><button class="btn-primary" type="button" id="newChallenge">Nuevo reto</button></div><div id="challengeList"></div></div>
      <div class="card"><div class="plan-head"><h2 class="card-title">Rutinas</h2><button class="btn-primary" type="button" id="newRoutine">Nueva rutina</button></div><div id="routineList"></div></div>
    </div>`);
  addView("report", "Informe", "plan", `
    <div class="page-header"><div><h1 class="page-title" id="reportTitle"></h1><p class="page-desc" id="reportSub"></p></div>
      <div class="controls">
        <div class="switch" role="group" aria-label="Periodo"><button type="button" data-kind="week">Semana</button><button type="button" data-kind="month">Mes</button></div>
        <button class="icon-btn" type="button" id="reportPrev" aria-label="Periodo anterior">‹</button><button class="icon-btn" type="button" id="reportNext" aria-label="Periodo siguiente">›</button>
        <button class="btn-secondary" type="button" id="printReport">Imprimir o guardar en PDF</button>
      </div></div>
    <div id="reportBody"></div>`);

  function dialog(id, title, body, submit) {
    const el = document.createElement("dialog");
    el.className = "modal"; el.id = id; el.setAttribute("aria-labelledby", `${id}Title`);
    el.innerHTML = `<form class="modal-card" novalidate><div class="modal-head"><h2 class="page-title modal-title" id="${id}Title">${title}</h2><button class="icon-btn" type="button" data-close aria-label="Cerrar">×</button></div>${body}<p class="account-message" id="${id}Message" role="status"></p><div class="modal-actions"><button class="btn-secondary btn-danger" type="button" id="${id}Delete">Eliminar</button><button class="btn-primary" type="submit">${submit}</button></div></form>`;
    document.body.append(el); // app.js conecta los botones de cerrar
    el.addEventListener("input", () => fail(id, ""));
    return el;
  }
  const fail = (id, text, field) => { const m = $(`${id}Message`); m.textContent = text; m.toggleAttribute("data-error", Boolean(text)); if (field) field.focus(); };
  const activeHabits = () => latest.state.habits.filter(h => !C.isArchived(h, latest.now));
  const habitOptions = selected => {
    const list = activeHabits(), current = latest.state.habits.find(h => h.id === selected);
    if (current && !list.includes(current)) list.push(current);
    return list.map(h => `<option value="${h.id}"${h.id === selected ? " selected" : ""}>${esc(h.name)}</option>`).join("");
  };
  const needHabit = `<p class="plan-empty">Primero crea un hábito y vuelve aquí.</p><button class="btn-secondary" type="button" data-first-habit>Crear un hábito</button>`;

  window.HabitFlowUI = { addView, dialog, fail, short, daysText, esc }; // lo usa src/arena.js

  // ---------- Retos ----------
  const challengeDialog = dialog("challengeDialog", "Nuevo reto", `
    <label>Hábito<select id="chHabit"></select></label>
    <div class="field-row"><label>Desde<input type="date" id="chStart" required /></label><label>Hasta<input type="date" id="chEnd" required /></label></div>
    <div class="switch" role="group" aria-label="Duración"><button type="button" data-length="7">7 días</button><button type="button" data-length="21">21 días</button><button type="button" data-length="30">30 días</button><button type="button" data-length="100">100 días</button></div>
    <label>Días que lo harás<input type="number" id="chTarget" min="1" inputmode="numeric" aria-describedby="chHint" /><span class="field-hint" id="chHint"></span></label>
    <label>Nombre (opcional)<input type="text" id="chName" maxlength="60" autocomplete="off" placeholder="Leer todo enero" /></label>`, "Guardar reto");
  let challengeId = "", targetTouched = false;
  function possibleDays() {
    const habit = latest.state.habits.find(h => h.id === Number($("chHabit").value)), start = C.fromISO($("chStart").value), end = C.fromISO($("chEnd").value);
    if (!habit || !start || !end || C.ordinal(end) < C.ordinal(start) || C.dayGap(start, end) > 3660) return 0;
    let n = 0;
    for (let d = start; C.ordinal(d) <= C.ordinal(end); d = C.addDays(d, 1)) if (C.canMark(habit, d) || C.isChecked(latest.state, habit, d)) n++;
    return n;
  }
  function updateTarget() {
    const n = possibleDays();
    $("chHint").textContent = n ? `En esas fechas toca ${daysText(n)}.` : "Con esas fechas no toca ningún día.";
    if (!targetTouched && n) $("chTarget").value = n;
  }
  function openChallenge(plan) {
    challengeId = plan ? plan.id : ""; targetTouched = Boolean(plan);
    $("challengeDialogTitle").textContent = plan ? "Editar reto" : "Nuevo reto";
    $("challengeDialogDelete").hidden = !plan;
    $("chHabit").innerHTML = habitOptions(plan && plan.habit);
    $("chStart").value = plan ? plan.start : C.toISO(latest.now);
    $("chEnd").value = plan ? plan.end : C.toISO(C.addDays(latest.now, 29));
    $("chTarget").value = plan ? plan.target : "";
    $("chName").value = plan ? plan.name : "";
    fail("challengeDialog", "");
    updateTarget();
    challengeDialog.showModal();
  }
  ["chHabit", "chStart", "chEnd"].forEach(id => $(id).addEventListener("change", updateTarget));
  $("chTarget").addEventListener("input", () => { targetTouched = true; });
  challengeDialog.addEventListener("click", e => {
    const b = e.target.closest("[data-length]"), start = C.fromISO($("chStart").value);
    if (!b || !start) return;
    $("chEnd").value = C.toISO(C.addDays(start, Number(b.dataset.length) - 1));
    targetTouched = false; updateTarget();
  });
  challengeDialog.querySelector("form").addEventListener("submit", e => {
    e.preventDefault();
    const start = $("chStart").value, end = $("chEnd").value, target = Number($("chTarget").value), n = possibleDays();
    if (!C.fromISO(start) || !C.fromISO(end) || end < start) return fail("challengeDialog", "La fecha final tiene que ser igual o posterior a la inicial.", $("chEnd"));
    if (!n) return fail("challengeDialog", "Este hábito no toca ningún día en esas fechas.", $("chEnd"));
    if (!Number.isInteger(target) || target < 1 || target > n) return fail("challengeDialog", `Elige entre 1 y ${daysText(n)}.`, $("chTarget"));
    challengeDialog.close();
    window.HabitFlowApp.savePlan(challengeId || newId(), { type: "challenge", name: $("chName").value, habit: Number($("chHabit").value), target, start, end }, "Reto guardado");
  });
  $("challengeDialogDelete").addEventListener("click", () => { challengeDialog.close(); window.HabitFlowApp.savePlan(challengeId, null, "Reto eliminado"); });
  $("newChallenge").addEventListener("click", () => (activeHabits().length ? openChallenge() : window.HabitFlowApp.newHabit()));

  function challengeText(s) {
    if (s.status === "missing") return "El hábito de este reto ya no existe.";
    if (s.status === "done") return "Conseguido.";
    if (s.status === "ended") return `Terminó a falta de ${daysText(s.left)}.`;
    if (s.status === "future") return s.toStart === 1 ? "Empieza mañana." : `Empieza en ${daysText(s.toStart)}.`;
    if (s.status === "late") return `Te faltan ${daysText(s.left)} y solo quedan ${s.open} posibles. Puedes ampliar la fecha.`;
    return s.left === s.open ? `Te ${s.left === 1 ? "falta 1 día" : `faltan ${s.left} días`}: no puedes saltarte ninguno.` : `Te ${s.left === 1 ? "falta" : "faltan"} ${s.left} de los ${s.open} días que quedan.`;
  }
  function renderPlan({ state, now }) {
    const hasHabits = state.habits.some(h => !C.isArchived(h, now)), order = { active: 0, late: 1, future: 2, missing: 3, done: 4, ended: 5 };
    const challenges = C.listPlans(state, "challenge").map(p => ({ p, s: C.challengeStatus(state, p, now) })).sort((a, b) => order[a.s.status] - order[b.s.status]);
    $("challengeList").innerHTML = challenges.map(({ p, s }) => `<button type="button" class="challenge" data-challenge="${p.id}">
      <span class="challenge-count"><b>${s.done}</b> de ${p.target}</span>
      <span class="challenge-main"><strong>${esc(p.name || (s.habit ? s.habit.name : "Reto"))}</strong><span>${p.name && s.habit ? `${esc(s.habit.name)}, ` : ""}del ${short(C.fromISO(p.start))} al ${short(C.fromISO(p.end))}</span><span class="line"><span style="width:${s.pct}%"></span></span><span>${challengeText(s)}</span></span></button>`).join("")
      || (hasHabits ? `<p class="plan-empty">Elige un hábito, cuántos días quieres hacerlo y hasta cuándo.</p>` : needHabit);
    $("routineList").innerHTML = C.listPlans(state, "routine").map(r => {
      const steps = r.steps.map(x => ({ ...x, h: state.habits.find(h => h.id === x.habit) })).filter(x => x.h);
      return `<div class="routine"><div><strong>${esc(r.name)}</strong><span>${steps.map(x => `${esc(x.h.name)} ${x.min} min`).join(", ") || "Sus hábitos ya no existen."}</span></div><div class="routine-actions"><button class="btn-link" type="button" data-edit-routine="${r.id}">Editar</button><button class="btn-secondary" type="button" data-start="${r.id}"${steps.length ? "" : " disabled"}>Empezar</button></div></div>`;
    }).join("") || (hasHabits ? `<p class="plan-empty">Junta varios hábitos con sus minutos. El temporizador los marca al terminar cada uno.</p>` : needHabit);
  }
  const findPlan = (type, id) => C.listPlans(latest.state, type).find(p => p.id === id);
  $("view-plan").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.challenge) { const p = findPlan("challenge", b.dataset.challenge); openChallenge(p); }
    else if (b.dataset.editRoutine) openRoutine(findPlan("routine", b.dataset.editRoutine));
    else if (b.dataset.start) startRoutine(findPlan("routine", b.dataset.start));
    else if ("firstHabit" in b.dataset) window.HabitFlowApp.newHabit();
  });

  // ---------- Rutinas ----------
  const routineDialog = dialog("routineDialog", "Nueva rutina", `
    <label>Nombre<input type="text" id="roName" maxlength="60" autocomplete="off" placeholder="Mañana" /></label>
    <div><span class="field-label">Hábitos, en orden</span><div id="roSteps"></div><button class="btn-link" type="button" id="roAdd">Añadir otro hábito</button></div>`, "Guardar rutina");
  let routineId = "";
  function addStep(step = {}) {
    const row = document.createElement("div");
    row.className = "step-row";
    row.innerHTML = `<select aria-label="Hábito">${habitOptions(step.habit)}</select><input type="number" min="1" max="180" inputmode="numeric" value="${step.min || 5}" aria-label="Minutos" /><span>min</span><button type="button" class="icon-btn" aria-label="Quitar">×</button>`;
    $("roSteps").append(row);
    return row;
  }
  function openRoutine(plan) {
    routineId = plan ? plan.id : "";
    $("routineDialogTitle").textContent = plan ? "Editar rutina" : "Nueva rutina";
    $("routineDialogDelete").hidden = !plan;
    $("roName").value = plan ? plan.name : "";
    $("roSteps").textContent = "";
    (plan ? plan.steps.filter(x => latest.state.habits.some(h => h.id === x.habit)) : activeHabits().slice(0, 2).map(h => ({ habit: h.id }))).forEach(addStep);
    fail("routineDialog", "");
    routineDialog.showModal();
    $("roName").focus();
  }
  $("roAdd").addEventListener("click", () => {
    const used = [...$("roSteps").querySelectorAll("select")].map(x => Number(x.value)), next = activeHabits().find(h => !used.includes(h.id));
    if (!next) return fail("routineDialog", "Ya están todos tus hábitos.");
    addStep({ habit: next.id }).querySelector("select").focus();
  });
  $("roSteps").addEventListener("click", e => { if (e.target.closest("button")) e.target.closest(".step-row").remove(); });
  routineDialog.querySelector("form").addEventListener("submit", e => {
    e.preventDefault();
    const steps = [...$("roSteps").children].map(row => ({ habit: Number(row.querySelector("select").value), min: Number(row.querySelector("input").value), el: row }));
    if (!$("roName").value.trim()) return fail("routineDialog", "Ponle un nombre.", $("roName"));
    if (!steps.length) return fail("routineDialog", "Añade al menos un hábito.", $("roAdd"));
    const wrong = steps.find(x => !Number.isInteger(x.min) || x.min < 1 || x.min > 180);
    if (wrong) return fail("routineDialog", "Los minutos van de 1 a 180.", wrong.el.querySelector("input"));
    if (new Set(steps.map(x => x.habit)).size < steps.length) return fail("routineDialog", "Hay un hábito repetido.");
    routineDialog.close();
    window.HabitFlowApp.savePlan(routineId || newId(), { type: "routine", name: $("roName").value, steps }, "Rutina guardada");
  });
  $("routineDialogDelete").addEventListener("click", () => { routineDialog.close(); window.HabitFlowApp.savePlan(routineId, null, "Rutina eliminada"); });
  $("newRoutine").addEventListener("click", () => (activeHabits().length ? openRoutine() : window.HabitFlowApp.newHabit()));

  const runner = document.createElement("dialog");
  runner.className = "runner";
  runner.setAttribute("aria-labelledby", "runHabit");
  runner.innerHTML = `<div class="runner-in"><p id="runStep"></p><div><h2 id="runHabit" aria-live="polite"></h2><div class="run-time" id="runTime" role="timer"></div><div class="line"><span id="runLine"></span></div><p id="runNext"></p></div>
    <div class="runner-actions"><button class="btn-primary" type="button" id="runDone">Hecho</button><button class="btn-secondary" type="button" id="runPause">Pausar</button><button class="btn-secondary" type="button" id="runSkip">Saltar</button><button class="btn-link" type="button" id="runEnd">Salir</button></div></div>`;
  document.body.append(runner);
  let session = null, ticking = null;
  function startRoutine(routine) {
    const { state } = latest, today = C.today();
    const steps = routine.steps.map(x => ({ ...x, h: state.habits.find(h => h.id === x.habit) })).filter(x => x.h && (C.canMark(x.h, today) || C.isChecked(state, x.h, today)));
    session = { name: routine.name, steps, index: 0, finished: 0, left: 0, end: 0 };
    runner.showModal();
    showStep();
  }
  function showStep() {
    const step = session.steps[session.index], ended = !step;
    ["runPause", "runSkip", "runEnd"].forEach(id => { $(id).hidden = ended; });
    $("runTime").hidden = ended; runner.querySelector(".line").hidden = ended;
    $("runDone").textContent = ended ? "Cerrar" : "Hecho";
    if (ended) {
      clearInterval(ticking);
      $("runStep").textContent = session.name;
      $("runHabit").textContent = !session.steps.length ? "Hoy no toca ninguno de estos hábitos" : session.finished === session.steps.length ? "Rutina completa" : `${session.finished} de ${session.steps.length} hechos`;
      $("runNext").textContent = "";
      return;
    }
    $("runStep").textContent = `${session.name}, ${session.index + 1} de ${session.steps.length}`;
    $("runHabit").textContent = step.h.name;
    const next = session.steps[session.index + 1];
    $("runNext").textContent = next ? `Después: ${next.h.name}` : "Es el último.";
    session.left = step.min * 60000;
    resume();
  }
  function resume() { session.end = Date.now() + session.left; $("runPause").textContent = "Pausar"; clearInterval(ticking); ticking = setInterval(tick, 250); tick(); }
  function tick() {
    // Se mide con la hora del reloj: sigue bien aunque el móvil se bloquee.
    session.left = Math.max(0, session.end - Date.now());
    drawTime();
    if (!session.left) finishStep();
  }
  function drawTime() {
    const total = Math.ceil(session.left / 1000);
    $("runTime").textContent = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
    $("runLine").style.width = `${100 - (session.left / (session.steps[session.index].min * 60000)) * 100}%`;
  }
  function finishStep() {
    clearInterval(ticking);
    window.HabitFlowApp.complete(session.steps[session.index].habit, C.today());
    if (navigator.vibrate) navigator.vibrate(200);
    session.finished++; session.index++;
    showStep();
  }
  $("runDone").addEventListener("click", () => { if (session.steps[session.index]) finishStep(); else runner.close(); });
  $("runSkip").addEventListener("click", () => { clearInterval(ticking); session.index++; showStep(); });
  $("runPause").addEventListener("click", () => {
    if ($("runPause").textContent === "Seguir") return resume();
    clearInterval(ticking); session.left = Math.max(0, session.end - Date.now()); drawTime();
    $("runPause").textContent = "Seguir";
  });
  $("runEnd").addEventListener("click", () => runner.close());
  runner.addEventListener("close", () => clearInterval(ticking));

  // Las rutinas también se empiezan desde «Hoy».
  const quick = document.createElement("div");
  quick.className = "today-routines";
  $("todayList").before(quick);
  quick.addEventListener("click", e => { const b = e.target.closest("[data-start]"); if (b) startRoutine(findPlan("routine", b.dataset.start)); });

  // ---------- Informe ----------
  let kind = "week", ref = null;
  const points = n => (n === null ? "" : n ? `${n > 0 ? "+" : "−"}${Math.abs(n)}` : "Igual");
  function renderReport({ state, now }) {
    ref = ref || now;
    const r = C.report(state, kind, ref, now), current = r.elapsed < r.length, name = kind === "week" ? "semana" : "mes";
    $("reportTitle").textContent = kind === "week" ? `Semana del ${short(r.start)} al ${short(r.end)}` : `${C.MONTHS[r.start.m]} de ${r.start.y}`;
    $("reportSub").textContent = !r.elapsed ? "Todavía no ha empezado." : current ? `En curso. Se compara con los mismos días ${kind === "week" ? "de la semana anterior" : "del mes anterior"}.` : `Comparado con ${kind === "week" ? "la semana anterior" : "el mes anterior"}.`;
    document.querySelectorAll("[data-kind]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.kind === kind)));
    $("reportNext").disabled = r.elapsed < r.length;
    if (!r.due) { $("reportBody").innerHTML = `<p class="plan-empty">No hay nada apuntado en est${kind === "week" ? "a semana" : "e mes"}.</p>`; return; }
    const best = r.habits[0], ups = r.habits.filter(h => h.change > 0).sort((a, b) => b.change - a.change)[0], downs = r.habits.filter(h => h.change < 0).sort((a, b) => a.change - b.change)[0];
    const facts = [
      best && best.done ? `Lo mejor: ${esc(best.habit.name)}, ${best.done} de ${best.due}.` : "",
      ups ? `Lo que más sube: ${esc(ups.habit.name)}, ${ups.change} puntos más.` : "",
      downs ? `Lo que más baja: ${esc(downs.habit.name)}, ${-downs.change} puntos menos.` : "",
      r.mood ? `Ánimo medio: ${r.mood.toLocaleString("es-ES", { maximumFractionDigits: 1 })} de 5.` : ""
    ].filter(Boolean);
    const notes = r.days.map(d => ({ d: d.date, text: state.notes[C.dayKey(d.date)] })).filter(n => n.text);
    const challenges = C.listPlans(state, "challenge").filter(p => p.start <= C.toISO(r.end) && p.end >= C.toISO(r.start)).map(p => ({ p, s: C.challengeStatus(state, p, now) })).filter(x => x.s.habit);
    $("reportBody").innerHTML = `
      <div class="report-top"><div><b>${r.pct} %</b><span>${r.change === null ? `Sin datos de${kind === "week" ? " la semana" : "l mes"} anterior` : r.change ? `${points(r.change)} puntos` : `Igual que antes`}</span></div>
        <dl><div><dt>Marcas</dt><dd>${r.done}</dd></div><div><dt>Días completos</dt><dd>${r.full}</dd></div><div><dt>Racha actual</dt><dd>${daysText(C.streaks(state, now).current)}</dd></div></dl></div>
      <div class="report-days ${kind}" role="img" aria-label="Cumplimiento de cada día">${Array.from({ length: r.length }, (_, i) => { const d = C.addDays(r.start, i), x = r.days[i]; return `<div title="${d.d}: ${x ? `${x.done} de ${x.due}` : "sin datos"}"><i style="height:${x ? x.pct : 0}%"></i><span>${kind === "week" ? `${C.WEEKDAYS_SHORT[i]} ${d.d}` : d.d}</span></div>`; }).join("")}</div>
      <div class="report-cols"><div class="card"><h2 class="card-title">Tus hábitos</h2><table class="report-table"><thead><tr><th scope="col">Hábito</th><th scope="col">Hecho</th><th scope="col">%</th><th scope="col">Cambio</th></tr></thead><tbody>${r.habits.map(h => `<tr><th scope="row">${esc(h.habit.name)}</th><td>${h.done}/${h.due}</td><td>${h.pct}</td><td>${points(h.change) || "Nuevo"}</td></tr>`).join("")}</tbody></table></div>
      <div><div class="card"><h2 class="card-title">En resumen</h2><ul class="report-facts">${facts.map(f => `<li>${f}</li>`).join("")}</ul></div>
      ${challenges.length ? `<div class="card"><h2 class="card-title">Retos</h2><ul class="report-facts">${challenges.map(({ p, s }) => `<li>${esc(p.name || s.habit.name)}: ${s.done} de ${p.target}. ${challengeText(s)}</li>`).join("")}</ul></div>` : ""}
      ${notes.length ? `<div class="card"><h2 class="card-title">Notas</h2><ul class="report-facts">${notes.map(n => `<li><small>${short(n.d)}</small>${esc(n.text)}</li>`).join("")}</ul></div>` : ""}</div></div>`;
  }
  const moveReport = step => { ref = kind === "week" ? C.addDays(ref, 7 * step) : { ...C.addMonths(ref.y, ref.m, step), d: 1 }; renderReport(latest); };
  $("reportPrev").addEventListener("click", () => moveReport(-1));
  $("reportNext").addEventListener("click", () => moveReport(1));
  $("view-report").addEventListener("click", e => { const b = e.target.closest("[data-kind]"); if (b) { kind = b.dataset.kind; ref = latest.now; renderReport(latest); } });
  $("printReport").addEventListener("click", () => window.print());

  document.addEventListener("habitflow:render", ({ detail }) => {
    if (detail.view === "plan") renderPlan(detail);
    else if (detail.view === "report") renderReport(detail);
    else if (detail.view === "today") {
      const routines = C.listPlans(detail.state, "routine");
      quick.hidden = !routines.length || C.ordinal(detail.day) !== C.ordinal(detail.now);
      quick.innerHTML = `<span>Rutinas</span>${routines.map(r => `<button type="button" class="btn-link" data-start="${r.id}">${esc(r.name)}</button>`).join("")}`;
    }
  });
})();
