/* «Tu año en HabitFlow»: un resumen a pantalla completa que avanza solo y acaba en una imagen para compartir. */
(function () {
  "use strict";
  const C = window.HabitFlowCore, Race = window.HabitFlowRace, { esc } = window.HabitFlowUI, $ = id => document.getElementById(id);
  const calm = matchMedia("(prefers-reduced-motion: reduce)"), STEP = 6500, MIN = 10;
  const number = n => n.toLocaleString("es-ES");
  let latest = null, slides = [], index = 0, timer = 0, paused = false, data = null;

  // En enero todavía se mira el año que acaba de terminar.
  const yearNow = () => (latest.now.m === 0 ? latest.now.y - 1 : latest.now.y);
  const inSeason = () => (latest.now.m === 11 && latest.now.d >= 10) || latest.now.m === 0;

  const entry = document.createElement("button");
  entry.type = "button"; entry.className = "year-banner"; entry.hidden = true;
  document.querySelector("#view-today .page-header").before(entry);
  const link = document.createElement("button");
  link.type = "button"; link.className = "btn-secondary"; link.id = "yearOpen"; link.textContent = "Ver tu año";
  $("printReport").before(link);

  const box = document.createElement("dialog");
  box.className = "year"; box.setAttribute("aria-label", "Tu año en HabitFlow");
  box.innerHTML = `<div class="year-top"><div class="year-bars" aria-hidden="true"></div><button type="button" class="year-pause" aria-pressed="false">Pausar</button><button type="button" class="year-close" aria-label="Cerrar">×</button></div><div class="year-stage" aria-live="polite"></div><button type="button" class="year-prev" aria-label="Anterior"></button><button type="button" class="year-next" aria-label="Siguiente"></button>`;
  document.body.append(box);
  const stage = box.querySelector(".year-stage"), bars = box.querySelector(".year-bars"), pauseBtn = box.querySelector(".year-pause");

  const me = () => ({ ...window.HabitFlowArena.myself(), name: "" });
  const big = n => `<b class="year-big" data-count="${n}">${number(n)}</b>`;
  function build() {
    const { state, now } = latest, y = data, level = C.totals(state), got = C.trophies(state, now).filter(t => t.earned).length, open = now.y === y.year;
    const max = Math.max(...y.months), month = C.MONTHS[y.bestMonth].toLowerCase();
    return [
      `<div class="s-open">${Race.runner(Race.look(me()))}<h2>Tu ${y.year}</h2><p>${open ? "Esto es lo que llevas hecho este año." : "Esto es lo que has hecho este año."}</p></div>`,
      `<p>Has cumplido</p>${big(y.total)}<h2>${y.total === 1 ? "hábito" : "hábitos"}</h2><p>repartidos en ${C.plural(y.days, "día", "días")}.</p>`,
      y.habit && `<p>Tu hábito estrella</p><h2 class="year-name">${esc(y.habit.name)}</h2><p>Lo hiciste ${C.plural(y.habit.count, "vez", "veces")}.</p>`,
      y.streak > 1 && `<div class="s-streak">${Race.runner(Race.look(me()), "run fire")}</div>${big(y.streak)}<h2>días seguidos</h2><p>Tu mejor racha del año.</p>`,
      `<p>Tu mejor mes fue</p><h2 class="year-name">${month}</h2><ol class="year-months">${y.months.map((n, i) => `<li class="${i === y.bestMonth ? "best" : ""}" style="--h:${max ? (n / max) * 100 : 0}%;--i:${i}"><i></i><span>${C.MONTHS[i][0]}</span></li>`).join("")}</ol><p>${C.plural(y.months[y.bestMonth], "hábito cumplido", "hábitos cumplidos")} en ${month}.</p>`,
      y.weekday && `<p>Tu día fuerte es el</p><h2 class="year-name">${C.WEEKDAYS[y.weekday.index]}</h2><p>Cumples el ${y.weekday.pct} % de lo que toca.${y.perfect ? ` En total sumas ${C.plural(y.perfect, "día perfecto", "días perfectos")}.` : ""}</p>`,
      y.duels && `<div class="s-streak">${Race.runner(Race.look(me()), y.podiums ? "win" : "run")}</div>${big(y.duels)}<h2>${y.duels === 1 ? "carrera" : "carreras"}</h2><p>${y.wins ? `Ganaste ${y.wins}` : "Las corriste hasta el final"}${y.podiums > y.wins ? ` y subiste al podio ${C.plural(y.podiums, "vez", "veces")}` : ""}.</p>`,
      `<p>${open ? "Ahora mismo eres" : "Hoy eres"}</p>${window.HabitFlowArena.medal(level.tier, level.level, "duel", "crest")}<h2>${level.title}, nivel ${level.level}</h2><p>${C.plural(got, "trofeo", "trofeos")} en tu perfil.</p>`,
      `<div class="s-share"><canvas id="yearCanvas" width="1080" height="1920" role="img" aria-label="Imagen con tu resumen del año"></canvas><div><h2>Llévatelo</h2><label class="year-check"><input type="checkbox" id="yearHabit" checked /> Mostrar mi hábito estrella</label><button type="button" class="btn-primary" id="yearSave">${navigator.canShare ? "Compartir la imagen" : "Guardar la imagen"}</button><button type="button" class="btn-link" id="yearAgain">Verlo otra vez</button><p id="yearMessage" role="status"></p></div></div>`
    ].filter(Boolean);
  }
  function count(el) {
    const target = Number(el.dataset.count), began = performance.now();
    if (calm.matches) return;
    const frame = t => { const k = Math.min(1, (t - began) / 1300); el.textContent = number(Math.round(target * (1 - (1 - k) ** 3))); if (k < 1 && el.isConnected) requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  }
  function show(i) {
    clearTimeout(timer);
    index = Math.max(0, Math.min(i, slides.length - 1));
    const last = index === slides.length - 1;
    box.dataset.tone = index % 3;
    stage.innerHTML = `<div class="year-slide${last ? " last" : ""}">${slides[index]}</div>`;
    stage.querySelectorAll("[data-count]").forEach(count);
    [...bars.children].forEach((b, k) => { b.className = k < index ? "done" : k === index ? "now" : ""; });
    box.querySelector(".year-next").hidden = last; box.querySelector(".year-prev").hidden = !index; pauseBtn.hidden = last || calm.matches;
    if (last) paint(); else go();
  }
  function go() { clearTimeout(timer); box.classList.toggle("paused", paused); if (!paused && !calm.matches) timer = setTimeout(() => show(index + 1), STEP); }
  function pause(value) {
    paused = value; pauseBtn.textContent = paused ? "Seguir" : "Pausar"; pauseBtn.setAttribute("aria-pressed", String(paused));
    if (index < slides.length - 1) go();
  }
  function start() {
    data = C.yearSummary(latest.state, yearNow(), latest.now);
    if (data.total < MIN) { window.HabitFlowApp.toast(`Todavía hay poco que contar: con ${MIN} hábitos cumplidos podrás ver tu año.`); return; }
    slides = build(); bars.innerHTML = slides.map(() => "<i></i>").join("");
    if (!box.open) box.showModal();
    pause(false); show(0);
  }

  // ---------- Imagen ----------
  async function paint() {
    const canvas = $("yearCanvas"), g = canvas.getContext("2d"), y = data, level = C.totals(latest.state), withHabit = $("yearHabit").checked && y.habit;
    try { await Promise.all([document.fonts.load("400 100px 'Bodoni Moda'"), document.fonts.load("400 40px 'Jost'")]); } catch {}
    if (!canvas.isConnected) return;
    const serif = px => `400 ${px}px 'Bodoni Moda', Didot, serif`, sans = px => `400 ${px}px 'Jost', Futura, sans-serif`;
    const text = (value, x, top, font, color, width = 900) => { g.font = font; g.fillStyle = color; let line = value; while (g.measureText(line).width > width && line.length > 2) line = `${line.replace(/…$/, "").slice(0, -1)}…`; g.fillText(line, x, top); };
    const hill = (color, points) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, points[0]); for (let i = 1; i < points.length; i += 2) g.quadraticCurveTo((1080 / (points.length - 1)) * i, points[i], (1080 / (points.length - 1)) * (i + 1), points[i + 1]); g.lineTo(1080, 1920); g.lineTo(0, 1920); g.fill(); };
    const sky = g.createLinearGradient(0, 0, 0, 1920);
    sky.addColorStop(0, "#4C0B21"); sky.addColorStop(1, "#8E3A55"); g.fillStyle = sky; g.fillRect(0, 0, 1080, 1920);
    g.fillStyle = "#E9A48E"; g.beginPath(); g.arc(820, 1420, 120, 0, 7); g.fill();
    hill("#7A2B46", [1500, 1380, 1480, 1580, 1440]); hill("#5C1A33", [1640, 1560, 1660, 1720, 1610]); hill("#35081A", [1790, 1750, 1790, 1810, 1780]);
    g.textBaseline = "alphabetic";
    text("HabitFlow", 90, 170, serif(54), "#F3DDE3");
    text(`Mi ${y.year}`, 84, 400, serif(210), "#FFFFFF");
    const facts = [[number(y.total), y.total === 1 ? "hábito cumplido" : "hábitos cumplidos"], [number(y.streak), y.streak === 1 ? "día de racha" : "días de racha"], [number(y.perfect), y.perfect === 1 ? "día perfecto" : "días perfectos"]];
    if (y.duels) facts.push([number(y.podiums), y.podiums === 1 ? "podio" : "podios"]);
    facts.forEach(([n, label], i) => { const x = 90 + (i % 2) * 470, top = 640 + Math.floor(i / 2) * 260; text(n, x, top, serif(150), "#FFFFFF", 430); text(label, x, top + 58, sans(40), "#F3DDE3", 430); });
    let top = 1150;
    if (withHabit) { text("Mi hábito estrella", 90, top, sans(40), "#F3DDE3"); text(y.habit.name, 90, top + 82, serif(76), "#FFFFFF"); top += 170; }
    text(`${level.title}, nivel ${level.level}`, 90, top + 20, sans(44), "#F3DDE3");
    // El personaje, sobre la última colina.
    const svg = new DOMParser().parseFromString(Race.runner(Race.look(me()), "win"), "text/html").querySelector("svg"), css = [...document.styleSheets].find(s => (s.href || "").endsWith("race.css"));
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg"); svg.setAttribute("width", "360"); svg.setAttribute("height", "372"); svg.setAttribute("style", "--kit:#FFFFFF;--pearl:#6B1230;--ground:#5C1A33");
    svg.setAttribute("class", "athlete win");
    let rules = ""; try { rules = [...css.cssRules].filter(r => r.selectorText && !/kit-/.test(r.selectorText)).map(r => r.cssText).join(""); } catch {}
    svg.insertAdjacentHTML("afterbegin", `<style>${rules.replace(/</g, "")}*{animation:none!important}</style>`);
    const image = new Image();
    image.onload = () => { if (canvas.isConnected) g.drawImage(image, 90, 1432, 360, 372); };
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  }
  async function save() {
    const blob = await new Promise(resolve => $("yearCanvas").toBlob(resolve, "image/png")), file = new File([blob], `mi-${data.year}-en-habitflow.png`, { type: "image/png" });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
      const a = document.createElement("a"), url = URL.createObjectURL(blob);
      a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      $("yearMessage").textContent = "Imagen guardada en tus descargas.";
    } catch (error) { if (error.name !== "AbortError") $("yearMessage").textContent = "No se ha podido compartir. Haz una captura de la imagen."; }
  }

  entry.addEventListener("click", start); link.addEventListener("click", start);
  box.querySelector(".year-close").addEventListener("click", () => box.close());
  box.querySelector(".year-prev").addEventListener("click", () => show(index - 1));
  box.querySelector(".year-next").addEventListener("click", () => show(index + 1));
  pauseBtn.addEventListener("click", () => pause(!paused));
  box.addEventListener("close", () => { clearTimeout(timer); stage.innerHTML = ""; });
  box.addEventListener("keydown", e => { if (e.key === "ArrowRight") show(index + 1); else if (e.key === "ArrowLeft") show(index - 1); });
  stage.addEventListener("click", e => { if (e.target.id === "yearAgain") { pause(false); show(0); } else if (e.target.id === "yearSave") save(); });
  stage.addEventListener("change", e => { if (e.target.id === "yearHabit") paint(); });
  document.addEventListener("habitflow:render", ({ detail }) => {
    latest = detail;
    if (detail.view !== "today") return;
    entry.hidden = !inSeason() || C.yearSummary(detail.state, yearNow(), detail.now).total < MIN;
    entry.innerHTML = `<strong>Tu ${yearNow()} en HabitFlow</strong><span>Tu mejor racha, tu hábito estrella y más</span><b>Ver mi año</b>`;
  });
})();
