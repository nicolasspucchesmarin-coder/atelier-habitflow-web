/* Competiciones en Firestore: duels/{código}. Quien tiene el código puede entrar.
   Cada jugador escribe solo su parte (players.{uid}); lo controlan las reglas de firestore.rules. */
(function () {
  "use strict";
  const Sync = window.HabitFlowSync, FB = window.firebase;
  if (!Sync || !Sync.enabled) return;
  const failure = code => Object.assign(new Error(code), { code });
  const ref = code => FB.firestore().collection("duels").doc(code);
  const mine = uid => FB.firestore().collection("duels").where("members", "array-contains", uid);

  window.HabitFlowDuels = {
    // «live» indica si los datos vienen del servidor: los resultados solo se cierran con datos frescos.
    watch(uid, onChange, onError) {
      return mine(uid).onSnapshot({ includeMetadataChanges: true }, snapshot => {
        onChange(snapshot.docs.map(doc => ({ ...doc.data(), code: doc.id })), !snapshot.metadata.fromCache, !snapshot.metadata.hasPendingWrites);
      }, onError);
    },
    async peek(code) {
      const doc = await ref(code).get({ source: "server" });
      if (!doc.exists) throw failure("duel/missing");
      return { ...doc.data(), code };
    },
    create: (code, uid, dates, max, player) => ref(code).set({ ...dates, owner: uid, max, members: [uid], players: { [uid]: player } }),
    join: (code, uid, player) => FB.firestore().runTransaction(async tx => {
      const doc = await tx.get(ref(code));
      if (!doc.exists) throw failure("duel/missing");
      const duel = doc.data();
      if (duel.members.includes(uid)) throw failure("duel/already");
      if (duel.members.length >= duel.max) throw failure("duel/full");
      tx.update(ref(code), { members: [...duel.members, uid], [`players.${uid}`]: player });
    }),
    update: (code, uid, player) => ref(code).update({ [`players.${uid}`]: player }),
    rematch: (code, next) => ref(code).update({ rematch: next }),
    remove: code => ref(code).delete(),
    // Al borrar la cuenta: fuera las competiciones sin rival, y sin nombre las demás.
    async forget(uid) {
      let docs;
      try { docs = (await mine(uid).get({ source: "server" })).docs; } catch (error) {
        if (error.code === "permission-denied") return; // las reglas de las competiciones no están publicadas
        throw error;
      }
      await Promise.all(docs.map(doc => (doc.data().members.length === 1 ? doc.ref.delete() : doc.ref.update({ [`players.${uid}.name`]: "Cuenta eliminada" }))));
    }
  };
})();
