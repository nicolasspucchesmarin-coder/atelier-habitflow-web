/* Lógica de HabitFlow sin interfaz: fechas, hábitos, estadísticas, diferencias para sincronizar y coach.
   No toca la página ni la red, así que se puede probar por separado. */
(function (root) {
  "use strict";

  const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
  const WEEKDAYS_SHORT = ["L", "M", "X", "J", "V", "S", "D"];
  const CATEGORIES = ["Salud", "Fitness", "Mente", "Productividad", "Finanzas", "Descanso", "Aprendizaje", "Social"];
  const FREQUENCIES = { daily: "Diaria", weekdays: "Laborables", weekly: "Semanal", custom: "Días concretos", times: "Veces por semana" };
  const MOMENTS = { any: "Cualquier momento", morning: "Mañana", afternoon: "Tarde", night: "Noche" };
  const COLORS = { "": "Automático", "#E4572E": "Teja", "#F2A541": "Ámbar", "#3BA55D": "Verde", "#2A9D8F": "Turquesa", "#3D8BFD": "Azul", "#8B6FE8": "Violeta", "#E05297": "Rosa", "#7A7F87": "Gris" };
  const SECTIONS = ["habitsById", "checks", "amounts", "moods", "notes", "skips", "plans"];
  const LEVELS = ["Aprendiz", "Constante", "Disciplinado", "Maestro", "Leyenda"];
  const XP_PER_CHECK = 25;
  const XP_PER_LEVEL = 500;
  const MAX_NOTE = 500;

  // ---------- Fechas: { y, m (0-11), d } ----------
  const pad = n => String(n).padStart(2, "0");
  const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
  const weekdayOf = (y, m, d) => (new Date(y, m, d, 12).getDay() + 6) % 7; // lunes = 0
  const fromDate = date => ({ y: date.getFullYear(), m: date.getMonth(), d: date.getDate() });
  const today = () => fromDate(new Date());
  const addDays = (date, n) => fromDate(new Date(date.y, date.m, date.d + n, 12));
  const addMonths = (y, m, n) => { const t = new Date(y, m + n, 1, 12); return { y: t.getFullYear(), m: t.getMonth() }; };
  const toISO = date => `${date.y}-${pad(date.m + 1)}-${pad(date.d)}`;
  const ordinal = date => date.y * 10000 + date.m * 100 + date.d; // solo para comparar
  const dayGap = (from, to) => Math.round((Date.UTC(to.y, to.m, to.d) - Date.UTC(from.y, from.m, from.d)) / 864e5);
  function fromISO(text) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || "");
    if (!match) return null;
    const date = { y: Number(match[1]), m: Number(match[2]) - 1, d: Number(match[3]) };
    return date.m >= 0 && date.m < 12 && date.d >= 1 && date.d <= daysInMonth(date.y, date.m) ? date : null;
  }

  // ---------- Claves ----------
  // La primera versión solo conocía 2027 y guardaba «mes-hábito-día». Ese formato se mantiene para
  // no perder nada; los demás años llevan el año delante: «2028_0-hábito-día».
  const LEGACY_YEAR = 2027;
  const monthKey = (y, m) => (y === LEGACY_YEAR ? String(m) : `${y}_${m}`);
  const checkKey = (date, id) => `${monthKey(date.y, date.m)}-${id}-${date.d}`;
  const dayKey = date => `${monthKey(date.y, date.m)}-${date.d}`;
  function buildDate(year, month, day) {
    const date = { y: year ? Number(year) : LEGACY_YEAR, m: Number(month), d: Number(day) };
    return date.m < 12 && date.d >= 1 && date.d <= daysInMonth(date.y, date.m) ? date : null;
  }
  function parseCheckKey(key) {
    const match = /^(?:(\d{4})_)?(\d{1,2})-(\d+)-(\d{1,2})$/.exec(key);
    const date = match && buildDate(match[1], match[2], match[4]);
    return date ? { ...date, id: Number(match[3]) } : null;
  }
  function parseDayKey(key) {
    const match = /^(?:(\d{4})_)?(\d{1,2})-(\d{1,2})$/.exec(key);
    return match ? buildDate(match[1], match[2], match[3]) : null;
  }

  // ---------- Estado ----------
  const emptyState = () => ({ version: 5, habits: [], checks: {}, amounts: {}, moods: {}, notes: {}, skips: {}, plans: {} });
  const isObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  // Identificador único aunque dos dispositivos creen un hábito a la vez sin conexión.
  const newHabitId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);

  function clamp(value, min, max, fallback) {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n >= min ? Math.min(max, n) : fallback;
  }
  function normalizeHabit(raw, index) {
    if (!isObject(raw) || !String(raw.name || "").trim()) return null;
    const id = Number(raw.id);
    const freq = FREQUENCIES[raw.freq] ? raw.freq : "daily";
    let days = Array.isArray(raw.days) ? [...new Set(raw.days.map(Number))].filter(n => Number.isInteger(n) && n >= 0 && n < 7).sort() : [];
    if (freq === "weekly") days = [days.length ? days[0] : 0];
    else if (freq !== "custom") days = [];
    else if (!days.length) days = [0];
    const goal = Math.round(Number(raw.goal));
    return {
      id: Number.isSafeInteger(id) && id > 0 ? id : newHabitId() + index,
      name: String(raw.name).trim().slice(0, 60),
      cat: String(raw.cat || "Salud").slice(0, 40),
      goal: Number.isFinite(goal) && goal >= 1 ? Math.min(31, goal) : 22,
      freq,
      days,
      times: freq === "times" ? clamp(raw.times, 1, 7, 3) : 0,
      target: clamp(raw.target, 1, 9999, 1),
      unit: String(raw.unit || "").trim().slice(0, 20),
      moment: MOMENTS[raw.moment] ? raw.moment : "any",
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.time) ? raw.time : "",
      color: raw.color in COLORS ? raw.color : "",
      why: String(raw.why || "").trim().slice(0, 140),
      archived: fromISO(raw.archived) ? raw.archived : "",
      order: Number.isFinite(raw.order) ? raw.order : index
    };
  }

  // Retos y rutinas. Se guardan como texto para que la sincronización los compare igual que una nota.
  function normalizePlan(raw) {
    let plan = raw;
    if (typeof raw === "string") { try { plan = JSON.parse(raw); } catch { return null; } }
    if (!isObject(plan) || !/^p\d+$/.test(plan.id)) return null;
    const name = String(plan.name || "").trim().slice(0, 60);
    if (plan.type === "challenge") {
      const start = fromISO(plan.start), end = fromISO(plan.end), habit = Number(plan.habit);
      if (!start || !end || ordinal(end) < ordinal(start) || !Number.isSafeInteger(habit)) return null;
      return { id: plan.id, type: "challenge", name, habit, target: clamp(plan.target, 1, 3660, 1), start: plan.start, end: plan.end };
    }
    if (plan.type === "routine") {
      const steps = (Array.isArray(plan.steps) ? plan.steps : []).filter(s => isObject(s) && Number.isSafeInteger(Number(s.habit)))
        .slice(0, 20).map(s => ({ habit: Number(s.habit), min: clamp(s.min, 1, 180, 5) }));
      return name && steps.length ? { id: plan.id, type: "routine", name, steps } : null;
    }
    return null;
  }
  const listPlans = (state, type) => Object.values(state.plans).map(normalizePlan).filter(p => p && p.type === type).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));

  function normalizeState(raw) {
    const source = isObject(raw) ? raw : {};
    const state = emptyState();
    const seen = new Set();
    (Array.isArray(source.habits) ? source.habits : []).forEach((item, index) => {
      const habit = normalizeHabit(item, index);
      if (!habit || seen.has(habit.id)) return;
      seen.add(habit.id);
      state.habits.push(habit);
    });
    state.habits.sort((a, b) => a.order - b.order || a.id - b.id);
    for (const [key, value] of Object.entries(isObject(source.checks) ? source.checks : {})) {
      if (value && parseCheckKey(key)) state.checks[key] = true;
    }
    for (const [key, value] of Object.entries(isObject(source.amounts) ? source.amounts : {})) {
      if (parseCheckKey(key) && Number(value) > 0) state.amounts[key] = Math.min(99999, Math.round(Number(value)));
    }
    for (const [key, value] of Object.entries(isObject(source.skips) ? source.skips : {})) {
      if (value && parseDayKey(key)) state.skips[key] = true;
    }
    for (const value of Object.values(isObject(source.plans) ? source.plans : {})) {
      const plan = normalizePlan(value);
      if (plan) state.plans[plan.id] = JSON.stringify(plan);
    }
    for (const [key, value] of Object.entries(isObject(source.moods) ? source.moods : {})) {
      const mood = Number(value);
      if (parseDayKey(key) && Number.isInteger(mood) && mood >= 1 && mood <= 5) state.moods[key] = mood;
    }
    for (const [key, value] of Object.entries(isObject(source.notes) ? source.notes : {})) {
      if (parseDayKey(key) && typeof value === "string" && value) state.notes[key] = value.slice(0, MAX_NOTE);
    }
    return state;
  }

  // ---------- Diferencias (para subir solo lo que cambia) ----------
  // Un parche es { sección: { clave: valor | null } }; null significa «borrar».
  function toMaps(state) {
    const habitsById = {};
    state.habits.forEach(habit => { habitsById[habit.id] = habit; });
    return { habitsById, checks: { ...state.checks }, amounts: { ...state.amounts }, moods: { ...state.moods }, notes: { ...state.notes }, skips: { ...state.skips }, plans: { ...state.plans } };
  }
  const fromMaps = maps => normalizeState({ ...maps, habits: Object.values(maps.habitsById || {}) });
  const isEmptyPatch = patch => SECTIONS.every(name => !patch || !patch[name] || !Object.keys(patch[name]).length);
  const FIELDS = ["id", "name", "cat", "goal", "freq", "days", "times", "target", "unit", "moment", "time", "color", "why", "archived", "order"];
  const habitText = h => JSON.stringify(FIELDS.map(field => h[field]));
  const equalValue = (a, b) => a === b || (isObject(a) && isObject(b) && habitText(a) === habitText(b));

  function diff(base, next) {
    const patch = {};
    for (const name of SECTIONS) {
      const from = base[name] || {}, to = next[name] || {}, changes = {};
      for (const key of Object.keys(to)) if (!equalValue(from[key], to[key])) changes[key] = to[key];
      for (const key of Object.keys(from)) if (!(key in to)) changes[key] = null;
      if (Object.keys(changes).length) patch[name] = changes;
    }
    return patch;
  }
  function applyPatch(maps, patch) {
    const next = {};
    for (const name of SECTIONS) {
      next[name] = { ...(maps[name] || {}) };
      for (const [key, value] of Object.entries((patch && patch[name]) || {})) {
        if (value === null) delete next[name][key]; else next[name][key] = value;
      }
    }
    return next;
  }
  function mergePatch(first, second) {
    const merged = {};
    for (const name of SECTIONS) {
      const section = { ...((first && first[name]) || {}), ...((second && second[name]) || {}) };
      if (Object.keys(section).length) merged[name] = section;
    }
    return merged;
  }
  // Quita de «pending» lo que ya se ha confirmado, salvo que haya cambiado mientras tanto.
  function subtractPatch(pending, sent) {
    const rest = {};
    for (const name of SECTIONS) {
      const section = {};
      for (const [key, value] of Object.entries((pending && pending[name]) || {})) {
        if (!(sent[name] && key in sent[name] && equalValue(sent[name][key], value))) section[key] = value;
      }
      if (Object.keys(section).length) rest[name] = section;
    }
    return rest;
  }
  // Parche que añade a «maps» lo que solo está en «other» (datos de una versión anterior). Nunca borra ni pisa.
  function additivePatch(maps, other) {
    const patch = { habitsById: {}, checks: {}, amounts: {}, moods: {}, notes: {}, skips: {}, plans: {} };
    const ids = {};
    for (const habit of other.habits) {
      const sameId = maps.habitsById[habit.id];
      const match = sameId && sameId.name === habit.name ? sameId : Object.values(maps.habitsById).find(h => h.name === habit.name);
      if (match) { ids[habit.id] = match.id; continue; }
      const id = sameId ? newHabitId() + Object.keys(patch.habitsById).length : habit.id;
      ids[habit.id] = id;
      patch.habitsById[id] = { ...habit, id };
    }
    for (const name of ["checks", "amounts"]) {
      for (const [key, value] of Object.entries(other[name])) {
        const parsed = parseCheckKey(key);
        if (!(parsed.id in ids)) continue;
        const target = checkKey(parsed, ids[parsed.id]);
        if (maps[name][target] == null) patch[name][target] = value;
      }
    }
    for (const name of ["moods", "notes", "skips"]) {
      for (const [key, value] of Object.entries(other[name])) if (maps[name][key] == null) patch[name][key] = value;
    }
    // El hábito puede tener otro identificador en la cuenta.
    for (const value of Object.values(other.plans)) {
      const plan = normalizePlan(value);
      if (!plan || maps.plans[plan.id]) continue;
      if (plan.type === "challenge") plan.habit = ids[plan.habit] || plan.habit;
      else plan.steps.forEach(step => { step.habit = ids[step.habit] || step.habit; });
      patch.plans[plan.id] = JSON.stringify(plan);
    }
    return mergePatch(patch, {});
  }

  // ---------- Hábitos ----------
  const isArchived = (habit, date) => Boolean(habit.archived) && toISO(date) >= habit.archived;
  function matchesDay(habit, date) {
    const weekday = weekdayOf(date.y, date.m, date.d);
    if (habit.freq === "weekdays") return weekday < 5;
    if (habit.freq === "weekly" || habit.freq === "custom") return habit.days.includes(weekday);
    return true;
  }
  const canMark = (habit, date) => !isArchived(habit, date) && matchesDay(habit, date);
  function weekCount(state, habit, date) {
    const monday = addDays(date, -weekdayOf(date.y, date.m, date.d));
    let count = 0;
    for (let i = 0; i < 7; i++) if (state.checks[checkKey(addDays(monday, i), habit.id)]) count++;
    return count;
  }
  // «Toca» ese día. Con «veces por semana» solo obliga cuando ya no sobran días para llegar.
  function isDue(habit, date, state) {
    if (!canMark(habit, date) || (state && state.skips[dayKey(date)])) return false;
    if (habit.freq !== "times") return true;
    if (!state) return false;
    const others = weekCount(state, habit, date) - (state.checks[checkKey(date, habit.id)] ? 1 : 0);
    const need = habit.times - others;
    return need > 0 && need >= 7 - weekdayOf(date.y, date.m, date.d);
  }
  const isChecked = (state, habit, date) => Boolean(state.checks[checkKey(date, habit.id)]);
  function frequencyLabel(habit) {
    if (habit.freq === "weekly") return `Cada ${WEEKDAYS[habit.days[0]]}`;
    if (habit.freq === "times") return `${habit.times} ${habit.times === 1 ? "vez" : "veces"} por semana`;
    if (habit.freq === "custom") return habit.days.map(d => WEEKDAYS_SHORT[d]).join(" · ");
    return FREQUENCIES[habit.freq];
  }
  function dueDaysInMonth(habit, y, m) {
    if (habit.freq === "times") return Math.round((habit.times * daysInMonth(y, m)) / 7);
    let count = 0;
    for (let d = 1; d <= daysInMonth(y, m); d++) if (matchesDay(habit, { y, m, d })) count++;
    return count;
  }

  // ---------- Estadísticas ----------
  const percent = (part, total) => (total ? Math.min(100, Math.round((part / total) * 100)) : 0);

  function dayStats(state, date) {
    let done = 0, due = 0;
    for (const habit of state.habits) {
      const checked = isChecked(state, habit, date);
      if (checked) done++;
      if (checked || isDue(habit, date, state)) due++;
    }
    return { done, due, pct: percent(done, due) };
  }

  function monthStats(state, y, m, now = today()) {
    const days = daysInMonth(y, m);
    const perDay = Array(days).fill(0);
    const categories = {};
    let checks = 0, met = 0, goals = 0;
    const first = { y, m, d: 1 };
    const habits = state.habits.filter(h => !isArchived(h, first)).map(habit => {
      let count = 0, possible = 0, elapsed = 0;
      for (let d = 1; d <= days; d++) {
        const date = { y, m, d };
        const checked = isChecked(state, habit, date);
        // Una marca hecha cuando la frecuencia era otra sigue contando y sigue visible.
        if (checked || (canMark(habit, date) && !state.skips[dayKey(date)])) {
          possible++;
          if (ordinal(date) < ordinal(now) || (checked && ordinal(date) === ordinal(now))) elapsed++;
        }
        if (checked) { count++; perDay[d - 1]++; }
      }
      const goal = Math.min(habit.goal, possible); // un mes entero de descanso no tiene meta
      const expected = possible ? (goal * elapsed) / possible : 0;
      // Lo que pasa de la meta no compensa a otros hábitos.
      const counted = Math.min(count, goal);
      checks += count; met += counted; goals += goal;
      const category = categories[habit.cat] || (categories[habit.cat] = { done: 0, goal: 0 });
      category.done += counted; category.goal += goal;
      return { ...habit, count, goal, pct: percent(count, goal), gap: expected - count };
    });
    return { y, m, days, habits, perDay, categories, checks, met, goals, pct: percent(met, goals) };
  }

  function markedDays(state, habitId = null) {
    const ids = new Set(state.habits.map(h => h.id));
    const days = new Map();
    for (const key of Object.keys(state.checks)) {
      const date = parseCheckKey(key);
      if (!date || !ids.has(date.id) || (habitId !== null && date.id !== habitId)) continue;
      days.set(ordinal(date), date);
    }
    return days;
  }

  // Racha: días seguidos con alguna marca. Cruza meses y años, los días de descanso no la rompen
  // y el día de referencia todavía sin marcar tampoco.
  function streaks(state, ref, habitId = null) {
    const habits = habitId === null ? state.habits : state.habits.filter(h => h.id === habitId);
    const marked = markedDays(state, habitId);
    if (!marked.size) return { current: 0, best: 0 };
    const keys = [...marked.keys()].sort((a, b) => a - b);
    const first = marked.get(keys[0]), last = keys[keys.length - 1];
    const rest = date => !habits.some(h => isDue(h, date, state));
    let best = 0, run = 0;
    for (let date = first; ordinal(date) <= last; date = addDays(date, 1)) {
      if (marked.has(ordinal(date))) best = Math.max(best, ++run);
      else if (!rest(date)) run = 0;
    }
    let current = 0;
    let date = marked.has(ordinal(ref)) ? ref : addDays(ref, -1);
    for (; ordinal(date) >= keys[0]; date = addDays(date, -1)) {
      if (marked.has(ordinal(date))) current++;
      else if (!rest(date)) break;
    }
    return { current, best };
  }

  function habitDetail(state, habit, now = today()) {
    const marked = markedDays(state, habit.id);
    const weekdays = Array(7).fill(0);
    marked.forEach(d => { weekdays[weekdayOf(d.y, d.m, d.d)]++; });
    const monday = addDays(now, -weekdayOf(now.y, now.m, now.d));
    const start = addDays(monday, -7 * 15);
    const weeks = Array.from({ length: 16 }, (_, w) => Array.from({ length: 7 }, (_, d) => {
      const date = addDays(start, w * 7 + d);
      return { ...date, checked: isChecked(state, habit, date), due: canMark(habit, date), future: ordinal(date) > ordinal(now) };
    }));
    const max = Math.max(...weekdays);
    return { total: marked.size, ...streaks(state, now, habit.id), weekdays, bestDay: max ? WEEKDAYS[weekdays.indexOf(max)] : null, weeks };
  }

  function totals(state) {
    const ids = new Set(state.habits.map(h => h.id));
    let checks = 0;
    for (const key of Object.keys(state.checks)) if (ids.has(parseCheckKey(key).id)) checks++;
    const xp = checks * XP_PER_CHECK;
    const level = Math.floor(xp / XP_PER_LEVEL) + 1;
    return { checks, xp, level, title: LEVELS[Math.min(level, LEVELS.length) - 1], levelPct: ((xp % XP_PER_LEVEL) / XP_PER_LEVEL) * 100 };
  }

  function moodStats(state, y, m) {
    const values = [];
    for (const [key, value] of Object.entries(state.moods)) {
      const date = parseDayKey(key);
      if (date.y === y && date.m === m) values.push({ ...date, value });
    }
    values.sort((a, b) => a.d - b.d);
    const average = list => (list.length ? list.reduce((sum, v) => sum + v.value, 0) / list.length : null);
    const active = [], idle = [];
    values.forEach(v => (dayStats(state, v).pct >= 50 ? active : idle).push(v));
    return { count: values.length, average: average(values), active: average(active), idle: average(idle), values };
  }

  function yearsWithData(state) {
    const years = new Set();
    Object.keys(state.checks).forEach(key => years.add(parseCheckKey(key).y));
    [...Object.keys(state.moods), ...Object.keys(state.notes), ...Object.keys(state.skips)].forEach(key => years.add(parseDayKey(key).y));
    return years;
  }

  function bestWeekday(stats) {
    const totalsByDay = Array(7).fill(0);
    stats.perDay.forEach((count, i) => { totalsByDay[weekdayOf(stats.y, stats.m, i + 1)] += count; });
    const max = Math.max(...totalsByDay);
    return max > 0 ? WEEKDAYS[totalsByDay.indexOf(max)] : null;
  }

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const decimal = n => n.toFixed(1).replace(".", ",");

  function insights(state, y, m, now = today()) {
    const stats = monthStats(state, y, m, now);
    if (!stats.habits.length) return [];
    if (!stats.checks) return [`Aún no hay marcas en ${MONTHS[m].toLowerCase()} de ${y}.`];
    const list = [`Cumplimiento de ${MONTHS[m].toLowerCase()}: ${stats.pct} % (${stats.met} de ${stats.goals} días de meta).`];
    const sorted = [...stats.habits].sort((a, b) => b.pct - a.pct);
    const best = sorted[0], behind = [...stats.habits].sort((a, b) => b.gap - a.gap)[0];
    if (best.pct > 0) list.push(`Tu hábito más sólido es «${best.name}», con un ${best.pct} %.`);
    if (behind.gap >= 1) list.push(`El que más atrasado va es «${behind.name}»: ${plural(Math.round(behind.gap), "día", "días")} por debajo del ritmo de su meta.`);
    else list.push("Vas al ritmo de tus metas en todos los hábitos.");
    const day = bestWeekday(stats);
    if (day) list.push(`El ${day} es tu día con más marcas del mes.`);
    const previous = addMonths(y, m, -1);
    const before = monthStats(state, previous.y, previous.m, now);
    if (before.checks) {
      const change = stats.pct - before.pct;
      list.push(change === 0 ? `Llevas el mismo cumplimiento que en todo ${MONTHS[previous.m].toLowerCase()}.`
        : `Llevas ${Math.abs(change)} puntos ${change > 0 ? "más" : "menos"} que en todo ${MONTHS[previous.m].toLowerCase()} (${before.pct} %).`);
    }
    const mood = moodStats(state, y, m);
    if (mood.count) list.push(`Ánimo medio: ${decimal(mood.average)} de 5 en ${plural(mood.count, "día registrado", "días registrados")}.`);
    return list;
  }

  // ---------- Coach sin conexión ----------
  const plain = text => String(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  function coachReply(state, question, now = today()) {
    if (!state.habits.some(h => !isArchived(h, now))) return "Todavía no tienes hábitos. Crea el primero en «Seguimiento» y vuelve a preguntarme: responderé con tus datos.";
    const q = plain(question);
    const stats = monthStats(state, now.y, now.m, now);
    const month = MONTHS[now.m].toLowerCase();
    const byGap = [...stats.habits].sort((a, b) => b.gap - a.gap || a.pct - b.pct);
    const named = stats.habits.filter(h => q.includes(plain(h.name))).sort((a, b) => b.name.length - a.name.length)[0];

    if (named) {
      const s = streaks(state, now, named.id);
      const left = Math.max(0, named.goal - named.count);
      return `«${named.name}» en ${month}:\n\n• ${named.count} de ${named.goal} días (${named.pct} %).\n• Racha actual: ${plural(s.current, "día", "días")}; la mejor: ${s.best}.\n• ${left ? `Te ${left === 1 ? "falta" : "faltan"} ${plural(left, "día", "días")} para la meta.` : "Meta del mes cumplida."}`;
    }
    if (/priori|manana|que hago|empiezo|enfoc/.test(q)) {
      const tomorrow = addDays(now, 1);
      const due = byGap.filter(h => isDue(h, tomorrow, state) || h.freq === "times");
      if (!due.length) return "Mañana no te toca ningún hábito. Aprovecha para descansar.";
      const first = due[0];
      return `Mañana, ${WEEKDAYS[weekdayOf(tomorrow.y, tomorrow.m, tomorrow.d)]}, empieza por «${first.name}».\n\n${first.gap >= 1 ? `Va ${plural(Math.round(first.gap), "día", "días")} por debajo del ritmo de su meta` : "Va al ritmo de su meta, y así lo mantienes"} (${first.count}/${first.goal}).${due.length > 1 ? `\n\nDespués: ${due.slice(1, 4).map(h => `«${h.name}»`).join(", ")}.` : ""}`;
    }
    if (/plan|semana|organiz/.test(q)) {
      const lines = [];
      for (let i = 1; i <= 7; i++) {
        const date = addDays(now, i);
        const due = byGap.filter(h => isDue(h, date, state));
        lines.push(`• ${WEEKDAYS[weekdayOf(date.y, date.m, date.d)]} ${date.d}: ${due.length ? due.map(h => h.name).join(", ") : "descanso"}`);
      }
      return `Tu plan para los próximos 7 días, con lo más atrasado primero:\n\n${lines.join("\n")}\n\nSi un día vas justo de tiempo, haz solo el primero de la lista.`;
    }
    if (/animo|energia|humor|siento|mood/.test(q)) {
      const mood = moodStats(state, now.y, now.m);
      if (!mood.count) return `Aún no has registrado tu ánimo en ${month}. Márcalo en «Hoy» y podré compararlo con tus hábitos.`;
      let text = `Ánimo de ${month}: ${decimal(mood.average)} de 5 de media, en ${plural(mood.count, "día", "días")}.`;
      if (mood.active !== null && mood.idle !== null) {
        text += `\n\n• Días con al menos la mitad de los hábitos hechos: ${decimal(mood.active)}.\n• Resto de días: ${decimal(mood.idle)}.`;
        if (mood.count < 10) text += "\n\nSon pocos días, así que tómalo como una pista.";
      }
      return text;
    }
    if (/racha|seguid|constan/.test(q)) {
      const all = streaks(state, now);
      const top = stats.habits.map(h => ({ name: h.name, ...streaks(state, now, h.id) })).sort((a, b) => b.current - a.current || b.best - a.best).slice(0, 5);
      return `Racha general: ${plural(all.current, "día", "días")} (la mejor: ${all.best}).\n\n${top.map(h => `• ${h.name}: ${h.current} ahora, ${h.best} la mejor`).join("\n")}`;
    }
    if (/fall|peor|cuest|cost|atras|mejorar|flojo/.test(q)) {
      const late = byGap.filter(h => h.gap >= 1).slice(0, 3);
      if (!late.length) return "No llevas ningún hábito atrasado respecto a su meta.";
      return `Lo que más te está costando en ${month}:\n\n${late.map(h => `• ${h.name}: ${h.count}/${h.goal}, ${plural(Math.round(h.gap), "día", "días")} por debajo del ritmo`).join("\n")}\n\nPrueba a poner «${late[0].name}» justo después de algo que ya haces a diario, o baja su meta si no era realista.`;
    }
    if (/diagnos|mes|resumen|como voy|que tal|analiz|mejor/.test(q)) {
      const all = streaks(state, now);
      return `Diagnóstico de ${month}:\n\n${insights(state, now.y, now.m, now).map(t => `• ${t}`).join("\n")}\n• Racha actual: ${plural(all.current, "día", "días")} (la mejor: ${all.best}).`;
    }
    return "Sin conexión a una IA solo sé responder sobre tus datos. Puedes preguntarme por:\n\n• el diagnóstico del mes\n• la prioridad para mañana\n• un plan para la semana\n• tus rachas\n• lo que más te cuesta\n• tu ánimo\n• un hábito concreto, por su nombre";
  }

  // ---------- CSV (punto y coma: Excel en español lo abre ya en columnas) ----------
  function csvCell(value) {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; // evita que Excel lo ejecute como fórmula
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }
  const csv = rows => "\uFEFF" + rows.map(row => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
  function dailyCsv(state, y, m) {
    const rows = [["Fecha", ...state.habits.map(h => h.name), "Ánimo", "Nota"]];
    for (let d = 1; d <= daysInMonth(y, m); d++) {
      const date = { y, m, d };
      rows.push([toISO(date), ...state.habits.map(h => state.amounts[checkKey(date, h.id)] || (isChecked(state, h, date) ? "Sí" : isDue(h, date, state) ? "No" : "")), state.moods[dayKey(date)] || "", state.notes[dayKey(date)] || ""]);
    }
    return csv(rows);
  }
  function summaryCsv(state, y, m) {
    return csv([["Hábito", "Categoría", "Frecuencia", "Meta", "Completados", "Porcentaje"],
      ...monthStats(state, y, m).habits.map(h => [h.name, h.cat, frequencyLabel(h), h.goal, h.count, `${h.pct}%`])]);
  }

  // ---------- Recordatorios: un calendario que avisa aunque la app esté cerrada ----------
  function reminders(state, now = today()) {
    const text = value => String(value).replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");
    const fold = line => line.replace(/(.{60})(?=.)/gu, "$1\r\n ");
    const codes = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//HabitFlow//ES", "CALSCALE:GREGORIAN"];
    for (const habit of state.habits.filter(h => h.time && !isArchived(h, now))) {
      let start = now;
      while (!matchesDay(habit, start)) start = addDays(start, 1);
      const [hour, minute] = habit.time.split(":");
      const byDay = habit.freq === "weekdays" ? codes.slice(0, 5) : habit.days.map(d => codes[d]);
      lines.push("BEGIN:VEVENT", `UID:habitflow-${habit.id}@habitflow`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`,
        `DTSTART:${toISO(start).replace(/-/g, "")}T${hour}${minute}00`, "DURATION:PT15M",
        byDay.length ? `RRULE:FREQ=WEEKLY;BYDAY=${byDay.join(",")}` : "RRULE:FREQ=DAILY",
        `SUMMARY:${text(habit.name)}`, ...(habit.why ? [`DESCRIPTION:${text(habit.why)}`] : []), "TRANSP:TRANSPARENT",
        "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${text(habit.name)}`, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT");
    }
    return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
  }

  // ---------- Retos e informe ----------
  function challengeStatus(state, plan, now = today()) {
    const habit = state.habits.find(h => h.id === plan.habit) || null;
    const start = fromISO(plan.start), end = fromISO(plan.end);
    let done = 0, open = 0;
    if (habit) for (let d = start; ordinal(d) <= ordinal(end); d = addDays(d, 1)) {
      if (isChecked(state, habit, d)) done++;
      else if (ordinal(d) >= ordinal(now) && canMark(habit, d) && !state.skips[dayKey(d)]) open++;
    }
    const left = Math.max(0, plan.target - done);
    const status = !habit ? "missing" : !left ? "done" : ordinal(now) > ordinal(end) ? "ended" : ordinal(now) < ordinal(start) ? "future" : left > open ? "late" : "active";
    return { habit, done, left, open, status, pct: percent(done, plan.target), toStart: dayGap(now, start) };
  }

  // Resumen de una semana o un mes. El periodo en curso se compara con los mismos días del anterior.
  function report(state, kind, ref, now = today()) {
    const start = kind === "week" ? addDays(ref, -weekdayOf(ref.y, ref.m, ref.d)) : { y: ref.y, m: ref.m, d: 1 };
    const length = kind === "week" ? 7 : daysInMonth(ref.y, ref.m);
    const end = addDays(start, length - 1);
    const before = kind === "week" ? addDays(start, -7) : { ...addMonths(ref.y, ref.m, -1), d: 1 };
    const elapsed = Math.max(0, Math.min(length, dayGap(start, now) + 1));
    const beforeLength = kind === "week" ? elapsed : elapsed === length ? daysInMonth(before.y, before.m) : Math.min(elapsed, daysInMonth(before.y, before.m));
    const measure = (from, count) => {
      const rows = new Map(state.habits.map(h => [h.id, { habit: h, done: 0, due: 0 }]));
      let done = 0, due = 0, mood = 0, moods = 0, full = 0;
      const days = [];
      for (let i = 0; i < count; i++) {
        const date = addDays(from, i), current = ordinal(date) === ordinal(now);
        let dayDone = 0, dayDue = 0;
        for (const habit of state.habits) {
          const checked = isChecked(state, habit, date);
          if (!checked && (current || !isDue(habit, date, state))) continue; // hoy aún se puede hacer
          const row = rows.get(habit.id);
          row.due++; dayDue++;
          if (checked) { row.done++; dayDone++; }
        }
        done += dayDone; due += dayDue;
        if (dayDue && dayDone === dayDue && !current) full++;
        const value = state.moods[dayKey(date)];
        if (value) { mood += value; moods++; }
        days.push({ date, done: dayDone, due: dayDue, pct: percent(dayDone, dayDue) });
      }
      return { rows, days, done, due, full, pct: percent(done, due), mood: moods ? mood / moods : 0 };
    };
    const current = measure(start, elapsed), previous = measure(before, beforeLength);
    const habits = [...current.rows.values()].filter(r => r.due).map(r => {
      const old = previous.rows.get(r.habit.id), pct = percent(r.done, r.due);
      return { ...r, pct, change: old.due ? pct - percent(old.done, old.due) : null };
    }).sort((a, b) => b.pct - a.pct || b.done - a.done);
    return { kind, start, end, length, elapsed, days: current.days, done: current.done, due: current.due, full: current.full, pct: current.pct, mood: current.mood, change: previous.due && current.due ? current.pct - previous.pct : null, habits };
  }

  const api = {
    dayGap, normalizePlan, listPlans, challengeStatus, report,
    MONTHS, WEEKDAYS, WEEKDAYS_SHORT, CATEGORIES, FREQUENCIES, MOMENTS, COLORS, MAX_NOTE, XP_PER_CHECK,
    daysInMonth, weekdayOf, today, addDays, addMonths, toISO, fromISO, ordinal, monthKey, checkKey, dayKey, parseCheckKey, parseDayKey,
    emptyState, normalizeState, newHabitId, toMaps, fromMaps, diff, applyPatch, mergePatch, subtractPatch, additivePatch, isEmptyPatch,
    isDue, canMark, isArchived, weekCount, habitDetail, reminders, isChecked, frequencyLabel, dueDaysInMonth, dayStats, monthStats, streaks, totals, moodStats, yearsWithData, insights, coachReply, dailyCsv, summaryCsv, plural
  };
  root.HabitFlowCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
