// KI-Tisch – kleine Tischhilfen für dnd5e + Midi-QOL + Monk's TokenBar (Foundry 13/14).
// 1. Dialoge öffnen mittig.
// 2. Würfel-Anfragen von Monk's TokenBar (Rettungswürfe, Proben) erscheinen beim Spieler als Popup.
// 3. Der DC einer solchen Anfrage wird an den Wurf weitergegeben (Midi weiß dann "misslungen", z.B. für Psi-Bolstered Knack).
// 4. Wurfwaffen: außerhalb der Nahkampf-Reichweite automatisch "geworfen", sonst Nahkampf – kein Auswahlfenster.
// 5. Zauberflächen (Midi/dnd5e) werden als Umriss statt als volle Fläche gezeichnet.
// 6. BG3-HUD bekommt einmal pro Browser eine Startgröße.
const ID = "ki-tisch";

Hooks.once("init", () => {
  game.settings.register(ID, "flaechenUmriss", {
    name: "Zauberflächen als Umriss",
    hint: "Neue Flächen von Zaubern (Spirit Guardians, Moonbeam …) schraffiert statt voll gefüllt zeichnen, damit Überlagerungen lesbar bleiben.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(ID, "wurfPopup", {
    name: "Würfel-Anfragen als Popup",
    hint: "Spieler bekommen Anfragen von Monk's TokenBar zusätzlich als Fenster in der Bildschirmmitte.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(ID, "hudScale", {
    name: "BG3-Leiste: Startgröße (%)",
    hint: "Wird einmal pro Browser gesetzt (Auto Scale aus). Danach kann jeder selbst nachstellen. 0 = nichts setzen.",
    scope: "world", config: true, type: Number, default: 100
  });
  game.settings.register(ID, "hudScaleDone", {scope: "client", config: false, type: Number, default: 0});
});

/* ---------- 1. Dialoge mittig ---------- */
const isDialog = app => /Dialog|RollConfiguration|Prompt/i.test(app?.constructor?.name ?? "");
function center(app, el) {
  requestAnimationFrame(() => {
    const r = el?.getBoundingClientRect?.();
    if (!r?.width) return;
    app.setPosition({left: Math.max(0, (window.innerWidth - r.width) / 2), top: Math.max(0, (window.innerHeight - r.height) / 2)});
  });
}
Hooks.on("renderApplicationV2", (app, el, ctx, opts) => { if (opts?.isFirstRender && isDialog(app)) center(app, el); });
Hooks.on("renderApplication", (app, html) => {
  if (app._kiCentered || !isDialog(app)) return;
  app._kiCentered = true;
  center(app, html?.[0] ?? html);
});

/* ---------- 2./3. Monk's-Anfragen als Popup, DC weiterreichen ---------- */
let pendingDC = null; // {actorId, dc, until}
function setPending(msg, msgtoken) {
  const dc = Number(msg.getFlag("monks-tokenbar", "dc"));
  const actor = fromUuidSync(msgtoken.uuid)?.actor ?? game.actors.get(msgtoken.actorid);
  pendingDC = Number.isFinite(dc) && dc > 0 && actor ? {actorId: actor.id, dc, until: Date.now() + 15000} : null;
}
function applyDC(config) {
  if (!pendingDC || Date.now() > pendingDC.until || config?.subject?.id !== pendingDC.actorId) return;
  config.target ??= pendingDC.dc;
}
for (const h of ["dnd5e.preRollSkill", "dnd5e.preRollToolCheck", "dnd5e.preRollAbilityCheck", "dnd5e.preRollSavingThrow"]) Hooks.on(h, applyDC);

// Klick direkt auf eine Zeile in der Monk's-Chatkarte: DC ebenfalls merken
document.addEventListener("click", ev => {
  const row = ev.target?.closest?.("[data-message-id] li.item[data-item-id]");
  if (!row) return;
  const msg = game.messages.get(row.closest("[data-message-id]").dataset.messageId);
  const t = msg?.getFlag("monks-tokenbar", "token" + row.dataset.itemId);
  if (t) setPending(msg, t);
}, true);

const open = new Map(); // "msgId.tokenId" -> DialogV2
const fmtName = f => f.name ?? (f.requests ?? []).map(r => r.name).join(" / ");

Hooks.on("createChatMessage", msg => {
  if (game.user.isGM || !game.settings.get(ID, "wurfPopup")) return;
  const f = msg.flags?.["monks-tokenbar"];
  if (f?.what !== "savingthrow") return;
  for (const [k, t] of Object.entries(f)) {
    if (!k.startsWith("token") || !t?.uuid || t.roll !== undefined) continue;
    const actor = fromUuidSync(t.uuid)?.actor ?? game.actors.get(t.actorid);
    if (!actor?.isOwner) continue;
    showRollPopup(msg, t, actor, f);
  }
});

function showRollPopup(msg, t, actor, f) {
  const key = msg.id + "." + t.id;
  const auto = t.keys?.advantage ? "Vorteil" : t.keys?.disadvantage ? "Nachteil" : null;
  const dc = f.showdc && f.dc ? ` – <b>DC ${f.dc}</b>` : "";
  const content = `<div style="display:flex;gap:12px;align-items:center">
      <img src="${t.icon}" width="64" height="64" style="border:none">
      <div><div style="font-size:1.3em"><b>${fmtName(f)}</b>${dc}</div>
      <div>${t.name ?? actor.name}${auto ? ` · automatisch ${auto}` : ""}</div></div></div>`;
  const roll = (adv, dis) => async () => {
    const m = game.messages.get(msg.id);
    if (m?.getFlag("monks-tokenbar", "token" + t.id)?.roll !== undefined) return;
    setPending(m, t);
    const {SavingThrow} = await import("/modules/monks-tokenbar/apps/savingthrow.js");
    await SavingThrow.onRollAbility(t.id, m, true, {altKey: adv, ctrlKey: dis, target: {closest: () => null}});
  };
  const dlg = new foundry.applications.api.DialogV2({
    window: {title: "Würfeln: " + fmtName(f)},
    position: {width: 420},
    content,
    buttons: [
      {action: "adv", label: "Vorteil", callback: roll(true, false)},
      {action: "normal", label: "Würfeln", default: true, callback: roll(false, false)},
      {action: "dis", label: "Nachteil", callback: roll(false, true)}
    ]
  });
  open.set(key, dlg);
  dlg.addEventListener?.("close", () => open.delete(key));
  dlg.render(true);
}

// Wurf auf anderem Weg erledigt (Chatkarte, DM): Popup schließen
Hooks.on("updateChatMessage", msg => {
  const f = msg.flags?.["monks-tokenbar"];
  if (!f) return;
  for (const [key, dlg] of open) {
    const [mid, tid] = key.split(".");
    if (mid === msg.id && f["token" + tid]?.roll !== undefined) { dlg.close(); open.delete(key); }
  }
});

/* ---------- 4. Wurfwaffen automatisch ---------- */
// {mode, dist} für eine Waffe mit Wurf- und Nahkampfmodus, sonst null
function modeFor(item, tok, tgt) {
  if (!item?.system?.properties?.has?.("thr") || !tok || !tgt) return null;
  const modes = (item.system.attackModes ?? []).map(m => m.value).filter(Boolean);
  const thrown = modes.find(m => m.startsWith("thrown"));
  const melee = modes.find(m => !m.startsWith("thrown") && m !== "ranged");
  if (!thrown || !melee) return null;
  let d = globalThis.MidiQOL?.computeDistance?.(tok, tgt);
  if (!(d >= 0)) d = canvas.grid.measurePath([tok.center, tgt.center]).distance;
  const reach = Number(item.system.range?.reach) || 5;
  return {mode: d > reach ? thrown : melee, dist: Math.round(d)};
}
function autoAttackMode(activity) {
  return modeFor(activity?.item, activity?.actor?.getActiveTokens()?.[0], [...game.user.targets][0])?.mode ?? null;
}

// Anzeige über dem Ziel: „Wurf“ oder „Nahkampf“, bevor angegriffen wird
let modeLabel = null;
function drawModeLabel() {
  modeLabel?.destroy(); modeLabel = null;
  if (!canvas?.ready) return;
  const tgt = [...game.user.targets][0];
  const tok = canvas.tokens.controlled[0] ?? game.user.character?.getActiveTokens()?.[0];
  if (!tgt || !tok || tgt === tok) return;
  const lines = [];
  for (const item of tok.actor?.items ?? []) {
    if (item.type !== "weapon" || !item.system.equipped) continue;
    const info = modeFor(item, tok, tgt);
    if (info) lines.push(`${item.name.split(" [")[0]}: ${info.mode.startsWith("thrown") ? "WURF" : "Nahkampf"} (${info.dist} ft)`);
  }
  if (!lines.length) return;
  const thrown = lines.some(l => l.includes("WURF"));
  modeLabel = new PIXI.Text(lines.join("\n"), Object.assign(CONFIG.canvasTextStyle.clone(), {fontSize: 34, fontWeight: "bold", strokeThickness: 6, fill: thrown ? 0xffa040 : 0xffffff, align: "center"}));
  modeLabel.anchor.set(0.5, 1);
  modeLabel.position.set(tgt.center.x, tgt.y - 8);
  canvas.controls.addChild(modeLabel);
}
let labelQueued = false;
const queueLabel = () => { if (labelQueued) return; labelQueued = true; requestAnimationFrame(() => { labelQueued = false; drawModeLabel(); }); };
// refreshToken läuft auch während Bewegungs-Animationen: Anzeige wandert mit (ein Neuzeichnen pro Frame)
for (const h of ["targetToken", "controlToken", "refreshToken", "updateItem"]) Hooks.on(h, queueLabel);
Hooks.on("canvasTearDown", () => { modeLabel?.destroy(); modeLabel = null; });
Hooks.once("ready", () => {
  if (!globalThis.libWrapper || !CONFIG.DND5E?.activityTypes?.attack?.documentClass) return;
  libWrapper.register(ID, "CONFIG.DND5E.activityTypes.attack.documentClass.prototype.rollAttack", function (wrapped, config = {}, ...rest) {
    try {
      const supplied = config.midiOptions?.workflowOptions?.attackMode ?? config.attackMode;
      const mode = supplied ? null : autoAttackMode(this);
      if (mode) {
        config.attackMode = mode;
        foundry.utils.setProperty(config, "midiOptions.workflowOptions.attackMode", mode);
      }
    } catch (err) { console.warn(ID, "attackMode", err); }
    return wrapped(config, ...rest);
  }, "WRAPPER");
});

/* ---------- 5. Zauberflächen als Umriss ---------- */
Hooks.on("preCreateRegion", (doc, data) => {
  if (!game.settings.get(ID, "flaechenUmriss")) return;
  if (data.flags?.["midi-qol"] || data.flags?.dnd5e?.item) doc.updateSource({highlightMode: "shapes"});
});

/* ---------- 6. BG3-HUD Startgröße ---------- */
Hooks.once("ready", async () => {
  const want = game.settings.get(ID, "hudScale");
  if (!want || !game.modules.get("bg3-hud-core")?.active || game.settings.get(ID, "hudScaleDone") === want) return;
  try {
    await game.settings.set("bg3-hud-core", "autoScale", false);
    await game.settings.set("bg3-hud-core", "uiScale", want);
    await game.settings.set(ID, "hudScaleDone", want);
  } catch (err) { console.warn(ID, "hudScale", err); }
});
