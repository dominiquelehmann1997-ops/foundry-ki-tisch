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

/* ---------- 7. DM-Pult ---------- */
// Kleines Fenster nur für den DM: offene Würfel-Anfragen, Konzentration, letzte Angriffe/Schäden/Rettungswürfe.
// Öffnet beim Kampfstart; manuell: game.modules.get("ki-tisch").api.pult()

// Beim Würfelnden (Spieler oder DM): Ziele und Treffer an die Midi-Karte hängen, damit der DM sie sieht.
Hooks.on("midi-qol.RollComplete", async wf => {
  try {
    if (!wf?.attackRoll) return;
    const card = wf.itemCardUuid ? fromUuidSync(wf.itemCardUuid) : game.messages.get(wf.itemCardId);
    if (!card?.canUserModify?.(game.user, "update")) return;
    await card.setFlag(ID, "angriff", {
      total: wf.attackTotal, krit: !!wf.isCritical, patzer: !!wf.isFumble,
      ziele: [...(wf.targets ?? [])].map(t => ({name: t.name, ac: t.actor?.system?.attributes?.ac?.value ?? null, treffer: wf.hitTargets?.has?.(t) ?? false}))
    });
  } catch (err) { console.warn(ID, "angriff", err); }
});

const DMG = {slashing: "Hieb", piercing: "Stich", bludgeoning: "Wucht", fire: "Feuer", cold: "Kälte", lightning: "Blitz", thunder: "Schall", poison: "Gift", acid: "Säure", necrotic: "nekrotisch", radiant: "gleißend", force: "Energie", psychic: "psychisch", healing: "Heilung", temphp: "temp. TP"};
const ABIL = {str: "STÄ", dex: "GES", con: "KON", int: "INT", wis: "WEI", cha: "CHA"};
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const short = s => String(s ?? "").replace(/^TEST Marvin – /, "");
const who = msg => short(canvas.scene?.tokens.get(msg.speaker?.token)?.name ?? msg.speaker?.alias ?? msg.author?.name);
const MAXALT = 2 * 3600e3;

function offeneAnfragen() {
  const out = [];
  for (const m of game.messages.contents.slice(-80)) {
    const f = m.flags?.["monks-tokenbar"];
    if (f?.what !== "savingthrow" || m.getFlag(ID, "aus") || Date.now() - m.timestamp > MAXALT) continue;
    const toks = Object.entries(f).filter(([k, v]) => k.startsWith("token") && v?.uuid).map(([, v]) => v);
    if (!toks.some(t => t.roll === undefined)) continue;
    out.push({m, f, toks});
  }
  return out;
}

function konzentration() {
  const seen = new Set(), out = [];
  const st = CONFIG.specialStatusEffects?.CONCENTRATING ?? "concentrating";
  for (const t of canvas.tokens?.placeables ?? []) {
    const a = t.actor; if (!a || seen.has(a.uuid)) continue; seen.add(a.uuid);
    for (const e of a.effects) if (!e.disabled && e.statuses?.has(st)) out.push(`${short(t.name)}: ${esc(e.name.replace(/^[^:]*:\s*/, ""))}`);
  }
  return out;
}

function letzteAktionen(max = 8) {
  const rows = [];
  for (const m of game.messages.contents.slice(-60).reverse()) {
    if (rows.length >= max) break;
    const a = m.getFlag(ID, "angriff");
    if (a) {
      for (const z of a.ziele) {
        const erg = a.krit ? "KRIT" : a.patzer ? "Patzer" : z.treffer ? "Treffer" : "daneben";
        rows.push({m, html: `<b>${esc(who(m))}</b> → ${esc(short(z.name))}: ${a.total ?? "?"}${z.ac != null ? " vs AC " + z.ac : ""} <b class="${z.treffer ? "ki-ok" : "ki-no"}">${erg}</b>`});
      }
      continue;
    }
    const undo = m.type === "midi-qol.damage" ? m.flags?.["midi-qol"]?.undoDamage : null;
    if (undo?.length) {
      undo.forEach((u, i) => {
        const ziel = short(fromUuidSync(u.targetUuid)?.name ?? fromUuidSync(u.actorUuid)?.name ?? "?");
        const arten = (u.calculatedDamages ?? []).filter(d => d.value).map(d => `${d.value} ${DMG[d.type] ?? d.type}`).join(" + ") || `${u.hpDamage}`;
        const gerettet = u.options?.midi?.saved ? " (gerettet)" : "";
        const zurueck = m.getFlag(ID, "undo." + i);
        rows.push({m, i, html: `&nbsp;&nbsp;↳ ${esc(ziel)}: ${esc(arten)}${gerettet} · TP ${u.oldHP}→${u.newHP}${u.newTempHP !== u.oldTempHP ? ` (temp ${u.oldTempHP}→${u.newTempHP})` : ""}`, undo: !zurueck, undone: !!zurueck});
      });
      continue;
    }
    if (m.type === "save" && m.rolls[0]) {
      const r = m.rolls[0], ab = ABIL[r.options?.ability ?? m.flags?.dnd5e?.roll?.ability] ?? "";
      const dc = r.options?.target;
      const erg = dc ? (r.total >= dc ? ` <b class="ki-ok">✔</b>` : ` <b class="ki-no">✖</b>`) : "";
      rows.push({m, html: `<b>${esc(who(m))}</b>: ${ab} Rettung ${r.total}${dc ? " vs DC " + dc : ""}${erg}`});
    }
  }
  return rows;
}

class DmPult extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "ki-dm-pult", classes: ["ki-dm-pult"],
    window: {title: "DM-Pult", icon: "fas fa-chess-rook", resizable: true, minimizable: true},
    position: {width: 400, height: "auto"}
  };
  async _renderHTML() {
    const offen = offeneAnfragen(), konz = konzentration(), akt = letzteAktionen();
    this._akt = akt;
    const o = offen.map(({m, f, toks}) => `<div class="ki-req"><div><b>${esc(fmtName(f))}</b>${f.dc ? " DC " + f.dc : ""}
        <a class="ki-x" data-aus="${m.id}" title="Ausblenden">✕</a></div>
        ${toks.map(t => `<div class="ki-row">&nbsp;&nbsp;${esc(short(t.name))} ${t.roll === undefined
          ? `⏳ <a class="ki-btn" data-roll="${m.id}" data-tok="${t.id}">für ihn würfeln</a>`
          : `<b class="${t.passed === false ? "ki-no" : "ki-ok"}">${t.passed === false ? "✖" : "✔"} ${t.total ?? ""}</b>`}</div>`).join("")}</div>`).join("") || "<i>nichts offen</i>";
    const k = konz.map(s => `<div class="ki-row">${s}</div>`).join("") || "<i>niemand</i>";
    const a = akt.map((r, n) => `<div class="ki-row ki-akt" data-n="${n}">${r.html}${r.undo ? ` <a class="ki-btn" data-undo="${n}" title="Schaden rückgängig">↶</a>` : r.undone ? " <i>(rückgängig)</i>" : ""}</div>`).join("") || "<i>noch nichts</i>";
    return `<style>
      .ki-dm-pult .window-content{padding:6px 8px;font-size:13px;overflow-y:auto}
      .ki-dm-pult h4{margin:6px 0 2px;border-bottom:1px solid #888;font-size:12px;letter-spacing:.05em}
      .ki-dm-pult .ki-row{margin:1px 0}.ki-dm-pult .ki-ok{color:#5c5}.ki-dm-pult .ki-no{color:#e55}
      .ki-dm-pult .ki-btn,.ki-dm-pult .ki-x{cursor:pointer;text-decoration:underline}.ki-dm-pult .ki-x{float:right;text-decoration:none}
      .ki-dm-pult .ki-akt{cursor:pointer}.ki-dm-pult .ki-akt:hover{background:rgba(255,255,255,.08)}
    </style><h4>OFFEN</h4>${o}<h4>KONZENTRATION</h4>${k}<h4>LETZTE AKTIONEN</h4>${a}`;
  }
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.querySelectorAll("[data-aus]").forEach(b => b.addEventListener("click", ev => { ev.stopPropagation(); game.messages.get(b.dataset.aus)?.setFlag(ID, "aus", true); }));
    content.querySelectorAll("[data-roll]").forEach(b => b.addEventListener("click", async ev => {
      ev.stopPropagation();
      const {SavingThrow} = await import("/modules/monks-tokenbar/apps/savingthrow.js");
      await SavingThrow.onRollAbility(b.dataset.tok, game.messages.get(b.dataset.roll), true, {target: {closest: () => null}});
    }));
    content.querySelectorAll("[data-undo]").forEach(b => b.addEventListener("click", async ev => {
      ev.stopPropagation();
      const r = this._akt[Number(b.dataset.undo)], u = r?.m.flags["midi-qol"].undoDamage[r.i];
      const actor = fromUuidSync(u?.actorUuid);
      if (!actor) return ui.notifications.warn("Ziel nicht gefunden.");
      await actor.update({"system.attributes.hp.value": u.oldHP, "system.attributes.hp.temp": u.oldTempHP});
      await r.m.setFlag(ID, "undo." + r.i, true);
    }));
    content.querySelectorAll(".ki-akt").forEach(row => row.addEventListener("click", () => {
      const m = this._akt[Number(row.dataset.n)]?.m;
      const P = foundry.applications.sidebar?.apps?.ChatPopout;
      if (m && P) new P({message: m}).render(true);
    }));
  }
  _onPosition(pos) { super._onPosition?.(pos); localStorage.setItem("ki-dm-pult-pos", JSON.stringify({left: pos.left, top: pos.top, width: pos.width})); }
}

let pult = null;
function oeffnePult() {
  if (!game.user.isGM) return;
  pult ??= new DmPult();
  const pos = JSON.parse(localStorage.getItem("ki-dm-pult-pos") ?? "null");
  pult.render({force: true, position: pos ?? {left: window.innerWidth - 430, top: 70}});
}
const neuZeichnen = foundry.utils.debounce(() => { if (pult?.rendered) pult.render(); }, 250);
for (const h of ["createChatMessage", "updateChatMessage", "deleteChatMessage", "createActiveEffect", "deleteActiveEffect", "updateActiveEffect", "canvasReady"]) Hooks.on(h, neuZeichnen);
Hooks.on("combatStart", () => oeffnePult());
Hooks.on("updateCombat", (c, ch) => { if (ch.round === 1 && c.started) oeffnePult(); });
Hooks.once("ready", () => { game.modules.get(ID).api = {pult: oeffnePult}; });
