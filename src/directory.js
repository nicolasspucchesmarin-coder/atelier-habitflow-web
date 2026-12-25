/* Ficha mínima de cada cuenta para la página del creador (admin.html): nombre, nivel, número de hábitos,
   fecha de alta y última visita. Nunca lleva el correo, los hábitos, las notas ni el ánimo. */
(function () {
  "use strict";
  const C = window.HabitFlowCore, Sync = window.HabitFlowSync, FB = window.firebase;
  if (!Sync || !Sync.enabled) return;
  const WAIT = 4000, REPEAT = 10 * 60 * 1000; // deja que lleguen los datos de la nube; renueva la visita cada 10 minutos
  const ref = uid => FB.firestore().collection("directory").doc(uid);
  let latest = null, timer = 0, last = { key: "", at: 0 }, closed = false;

  function send() {
    timer = 0;
    const user = window.HabitFlowApp.user(), account = FB.auth().currentUser;
    if (closed || !user || user.guest || !account || account.uid !== user.uid) return;
    const card = {
      name: (user.name || "Sin nombre").slice(0, 40), level: C.totals(latest.state).level,
      habits: latest.state.habits.filter(h => !C.isArchived(h, latest.now)).length,
      createdAt: Date.parse(account.metadata.creationTime) || 0
    };
    const key = user.uid + JSON.stringify(card);
    if (key === last.key && Date.now() - last.at < REPEAT) return;
    last = { key, at: Date.now() };
    ref(user.uid).set({ ...card, seenAt: FB.firestore.FieldValue.serverTimestamp() }).catch(() => {}); // sin las reglas nuevas, la app sigue igual
  }
  document.addEventListener("habitflow:render", ({ detail }) => {
    latest = detail;
    if (!timer && !closed) timer = setTimeout(send, WAIT);
  });
  window.HabitFlowDirectory = {
    // Al borrar la cuenta.
    async forget(uid) {
      closed = true;
      try { await ref(uid).delete(); } catch (error) { if (error.code !== "permission-denied") { closed = false; throw error; } }
    }
  };
})();
