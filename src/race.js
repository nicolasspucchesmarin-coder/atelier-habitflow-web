/* La carrera: cada persona corre sobre su propia barra, que es lo que lleva hecho del total de la competición. */
(function () {
  "use strict";
  const C = window.HabitFlowCore, esc = window.HabitFlowUI.esc;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const KITS = ["Carmesí", "Azul", "Naranja", "Verde", "Violeta", "Turquesa", "Fucsia", "Mostaza"];
  // Accesorios: se desbloquean con cada rango del perfil.
  const EXTRAS = [["Pañuelo", 1], ["Cinta", 10], ["Capa", 20], ["Laurel", 35], ["Corona", 55]];
  // Peinados en silueta, alrededor de la cabeza (centro 80, 22).
  const STYLES = [
    ``,
    `<path class="flow" d="M72 16C62 9 52 13 46 22c8-3 13 0 16 5 5-2 9-5 10-11z"/>`,
    `<circle cx="69" cy="10" r="5"/>`,
    `<path d="M70 24c-6-3-6-11 0-13 1-6 9-8 13-5 6-1 9 4 7 8z"/>`,
    `<path d="M69 21c0-8 6-12 12-12 5 0 9 3 10 7l8 2c-2 2-5 2-8 2z"/>`,
    `<path class="flow" d="M71 13c-9 4-12 14-9 25 3-3 7-3 10-6z"/>`
  ];
  const DRAW = [
    `<path class="pearl flow" d="M71 36C60 31 51 39 38 33c6 8 17 12 33 7z"/>`,
    `<path class="pearl-line" d="M70.5 18.5L89 16"/><path class="pearl flow" d="M71 17c-6-1-10 2-16 0 4 5 9 6 16 3z"/>`,
    `<path class="pearl cape" d="M68 38C52 40 40 56 24 66c12 4 26 2 36 6 2-12 6-22 12-32z"/>`,
    `<g class="laurel">${[[70, 25, 160], [69, 18, 195], [73, 12, 230], [80, 9.5, 265], [87, 11, 300]].map(([x, y, a]) => `<path d="M0 0q4-3.5 8 0q-4 3.5-8 0z" transform="translate(${x} ${y}) rotate(${a})"/>`).join("")}</g>`,
    `<path class="crown" d="M71 13l-1-10 5 5 4-7 4 7 5-5 0 10z"/>`
  ];
  const hash = text => Array.from(String(text)).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  const unlocked = (extra, level) => level >= EXTRAS[extra][1];
  // Aspecto: peinado, color y accesorio, como «102». Sin elegir, sale del identificador.
  function look(player) {
    const own = /^[0-5][0-7][0-4]$/.test(player.look || "") ? Array.from(player.look, Number) : null, n = hash(player.id);
    const parts = own || [n % 6, player.me ? 0 : 1 + ((n >>> 3) % 7), 0];
    return unlocked(parts[2], player.level || 1) ? parts : [parts[0], parts[1], 0];
  }
  // Un color por persona: primero el tuyo, luego los elegidos y después los demás, sin repetir mientras queden.
  function dress(players) {
    const used = new Set(), result = {}, turn = p => (p.me ? 0 : p.look ? 1 : 2);
    [...players].sort((a, b) => turn(a) - turn(b) || (a.id < b.id ? -1 : 1)).forEach(p => {
      const parts = look(p);
      for (let i = 0; i < KITS.length && used.has(parts[1]); i++) parts[1] = (parts[1] + 1) % KITS.length;
      used.add(parts[1]);
      result[p.id] = encode(parts);
    });
    return players.map(p => ({ ...p, look: result[p.id] }));
  }
  const encode = parts => parts.join("");

  const flames = `<g class="flames"><path d="M48 119c-9 2-17-1-24-7 6 0 8-2 10-6 3 4 7 5 12 4z"/><path class="core" d="M49 119c-6 1-11-1-15-4 4 0 6-1 8-3 2 2 4 3 7 2z"/></g>`;
  const leg = side => `<g class="thigh ${side}"><path class="limb wide" d="M56 70V93"/><g class="shin"><path class="limb" d="M56 93V116"/><path class="shoe" d="M55 118.5H65"/>${flames}</g></g>`;
  const arm = side => `<g class="upper ${side}"><path class="limb thin" d="M67 41V57"/><g class="fore"><path class="limb thin" d="M67 57V72"/></g></g>`;
  function runner(parts, mood = "run") {
    const [style, kit, extra] = parts;
    return `<svg class="athlete ${mood} kit-${kit}" viewBox="0 0 120 124" aria-hidden="true"><ellipse class="shade" cx="58" cy="122" rx="20" ry="2"/><g class="body"><g class="tilt">${arm("far")}</g>${leg("far")}<g class="tilt">${extra === 2 ? DRAW[2] : ""}</g>${leg("near")}<g class="tilt"><path class="trunk" d="M62 36q8-4 12 2 1 7-3 16l-7 16q-3 5-9 4-6-2-5-8l5-18q2-9 7-12z"/><path class="pearl-line sash" d="M64 39L54 70"/><g class="head"><path class="limb thin" d="M72 38L76 30"/><ellipse class="skull" cx="80" cy="21" rx="8.5" ry="10"/><path class="skull" d="M86 18l4.5 5-4 1.5z"/><g class="hair">${STYLES[style]}</g>${extra === 2 ? "" : DRAW[extra]}</g>${arm("near")}</g></g></svg>`;
  }

  // ---------- Paisaje ----------
  const cypress = (x, y, s) => `<path d="M${x} ${y}c${-7 * s} ${-16 * s} ${-5 * s} ${-40 * s} 0 ${-58 * s}c${5 * s} ${18 * s} ${7 * s} ${42 * s} 0 ${58 * s}z"/>`;
  const pine = (x, y, s) => `<path d="M${x - 1.5 * s} ${y}v${-34 * s}h${3 * s}v${34 * s}z"/><path d="M${x - 24 * s} ${y - 32 * s}q${6 * s} ${-20 * s} ${24 * s} ${-20 * s}t${24 * s} ${20 * s}q${-24 * s} ${6 * s} ${-48 * s} 0z"/>`;
  const ROWS = {
    week: [
      "M0 130C90 80 170 92 260 128S430 70 540 96 700 150 790 120 910 180 1000 130V300H0z",
      "M0 180C110 150 190 166 300 176S470 120 600 146 800 200 880 180 940 212 1000 180V300H0z"
    ],
    month: [
      "M0 170L90 92l46 38 84-96 70 78 44-34 96 92 90-70 60 44 90-124 78 92 48-36 104 88 60-46L1000 170V300H0z",
      "M0 195C120 150 210 186 330 168S520 140 650 170 880 240 1000 195V300H0z"
    ]
  };
  function scenery(kind) {
    const trees = kind === "week" ? [[70, 212, 1], [96, 214, 0.7], [390, 200, 0.9], [640, 178, 0.8], [664, 180, 1.1], [905, 206, 0.9]].map(t => cypress(...t)).join("") + pine(250, 214, 1) + pine(790, 206, 1.15) : [[60, 214, 0.7], [84, 214, 1], [300, 200, 0.8], [560, 190, 0.7], [580, 192, 1], [860, 214, 1.1]].map(t => cypress(...t)).join("");
    const strip = (cls, inner) => `<svg class="layer ${cls}" viewBox="0 0 2000 260" preserveAspectRatio="xMidYMax slice"><g>${inner}</g><g transform="translate(1000)">${inner}</g></svg>`;
    return `<div class="scenery" aria-hidden="true"><i class="sun"></i>
      <svg class="birds" viewBox="0 0 120 40"><path d="M4 20q7-8 12 0q6-8 12 0M44 9q6-7 10 0q5-7 10 0M76 26q5-6 9 0q4-6 9 0"/></svg>
      ${strip("far", `<path d="${ROWS[kind][0]}"/>`)}${strip("mid", `<path d="${ROWS[kind][1]}"/>`)}${strip("near", `<path d="M0 214q250-16 500 0t500 0v60H0z"/>${trees}`)}</div>`;
  }
  const hour = new Date().getHours(), time = hour < 7 || hour >= 21 ? "night" : hour < 10 ? "dawn" : hour >= 18 ? "dusk" : "day";
  // ---------- Carrera ----------
  const seen = {}; // por dónde iba cada persona la última vez que se dibujó
  const over = view => view.status === "closing" || view.status === "final";
  function mood(p, view) {
    const { days, run } = p.score, at = days.length - 1;
    if (over(view)) return p.place === 1 ? "win" : "stand";
    if (!p.progress.done || (at >= 2 && !days[at] && days[at - 1] === 0)) return "stand"; // parado en la salida o sin marcar desde anteayer
    return run > 1 ? "run fire" : "run";
  }
  function note(p, view, type) {
    if (over(view)) return p.place === 1 ? "Primer puesto" : "";
    if (type === "stand") return p.progress.done ? "Se ha parado a descansar" : "En la salida";
    if (p.score.days[p.score.days.length - 1] === 100) return p.score.run > 1 ? `Hoy ya ha cumplido, y van ${p.score.run} días perfectos` : "Hoy ya ha cumplido";
    return p.score.run > 1 ? `${p.score.run} días perfectos seguidos` : "";
  }
  function lane(p, view, passed) {
    const type = mood(p, view), g = p.progress, known = seen[view.duel.code] || {}, from = p.id in known ? known[p.id] : 0;
    return `<li class="lane kit-${look(p)[1]}${p.me ? " me" : ""}${passed.includes(p.id) ? " passed" : ""}" data-runner="${esc(p.id)}" data-to="${g.pct}" style="--x:${from}">
      <div class="track"><div class="fill"></div><i class="ticks" style="--n:${view.duel.length}"></i>${over(view) ? "" : `<i class="pace" style="left:${g.pace}%"></i>`}<div class="who">${runner(look(p), type)}</div></div>
      <p class="lane-text"><span><i class="place-mark${p.place <= 3 ? ` p${p.place}` : ""}">${p.place}</i><strong>${esc(p.name)}</strong>${p.me ? "<em>tú</em>" : ""}<small>${note(p, view, type)}</small></span><span class="lane-num"><b>${g.pct} %</b> del total<small>${C.plural(p.score.points, "punto", "puntos")}</small></span></p></li>`;
  }
  const arch = `<div class="arch" aria-hidden="true"><b>META</b></div>`;
  // Con «only», una versión pequeña, sin paisaje y solo con esas personas.
  function html(view, passed = [], only = null) {
    const n = view.players.length, players = dress(view.players).filter(p => !only || only.includes(p.id)).map(p => ({ ...p, progress: C.duelProgress(p, view.duel, view.now) }));
    const last = view.toEnd <= 0 && !only;
    return `<div class="race n-${only ? "many small" : n <= 2 ? "two" : n <= 5 ? "some" : "many"} ${time}${last ? " last" : ""}" data-race="${view.duel.code}">${only ? "" : scenery(view.duel.kind)}<div class="race-day" hidden></div>
      <ol class="lanes">${players.map(p => lane(p, view, passed)).join("")}</ol>${last ? arch : ""}</div>`;
  }
  // Lleva a cada persona desde donde estaba hasta donde está.
  function start(root) {
    root.querySelectorAll("[data-race]").forEach(race => {
      const memory = (seen[race.dataset.race] = seen[race.dataset.race] || {});
      // La primera vez salen desde el principio; después, el avance es inmediato.
      race.style.setProperty("--step", Object.keys(memory).length ? "350ms" : "1600ms");
      race.getBoundingClientRect();
      race.querySelectorAll("[data-runner]").forEach(el => { el.style.setProperty("--x", el.dataset.to); memory[el.dataset.runner] = Number(el.dataset.to); });
    });
  }
  // Repite la carrera día a día.
  let replaying = 0;
  function replay(race, view) {
    const label = race.querySelector(".race-day"), first = C.fromISO(view.duel.start), steps = view.players[0].score.days.length, speed = Math.max(180, Math.min(900, 7000 / steps)), run = ++replaying;
    const lanes = [...race.querySelectorAll("[data-runner]")].map(el => ({ el, path: C.duelProgress(view.players.find(p => p.id === el.dataset.runner), view.duel, view.now).path }));
    race.classList.add("replay"); race.style.setProperty("--step", `${speed}ms`); label.hidden = false;
    const set = i => { const d = C.addDays(first, i); label.textContent = i < 0 ? "Salida" : `Día ${i + 1}, ${d.d} de ${C.MONTHS[d.m].toLowerCase()}`; lanes.forEach(({ el, path }) => el.style.setProperty("--x", i < 0 ? 0 : path[i])); };
    set(-1);
    return new Promise(resolve => {
      let i = 0;
      const tick = () => {
        if (run !== replaying || !race.isConnected) { resolve(); return; }
        if (i < steps) { set(i++); setTimeout(tick, speed); return; }
        race.classList.remove("replay"); race.style.setProperty("--step", "350ms"); label.hidden = true; resolve();
      };
      setTimeout(tick, 700);
    });
  }
  // Podio con los personajes: sube del tercero al primero.
  function podium(view) {
    const top = dress(view.players).slice(0, 3), order = top.length === 3 ? [top[1], top[0], top[2]] : top;
    return `<ol class="podium cast">${order.map(p => `<li class="step-${Math.min(p.place, 3)}">${runner(look(p), p.place === 1 ? "win" : "stand")}<div><b>${p.place}</b><strong>${esc(p.name)}</strong>${p.me ? "<em>tú</em>" : ""}<span>${C.plural(p.score.points, "punto", "puntos")}</span></div></li>`).join("")}</ol>`;
  }
  function confetti(box) {
    if (calm.matches || !box) return;
    const colors = ["#D3123F", "#FFCB2E", "#1D5BF0", "#0B9A5B", "#E5237F"], layer = document.createElement("div");
    layer.className = "confetti"; layer.setAttribute("aria-hidden", "true");
    layer.innerHTML = Array.from({ length: 70 }, (_, i) => `<i style="left:${Math.random() * 100}%;background:${colors[i % 5]};--r:${Math.round(Math.random() * 900 - 450)}deg;--s:${Math.round(Math.random() * 120 - 60)}px;animation-delay:${(Math.random() * 1.2).toFixed(2)}s;animation-duration:${(2.4 + Math.random() * 1.8).toFixed(2)}s"></i>`).join("");
    box.append(layer); setTimeout(() => layer.remove(), 5600);
  }
  // Sin competición: tu personaje corre y falta alguien al lado.
  const idle = (me, other) => `<div class="race idle ${time}">${scenery("week")}<div class="idle-track"><div class="idle-me">${runner(look(me))}<b>${esc(me.name)}</b></div><div class="idle-ghost${other.id ? " known" : ""}">${runner(other.id ? look(other) : [0, 4, 0])}<b>${esc(other.name)}</b></div></div></div>`;
  window.HabitFlowRace = { html, start, replay, podium, confetti, idle, runner, look, encode, unlocked, STYLES: STYLES.length, KITS, EXTRAS };
})();
