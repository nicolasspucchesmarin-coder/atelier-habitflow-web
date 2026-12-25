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
  const XP_PER_CHECK = 25;
  const XP_PER_LEVEL = 500;
  // Rangos del perfil: a partir de qué nivel empieza cada uno.
  const TIERS = [[1, "Bronce"], [10, "Plata"], [20, "Oro"], [35, "Platino"], [55, "Diamante"]];
  // Reglas de las competiciones. Si cambias «maxPlayers» o «minHabits», cámbialos también en firestore.rules.
  const DUEL = {
    minPlayers: 2, maxPlayers: 10, minHabits: 3, joinDays: 1,
    // bonus: puntos por cada día perfecto seguido, desde el segundo
    kinds: { week: { days: 7, label: "Una semana", bonus: 2, factor: 1 }, month: { days: 30, label: "Un mes", bonus: 1, factor: 3 } },
    xp: { win: 150, draw: 120, second: 100, third: 75, played: 50 }, minPct: 50 // sin ganar, suma quien cumple al menos esto
  };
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
    if (!isObject(plan) || !/^(p\d+|d[A-HJ-NP-Z2-9]{6})$/.test(plan.id)) return null;
    const name = String(plan.name || "").trim().slice(0, 60);
    if (plan.type === "challenge") {
      const start = fromISO(plan.start), end = fromISO(plan.end), habit = Number(plan.habit);
      if (!start || !end || ordinal(end) < ordinal(start) || !Number.isSafeInteger(habit)) return null;
      return { id: plan.id, type: "challenge", name, habit, target: clamp(plan.target, 1, 3660, 1), start: plan.start, end: plan.end };
    }
    // Competición: los hábitos quedan copiados tal como estaban al entrar.
    if (plan.type === "duel") {
      const habits = (Array.isArray(plan.habits) ? plan.habits : []).map(normalizeDuelHabit).filter(Boolean).slice(0, 100);
      if (!DUEL.kinds[plan.kind] || !fromISO(plan.start) || !habits.length) return null;
      const r = isObject(plan.result) && DUEL.xp[plan.result.outcome] ? plan.result : null;
      const table = r && Array.isArray(r.table) ? r.table.filter(isObject).slice(0, DUEL.maxPlayers).map(p => ({ id: String(p.id || "").slice(0, 128), name: String(p.name || "").slice(0, 40), points: clamp(p.points, 0, 999, 0), place: clamp(p.place, 1, 99, 1) })) : [];
      return {
        id: plan.id, type: "duel", kind: plan.kind, start: plan.start, habits,
        result: r && { outcome: r.outcome, place: clamp(r.place, 1, 99, 1), pct: clamp(r.pct, 0, 100, 0), points: clamp(r.points, 0, 999, 0), table }
      };
    }
    if (plan.type === "routine") {
      const steps = (Array.isArray(plan.steps) ? plan.steps : []).filter(s => isObject(s) && Number.isSafeInteger(Number(s.habit)))
        .slice(0, 20).map(s => ({ habit: Number(s.habit), min: clamp(s.min, 1, 180, 5) }));
      return name && steps.length ? { id: plan.id, type: "routine", name, steps } : null;
    }
    return null;
  }
  function normalizeDuelHabit(raw) {
    const id = isObject(raw) ? Number(raw.id) : NaN;
    if (!Number.isSafeInteger(id) || !FREQUENCIES[raw.freq]) return null;
    return { id, freq: raw.freq, days: (Array.isArray(raw.days) ? raw.days : []).map(Number).filter(n => n >= 0 && n < 7), times: clamp(raw.times, 0, 7, 0) };
  }
  const planOrder = p => (p.type === "duel" ? dayGap({ y: 2000, m: 0, d: 1 }, fromISO(p.start)) : Number(p.id.slice(1)));
  const listPlans = (state, type) => Object.values(state.plans).map(normalizePlan).filter(p => p && p.type === type).sort((a, b) => planOrder(a) - planOrder(b));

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
      else if (plan.type === "routine") plan.steps.forEach(step => { step.habit = ids[step.habit] || step.habit; });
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

  function tierOf(level) {
    const index = TIERS.filter(([from]) => level >= from).length - 1, next = TIERS[index + 1];
    return { title: TIERS[index][1], tier: index, nextTier: next ? { title: next[1], level: next[0] } : null };
  }
  function totals(state) {
    const ids = new Set(state.habits.map(h => h.id));
    let checks = 0;
    for (const key of Object.keys(state.checks)) if (ids.has(parseCheckKey(key).id)) checks++;
    const xp = checks * XP_PER_CHECK + listPlans(state, "duel").reduce((sum, d) => sum + duelXp(d), 0);
    const level = Math.floor(xp / XP_PER_LEVEL) + 1;
    return { checks, xp, level, ...tierOf(level), toNext: XP_PER_LEVEL - (xp % XP_PER_LEVEL), levelPct: ((xp % XP_PER_LEVEL) / XP_PER_LEVEL) * 100 };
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

  // ---------- Tu año ----------
  function yearSummary(state, year, now = today()) {
    const end = now.y === year ? now : { y: year, m: 11, d: 31 }, checks = {}, names = new Map(state.habits.map(h => [h.id, h]));
    const months = Array(12).fill(0), days = new Set(), perHabit = new Map(), perWeekday = Array.from({ length: 7 }, () => ({ done: 0, due: 0 }));
    for (const key of Object.keys(state.checks)) {
      const date = parseCheckKey(key);
      if (!date || date.y !== year || !names.has(date.id) || ordinal(date) > ordinal(end)) continue;
      checks[key] = true; months[date.m]++; days.add(ordinal(date)); perHabit.set(date.id, (perHabit.get(date.id) || 0) + 1);
    }
    let perfect = 0;
    const first = Math.min(...days); // se cuenta desde la primera marca del año
    for (let date = { y: year, m: 0, d: 1 }; days.size && ordinal(date) <= ordinal(end); date = addDays(date, 1)) {
      if (ordinal(date) < first) continue;
      const stats = dayStats(state, date), slot = perWeekday[weekdayOf(date.y, date.m, date.d)];
      if (ordinal(date) !== ordinal(now)) { slot.done += stats.done; slot.due += stats.due; }
      if (stats.due && stats.pct === 100) perfect++;
    }
    const top = [...perHabit].sort((a, b) => b[1] - a[1])[0], rates = perWeekday.map(w => percent(w.done, w.due)), best = Math.max(...rates);
    const duels = listPlans(state, "duel").filter(d => d.result && fromISO(d.start).y === year), count = list => duels.filter(d => list.includes(d.result.outcome)).length;
    return {
      year, total: months.reduce((a, b) => a + b, 0), days: days.size, perfect, months, bestMonth: months.indexOf(Math.max(...months)),
      habit: top ? { name: names.get(top[0]).name, count: top[1] } : null, streak: streaks({ ...state, checks }, end).best,
      weekday: best > 0 ? { index: rates.indexOf(best), pct: best } : null, duels: duels.length, wins: count(["win"]), podiums: count(["win", "draw", "second", "third"])
    };
  }

  // ---------- Competiciones ----------
  const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin I, O, 0 ni 1, que se confunden
  function newDuelCode() {
    const random = new Uint32Array(6);
    root.crypto.getRandomValues(random);
    return Array.from(random, n => CODE_LETTERS[n % CODE_LETTERS.length]).join("");
  }
  const cleanCode = text => String(text || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(-6);
  const utc = (date, days) => Date.UTC(date.y, date.m, date.d + days);
  // Se puede entrar hasta un día después de empezar. El resultado se cierra un día después de acabar,
  // para que dé tiempo a apuntar lo de la última noche y a que suba lo hecho sin conexión.
  function duelDates(kind, start) {
    const length = DUEL.kinds[kind].days;
    return { kind, start: toISO(start), end: toISO(addDays(start, length - 1)), length, joinUntil: utc(start, DUEL.joinDays + 1), closeAt: utc(start, length + 1) };
  }
  // Los datos de la nube los escriben otras personas: solo se usan si cuadran.
  function validDuel(duel) {
    if (!isObject(duel) || !DUEL.kinds[duel.kind] || !fromISO(duel.start) || !Array.isArray(duel.members) || !isObject(duel.players)) return false;
    const dates = duelDates(duel.kind, fromISO(duel.start));
    return Object.keys(dates).every(key => duel[key] === dates[key]) && duel.members.every(id => {
      const p = duel.players[id];
      return isObject(p) && typeof p.name === "string" && Number.isSafeInteger(p.level) && p.level > 0 && [p.base, p.need, p.done].every(Array.isArray);
    });
  }
  const duelHabits = (state, now) => state.habits.filter(h => !isArchived(h, now)).map(normalizeDuelHabit);

  // Lo que ve el rival: cuántos hábitos tocaban y cuántos se hicieron cada día, nunca cuáles.
  //   base: lo que toca cada día según los hábitos copiados al entrar
  //   need / done: lo que tocaba de verdad y lo hecho, hasta hoy
  function duelTally(state, plan, now = today()) {
    const start = fromISO(plan.start), length = DUEL.kinds[plan.kind].days;
    const blank = { checks: {}, skips: {} }, base = [], need = [], done = [];
    // Solo descuenta un día de descanso por cada siete: si no, bastaría con descansar siempre.
    const rests = {};
    for (let i = 0, left = Math.floor(length / 7); i < length && left; i++) {
      const key = dayKey(addDays(start, i));
      if (state.skips[key]) { rests[key] = true; left--; }
    }
    const view = { checks: state.checks, skips: rests };
    for (let i = 0; i < length; i++) {
      const date = addDays(start, i);
      base.push(plan.habits.filter(h => isDue(h, date, blank)).length);
      if (ordinal(date) > ordinal(now)) continue;
      let due = 0, made = 0;
      for (const habit of plan.habits) {
        const checked = canMark(habit, date) && isChecked(state, habit, date) && !(habit.freq === "times" && extraMark(state, habit, date));
        if (checked) made++;
        if (checked || isDue(habit, date, view)) due++;
      }
      need.push(due); done.push(made);
    }
    return { base, need, done };
  }
  // Con «3 veces por semana», la cuarta marca de la semana no puntúa.
  function extraMark(state, habit, date) {
    let count = 0;
    for (let i = weekdayOf(date.y, date.m, date.d); i >= 0; i--) if (isChecked(state, habit, addDays(date, -i))) count++;
    return count > habit.times;
  }
  // Puntuación a día de hoy: porcentaje cumplido más puntos por encadenar días perfectos.
  // Los días que un jugador no ha abierto la app cuentan como no hechos.
  function duelScore(player, duel, now = today()) {
    const todayIndex = dayGap(fromISO(duel.start), now), step = DUEL.kinds[duel.kind].bonus;
    let done = 0, due = 0, full = 0, run = 0, bonus = 0;
    const days = [];
    for (let i = 0; i < Math.min(duel.length, todayIndex + 1); i++) {
      const made = clamp(player.done[i], 0, 100, 0), asked = Math.max(made, clamp(i < player.need.length ? player.need[i] : player.base[i], 0, 100, 0));
      done += made;
      due += i === todayIndex ? made : asked; // hoy todavía se puede hacer
      if (asked && made === asked) { full++; run++; if (run > 1) bonus += step; }
      else if (asked && i !== todayIndex) run = 0; // un día sin nada que hacer ni suma ni corta
      days.push(asked ? percent(made, asked) : null);
    }
    const pct = percent(done, due);
    return { done, due, full, run, pct, bonus, points: pct + bonus, days };
  }
  // Para la carrera: cuánto lleva hecho del total de la competición.
  //   path: por dónde iba al acabar cada día; pace: por dónde iría sin haber fallado nada
  function duelProgress(player, duel, now = today()) {
    const todayIndex = dayGap(fromISO(duel.start), now), made = [], asked = [];
    for (let i = 0; i < duel.length; i++) {
      made.push(i > todayIndex ? 0 : clamp(player.done[i], 0, 100, 0));
      asked.push(Math.max(made[i], clamp(i < player.need.length ? player.need[i] : player.base[i], 0, 100, 0)));
    }
    const sum = (list, to) => list.slice(0, Math.max(0, to)).reduce((a, b) => a + b, 0), total = sum(asked, duel.length), done = sum(made, duel.length);
    return { done, total, pct: percent(done, total), pace: percent(sum(asked, todayIndex + 1), total), path: made.slice(0, Math.max(0, todayIndex + 1)).map((_, i) => percent(sum(made, i + 1), total)) };
  }
  // Cuántos hábitos más hacen falta hoy para adelantar a quien va justo delante.
  //   gain: puntos con el día entero hecho; k: hábitos que bastan, o 0 si hoy no se llega
  function duelNeed(view) {
    const { me, players, duel, now } = view, i = dayGap(fromISO(duel.start), now);
    const left = Math.max(0, clamp(me.need[i], 0, 100, 0) - clamp(me.done[i], 0, 100, 0));
    const ahead = players.filter(p => p.place < me.place).pop() || null;
    const after = k => duelScore({ ...me, done: me.done.map((n, d) => (d === i ? n + k : n)) }, duel, now);
    let k = 0;
    for (let n = 1; ahead && n <= left && !k; n++) if (compareScores(after(n), ahead.score) < 0) k = n;
    return { left, ahead, k, points: after(left).points };
  }
  // Más puntos; si empatan, más días perfectos.
  const compareScores = (a, b) => b.points - a.points || b.full - a.full;
  function duelView(duel, uid, now = today(), clock = Date.now()) {
    const players = duel.members.map(id => ({ id, me: id === uid, ...duel.players[id], score: duelScore(duel.players[id], duel, now) })).sort((a, b) => compareScores(a.score, b.score) || b.me - a.me);
    players.forEach(p => { p.place = 1 + players.filter(q => compareScores(q.score, p.score) < 0).length; });
    const me = players.find(p => p.me), group = players.length >= DUEL.minPlayers;
    const toStart = dayGap(now, fromISO(duel.start)), toEnd = dayGap(now, fromISO(duel.end)), canJoin = clock < duel.joinUntil;
    const status = !group ? (canJoin ? "waiting" : "expired") : clock >= duel.closeAt ? "final" : toStart > 0 ? "soon" : toEnd >= 0 ? "live" : "closing";
    return { duel, now, players, me, status, toStart, toEnd, canJoin: canJoin && players.length < duel.max };
  }
  function duelResult(view) {
    const { me, players } = view, last = me.place === players[players.length - 1].place;
    const outcome = me.place === 1 ? (players.filter(p => p.place === 1).length > 1 ? "draw" : "win") : last || me.place > 3 ? "played" : me.place === 2 ? "second" : "third";
    return { outcome, place: me.place, pct: me.score.pct, points: me.score.points, table: players.map(p => ({ id: p.id, name: p.name, points: p.score.points, place: p.place })) };
  }
  function duelXp(plan) {
    const r = plan.result;
    return !r || (!["win", "draw"].includes(r.outcome) && r.pct < DUEL.minPct) ? 0 : DUEL.xp[r.outcome] * DUEL.kinds[plan.kind].factor;
  }
  function duelRecord(state, uid = "") {
    const finished = listPlans(state, "duel").filter(d => d.result), rivals = new Map();
    let run = 0, bestRun = 0, wins = 0, podiums = 0;
    finished.forEach(({ result: r }) => {
      if (r.outcome === "win") wins++;
      if (["win", "draw", "second", "third"].includes(r.outcome)) podiums++;
      run = r.outcome === "win" ? run + 1 : 0;
      bestRun = Math.max(bestRun, run);
      r.table.filter(p => p.id !== uid).forEach(p => {
        const row = rivals.get(p.id) || { ahead: 0, behind: 0 };
        row.name = p.name;
        if (r.place < p.place) row.ahead++; else if (r.place > p.place) row.behind++;
        rivals.set(p.id, row);
      });
    });
    return { finished, wins, podiums, bestRun, rivals: [...rivals.values()].sort((a, b) => b.ahead + b.behind - a.ahead - a.behind) };
  }

  // ---------- Trofeos ----------
  // El último dato es el metal: 0 bronce, 1 plata, 2 oro, 3 platino, 4 diamante.
  function trophies(state, now = today()) {
    const checks = totals(state).checks, streak = streaks(state, now).best, record = duelRecord(state);
    let full = 0, run = 0, bestRun = 0, last = null;
    [...markedDays(state).values()].sort((a, b) => ordinal(a) - ordinal(b)).forEach(date => {
      if (dayStats(state, date).pct !== 100) { run = 0; last = null; return; }
      full++;
      run = last && dayGap(last, date) === 1 ? run + 1 : 1;
      bestRun = Math.max(bestRun, run); last = date;
    });
    const kept = listPlans(state, "challenge").filter(p => challengeStatus(state, p, now).status === "done").length;
    const months = record.finished.filter(d => d.kind === "month" && d.result.outcome === "win").length;
    return [
      ["paso", "Primer paso", "Marca tu primer hábito", checks, 1, 0], ["cien", "Centenario", "Llega a 100 marcas", checks, 100, 1], ["mil", "Millar", "Llega a 1000 marcas", checks, 1000, 3],
      ["racha7", "Siete seguidos", "7 días de racha", streak, 7, 0], ["racha30", "Mes en racha", "30 días de racha", streak, 30, 2], ["racha100", "Cien días", "100 días de racha", streak, 100, 4],
      ["dia", "Día perfecto", "Completa todo un día", full, 1, 0], ["semana", "Semana perfecta", "7 días perfectos seguidos", bestRun, 7, 2], ["dia50", "Cincuenta perfectos", "50 días perfectos", full, 50, 3],
      ["reto", "Palabra cumplida", "Consigue un reto personal", kept, 1, 1],
      ["duelo", "En la pista", "Termina una competición", record.finished.length, 1, 0], ["podio", "Podio", "Queda entre los tres primeros", record.podiums, 1, 1], ["gana", "Primera victoria", "Gana una competición", record.wins, 1, 2],
      ["racha3", "Tres de tres", "Gana 3 competiciones seguidas", record.bestRun, 3, 3], ["mes", "Campeón del mes", "Gana una competición de un mes", months, 1, 4]
    ].map(([id, name, text, value, goal, metal]) => ({ id, name, text, value: Math.min(value, goal), goal, metal, earned: value >= goal }));
  }

  const api = {
    yearSummary, DUEL, newDuelCode, cleanCode, duelDates, duelHabits, duelTally, duelScore, duelView, duelProgress, duelNeed, validDuel, duelResult, duelXp, tierOf, TIERS, METAL_NAMES: TIERS.map(t => t[1]), duelRecord, trophies,
    dayGap, normalizePlan, listPlans, challengeStatus, report,
    MONTHS, WEEKDAYS, WEEKDAYS_SHORT, CATEGORIES, FREQUENCIES, MOMENTS, COLORS, MAX_NOTE, XP_PER_CHECK,
    daysInMonth, weekdayOf, today, addDays, addMonths, toISO, fromISO, ordinal, monthKey, checkKey, dayKey, parseCheckKey, parseDayKey,
    emptyState, normalizeState, newHabitId, toMaps, fromMaps, diff, applyPatch, mergePatch, subtractPatch, additivePatch, isEmptyPatch,
    isDue, canMark, isArchived, weekCount, habitDetail, reminders, isChecked, frequencyLabel, dueDaysInMonth, dayStats, monthStats, streaks, totals, moodStats, yearsWithData, insights, coachReply, dailyCsv, summaryCsv, plural
  };
  root.HabitFlowCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
