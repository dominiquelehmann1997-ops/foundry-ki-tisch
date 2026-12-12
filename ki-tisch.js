// KI-Tisch – kleine Tischhilfen für dnd5e + Midi-QOL + Monk's TokenBar (Foundry 13/14).
// 1. Dialoge öffnen mittig.
// 2. Würfel-Anfragen von Monk's TokenBar (Rettungswürfe, Proben) erscheinen beim Spieler als Popup.
// 3. Der DC einer solchen Anfrage wird an den Wurf weitergegeben (Midi weiß dann "misslungen", z.B. für Psi-Bolstered Knack).
// 4. Wurfwaffen: außerhalb der Nahkampf-Reichweite automatisch "geworfen", sonst Nahkampf – kein Auswahlfenster.
// 5. Zauberflächen (Midi/dnd5e) werden als Umriss statt als volle Fläche gezeichnet.
// 6. BG3-HUD bekommt einmal pro Browser eine Startgröße und die eingebaute Zielauswahl; Feldnamen brechen auf zwei Zeilen um.
// 7. DM-Pult.
// 8. Zauberflächen: Farbe je Zauberer, durchsichtiger, Name „Zauber (Zauberer)“ in der Mitte.
// 9. Treffer/Verfehlt groß über dem Ziel, für alle sichtbar.
// 10. BG3-Leiste: Filter „Aktion“ wird nach einer Aktion im eigenen Zug abgehakt (Bonus/Reaktion macht Midi).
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
  game.settings.register(ID, "zielwahlDone", {scope: "client", config: false, type: Boolean, default: false});
  game.settings.register(ID, "flaechenDeckkraft", {
    name: "Zauberflächen: Deckkraft (%)",
    hint: "Wie kräftig Zauberflächen gefüllt werden. Foundry-Standard 50.",
    scope: "world", config: true, type: Number, default: 25
  });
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
// Farbe je Zauberer statt Spielerfarbe; Gegner rot.
// ponytail: Namen fest verdrahtet; neuer SC = Zeile ergänzen
const FARBEN = {Silas: "#ff8c1a", Koryn: "#1ec8c8", Thormyl: "#9b59ff", Baldrek: "#9fd8ff"};
const zaubererVon = data => fromUuidSync(data.flags?.["midi-qol"]?.actorUuid ?? "") ?? fromUuidSync(data.flags?.dnd5e?.item ?? "")?.actor ?? null;
Hooks.on("preCreateRegion", (doc, data) => {
  if (!data.flags?.["midi-qol"] && !data.flags?.dnd5e?.item) return;
  const upd = {};
  if (game.settings.get(ID, "flaechenUmriss")) upd.highlightMode = "shapes";
  const a = zaubererVon(data);
  const sc = a && Object.keys(FARBEN).find(n => a.name.includes(n));
  if (sc) upd.color = FARBEN[sc];
  else if (a && !a.hasPlayerOwner) upd.color = "#d23c3c";
  doc.updateSource(upd);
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

// Eingebaute Zielauswahl der BG3-Leiste einmal pro Browser einschalten: ohne Ziele öffnet sie sich beim Wirken,
// mit vorher gewählten Zielen wird sie übersprungen. Reichweitenprüfung aus (meldete 5 ft als „out of range“).
Hooks.once("ready", async () => {
  if (!game.modules.get("bg3-hud-core")?.active || game.settings.get(ID, "zielwahlDone")) return;
  try {
    await game.settings.set("bg3-hud-core", "enableTargetSelector", true);
    await game.settings.set("bg3-hud-core", "skipSelectorWithValidTarget", true);
    await game.settings.set("bg3-hud-core", "enableRangeChecking", false);
    await game.settings.set(ID, "zielwahlDone", true);
  } catch (err) { console.warn(ID, "zielwahl", err); }
});

// Zielauswahl auf Foundry 14 / dnd5e 6 nachbessern (Runde 3):
// - Sie öffnet sich immer und hängt neue Ziele an alte Foundry-Ziele an (releaseOthers:false) → alte Ziele vorher lösen,
//   sonst trifft ein Einzelziel-Angriff zwei Ziele.
// - Flächenzauber mit KI-Zusatzaktivität ohne Fläche (z.B. Stinking Cloud „Gift (Zugbeginn)“) landen sonst in der
//   Token-Auswahl statt bei der Vorlage → sobald eine Aktivität eine Fläche hat, keine Zielauswahl.
Hooks.once("ready", async () => {
  if (!game.modules.get("bg3-hud-dnd5e")?.active) return;
  try {
    const P = Object.getPrototypeOf(ui.BG3HOTBAR?.targetSelectorManager ?? {});
    if (P?.select && !P._kiSel) {
      const orig = P.select;
      P.select = function (args) {
        if (!this.isActive) for (const t of [...game.user.targets]) t.setTarget(false, {releaseOthers: false});
        return orig.call(this, args);
      };
      P._kiSel = true;
    }
    const {DnD5eTargetingRules: R} = await import("/modules/bg3-hud-dnd5e/scripts/utils/DnD5eTargetingRules.js");
    if (R?.needsTargeting && !R._kiOrig) {
      R._kiOrig = R.needsTargeting;
      R.needsTargeting = function (args) {
        const acts = args?.activity ? [args.activity] : (args?.item?.system?.activities?.contents ?? []);
        if (acts.some(a => a?.target?.template?.type)) return false;
        return R._kiOrig.call(this, args);
      };
    }
  } catch (err) { console.warn(ID, "zielwahl-fix", err); }
});

// Automated Animations startet bei jeder Aktivität eines Flächenzaubers (Wirken, Zugbeginn-Rettungswurf, Versetzen,
// Schaden) die Dauer-Animation neu → Nebel/Mondstrahl stapeln sich. Aktivitäten ohne eigene Fläche hängen sie dabei an
// irgendeine andere Vorlage (z.B. Midis Hilfsvorlage von Spirit Guardians). Läuft dieselbe Datei schon an derselben
// Fläche oder vom selben Zauber, die neue nicht starten.
Hooks.on("preCreateSequencerEffect", d => {
  if (!d?.persist || typeof d.file !== "string") return;
  const gleich = e => e.data?.persist && e.data.file === d.file && (e.data.source === d.source || (d.origin && e.data.origin === d.origin));
  if ((Sequencer.EffectManager.effects ?? []).some(gleich)) return false;
});

// Namen in BG3-Feldern auf bis zu zwei Zeilen umbrechen statt mit "…" abschneiden (DM und Spieler).
// ponytail: feste Werte, kein Setting.
Hooks.once("ready", () => {
  if (!game.modules.get("bg3-hud-core")?.active) return;
  const s = document.createElement("style");
  s.id = "ki-tisch-bg3-namen";
  s.textContent = `body #bg3-hotbar-container[data-item-name="true"] .hotbar-item-name{
    display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;
    white-space:normal;text-overflow:clip;overflow-wrap:anywhere;
    font-size:.62em;line-height:1.15;padding:1px 2px}`;
  document.head.appendChild(s);
});

/* ---------- 7. DM-Pult ---------- */
// Kleines Fenster nur für den DM: offene Würfel-Anfragen, Konzentration, letzte Angriffe/Schäden/Rettungswürfe.
// Öffnet beim Kampfstart; manuell: game.modules.get("ki-tisch").api.pult()

// Beim Würfelnden (Spieler oder DM): Ziele und Treffer an die Midi-Karte hängen, damit der DM sie sieht.
async function angriffMerken(wf) {
  try {
    if (!wf?.attackRoll) return;
    const card = wf.itemCardUuid ? fromUuidSync(wf.itemCardUuid) : game.messages.get(wf.itemCardId);
    if (!card?.canUserModify?.(game.user, "update")) return;
    await card.setFlag(ID, "angriff", {
      total: wf.attackTotal, krit: !!wf.isCritical, patzer: !!wf.isFumble,
      ziele: [...(wf.targets ?? [])].map(t => ({name: t.name, uuid: t.document?.uuid ?? t.uuid, ac: t.actor?.system?.attributes?.ac?.value ?? null, treffer: wf.hitTargets?.has?.(t) ?? false}))
    });
  } catch (err) { console.warn(ID, "angriff", err); }
}
// Früh (nach dem Angriffswurf) für die Treffer-Anzeige, spät noch einmal, falls Midi Treffer nachträglich ändert.
Hooks.on("midi-qol.AttackRollComplete", angriffMerken);
Hooks.on("midi-qol.RollComplete", angriffMerken);

const DMG = {slashing: "Hieb", piercing: "Stich", bludgeoning: "Wucht", fire: "Feuer", cold: "Kälte", lightning: "Blitz", thunder: "Schall", poison: "Gift", acid: "Säure", necrotic: "nekrotisch", radiant: "gleißend", force: "Energie", psychic: "psychisch", healing: "Heilung", temphp: "temp. TP"};
const ABIL = {str: "STÄ", dex: "GES", con: "KON", int: "INT", wis: "WEI", cha: "CHA"};
const SKILL = {acr: "Akrobatik", ani: "Mit Tieren umgehen", arc: "Arkane Kunde", ath: "Athletik", dec: "Täuschen", his: "Geschichte", ins: "Motiv erkennen", itm: "Einschüchtern", inv: "Nachforschungen", med: "Heilkunde", nat: "Naturkunde", prc: "Wahrnehmung", prf: "Auftreten", per: "Überzeugen", rel: "Religion", slt: "Fingerfertigkeit", ste: "Heimlichkeit", sur: "Überlebenskunst"};
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const short = s => String(s ?? "").replace(/^TEST Marvin – /, "").replace(/ \(Test\)$/, "");
const who = msg => short(canvas.scene?.tokens.get(msg.speaker?.token)?.name ?? msg.speaker?.alias ?? msg.author?.name);
const vor = ts => { const m = Math.round((Date.now() - ts) / 60e3); return m < 1 ? "gerade" : m < 60 ? `vor ${m} min` : `vor ${Math.round(m / 60)} h`; };
const MAXALT = 30 * 60e3; // ponytail: ältere Anfragen gelten als vergessen; länger nötig, Wert hochsetzen

function probeName(f) {
  const r = f.requests?.[0];
  if (r?.type === "save") return `${ABIL[r.key] ?? r.key}-Rettungswurf`;
  if (r?.type === "ability") return `${ABIL[r.key] ?? r.key}-Probe`;
  if (r?.type === "skill") return SKILL[r.key] ?? r.name;
  return fmtName(f);
}

function offeneAnfragen() {
  const out = [];
  for (const m of game.messages.contents.slice(-80).reverse()) {
    const f = m.flags?.["monks-tokenbar"];
    if (f?.what !== "savingthrow" || m.getFlag(ID, "aus") || Date.now() - m.timestamp > MAXALT) continue;
    const toks = Object.entries(f).filter(([k, v]) => k.startsWith("token") && v?.uuid).map(([, v]) => v);
    if (toks.some(t => t.roll === undefined)) out.push({m, f, toks});
  }
  return out;
}

function konzentration() {
  const seen = new Set(), out = [];
  const st = CONFIG.specialStatusEffects?.CONCENTRATING ?? "concentrating";
  for (const t of canvas.tokens?.placeables ?? []) {
    const a = t.actor; if (!a || seen.has(a.uuid)) continue; seen.add(a.uuid);
    for (const e of a.effects) if (!e.disabled && e.statuses?.has(st)) out.push({wer: short(t.name), was: e.name.replace(/^[^:]*:\s*/, "")});
  }
  return out;
}

// Angriff, Schaden und Rettungswürfe einer Aktion zu einer Karte bündeln (Schlüssel = Karte der Aktion).
function letzteAktionen(max = 6) {
  const groups = new Map();
  const grp = (key, m, wer, titel) => {
    let g = groups.get(key);
    if (!g) groups.set(key, g = {key, m, wer, titel, ts: m.timestamp, ziele: new Map()});
    return g;
  };
  const ziel = (g, name) => { let z = g.ziele.get(name); if (!z) g.ziele.set(name, z = {name}); return z; };
  for (const m of game.messages.contents.slice(-100).reverse()) {
    const undo = m.type === "midi-qol.damage" ? m.flags?.["midi-qol"]?.undoDamage : null;
    if (undo?.length) {
      const o = m.system?.origin;
      const wer = short(o?.speaker?.alias ?? fromUuidSync(m.flags["midi-qol"].actorUuid)?.name ?? "?");
      const g = grp(o?._id ?? m.id, m, wer, String(o?.title ?? m.flavor ?? "Schaden").replace(/ - .*$/, ""));
      undo.forEach((u, i) => {
        const z = ziel(g, short(fromUuidSync(u.targetUuid)?.name ?? fromUuidSync(u.actorUuid)?.name ?? "?"));
        z.dmg = (u.calculatedDamages ?? []).filter(d => d.value).map(d => `${d.value} ${DMG[d.type] ?? d.type}`).join(" + ") || String(u.hpDamage);
        z.heil = (u.calculatedDamages ?? []).every(d => d.type === "healing" || d.type === "temphp");
        z.hp = `${u.oldHP}→${u.newHP}` + (u.newTempHP !== u.oldTempHP ? ` (temp ${u.oldTempHP}→${u.newTempHP})` : "");
        z.gerettet = !!u.options?.midi?.saved;
        z.undo = {msg: m.id, i, done: !!m.getFlag(ID, "undo." + i)};
      });
      continue;
    }
    const a = m.getFlag(ID, "angriff");
    if (a) {
      const it = m.getAssociatedItem?.();
      const g = grp(m.id, m, who(m), it?.name ?? m.system?.activity?.name ?? "Angriff");
      g.m = m;
      for (const t of a.ziele) Object.assign(ziel(g, short(t.name)), {wurf: a.total, ac: t.ac, erg: a.krit ? "KRIT" : a.patzer ? "Patzer" : t.treffer ? "Treffer" : "daneben", treffer: t.treffer || a.krit});
      continue;
    }
    if (m.type === "save" && m.rolls[0]) {
      const r = m.rolls[0], ab = ABIL[r.options?.ability ?? m.flags?.dnd5e?.roll?.ability] ?? "";
      grp(m.id, m, who(m), `${ab}-Rettungswurf`).save = {total: r.total, dc: r.options?.target};
    }
  }
  // Mehrere Strahlen/Angriffe derselben Figur mit derselben Waffe innerhalb einer Minute = eine Karte.
  const out = [];
  for (const g of [...groups.values()].sort((x, y) => y.ts - x.ts)) {
    const prev = out.at(-1);
    if (prev && !g.save && !prev.save && prev.wer === g.wer && prev.titel === g.titel && prev.ts - g.ts < 60e3) {
      for (const [k, z] of g.ziele) prev.ziele.set(k + "#" + g.key, z);
    } else out.push(g);
  }
  return out.slice(0, max);
}

const CSS = `<style>
  .ki-dm-pult .window-content{padding:6px 8px 8px;font-size:13px;overflow-y:auto;display:block}
  .ki-dm-pult .ki-top{display:flex;justify-content:space-between;padding:4px 8px;border-radius:4px;background:color-mix(in srgb,currentColor 8%,transparent);font-weight:600}
  .ki-dm-pult h4{display:flex;gap:6px;margin:10px 0 3px;padding-bottom:2px;border-bottom:1px solid color-mix(in srgb,currentColor 20%,transparent);font-size:11px;letter-spacing:.08em;text-transform:uppercase;opacity:.75}
  .ki-dm-pult .ki-leer{opacity:.45;font-style:italic;padding-left:4px}
  .ki-dm-pult .ki-card{padding:4px 7px;margin:4px 0;border-radius:4px;background:color-mix(in srgb,currentColor 5%,transparent);border-left:3px solid #777}
  .ki-dm-pult .ki-card.warte{border-left-color:#e0a030}.ki-dm-pult .ki-card.schaden{border-left-color:#c55}.ki-dm-pult .ki-card.heil{border-left-color:#5a5}.ki-dm-pult .ki-card.rw{border-left-color:#58c}
  .ki-dm-pult .ki-kopf{display:flex;gap:6px;align-items:baseline}
  .ki-dm-pult .ki-kopf[data-msg]{cursor:pointer}.ki-dm-pult .ki-kopf[data-msg]:hover b{text-decoration:underline}
  .ki-dm-pult .ki-dim{opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ki-dm-pult .ki-zeit{margin-left:auto;opacity:.45;font-size:11px;white-space:nowrap}
  .ki-dm-pult .ki-z{display:grid;grid-template-columns:1fr auto 18px;gap:2px 8px;align-items:baseline;padding:2px 0 0 8px}
  .ki-dm-pult .ki-z .ki-zeile2{grid-column:1/-1;font-size:12px;opacity:.85;padding-left:8px}
  .ki-dm-pult .ok{color:#5c5}.ki-dm-pult .no{color:#e55}.ki-dm-pult .dmg{color:#e77}.ki-dm-pult .gruen{color:#6c6}
  .ki-dm-pult .ki-chip{display:inline-flex;gap:5px;align-items:center;padding:1px 8px;margin:3px 4px 0 0;border-radius:10px;background:color-mix(in srgb,currentColor 9%,transparent)}
  .ki-dm-pult .ki-btn{cursor:pointer;opacity:.75}.ki-dm-pult .ki-btn:hover{opacity:1;color:#ffa040}
  .ki-dm-pult .weg{text-decoration:line-through;opacity:.4}
</style>`;

class DmPult extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "ki-dm-pult", classes: ["ki-dm-pult"],
    window: {title: "DM-Pult", icon: "fas fa-chess-rook", resizable: true, minimizable: true},
    position: {width: 380, height: "auto"}
  };
  async _renderHTML() {
    const offen = offeneAnfragen(), konz = konzentration(), akt = letzteAktionen();
    const c = game.combat;
    const top = c?.started ? `<div class="ki-top"><span>Runde ${c.round}</span><span>am Zug: ${esc(short(c.combatant?.name))}</span></div>` : "";
    const o = offen.map(({m, f, toks}) => `<div class="ki-card warte">
        <div class="ki-kopf"><b>${esc(probeName(f))}</b>${f.dc ? `<span class="ki-dim">SG ${f.dc}</span>` : ""}<span class="ki-zeit">${vor(m.timestamp)}</span>
        <a class="ki-btn" data-aus="${m.id}" title="Ausblenden"><i class="fas fa-xmark"></i></a></div>
        <div>${toks.map(t => t.roll === undefined
          ? `<span class="ki-chip">⏳ ${esc(short(t.name))} <a class="ki-btn" data-roll="${m.id}" data-tok="${t.id}" title="Für ihn würfeln"><i class="fas fa-dice-d20"></i></a></span>`
          : `<span class="ki-chip ${t.passed === false ? "no" : "ok"}">${t.passed === false ? "✖" : "✔"} ${esc(short(t.name))} ${t.total ?? ""}</span>`).join("")}</div></div>`).join("");
    const k = konz.map(x => `<span class="ki-chip"><b>${esc(x.wer)}</b> ${esc(x.was)}</span>`).join("");
    const a = akt.map(g => {
      const ziele = [...g.ziele.values()];
      const art = g.save ? "rw" : ziele.some(z => z.dmg && !z.heil) ? "schaden" : ziele.some(z => z.heil) ? "heil" : "";
      const sv = g.save ? ` <span>${g.save.total}${g.save.dc ? " vs SG " + g.save.dc : ""}</span>${g.save.dc ? (g.save.total >= g.save.dc ? ' <b class="ok">✔</b>' : ' <b class="no">✖</b>') : ""}` : "";
      return `<div class="ki-card ${art}"><div class="ki-kopf" data-msg="${g.m.id}"><b>${esc(g.wer)}</b><span class="ki-dim">${esc(g.titel)}</span>${sv}<span class="ki-zeit">${vor(g.ts)}</span></div>
        ${ziele.map(z => `<div class="ki-z ${z.undo?.done ? "weg" : ""}">
          <span>→ ${esc(z.name)}</span>
          <span>${z.hp ? `TP ${z.hp}` : ""}</span>
          <span>${z.undo && !z.undo.done ? `<a class="ki-btn" data-undo="${z.undo.msg}" data-i="${z.undo.i}" title="TP zurücksetzen"><i class="fas fa-rotate-left"></i></a>` : ""}</span>
          ${z.erg || z.dmg ? `<span class="ki-zeile2">${z.erg ? `<span class="${z.treffer ? "ok" : "no"}">${z.wurf ?? "?"}${z.ac != null ? " vs AC " + z.ac : ""} ${z.erg}</span>` : ""}${z.erg && z.dmg ? " · " : ""}${z.dmg ? `<span class="${z.heil ? "gruen" : "dmg"}">${z.heil ? "+" : "−"}${esc(z.dmg)}${z.gerettet ? " (Rettungswurf geschafft)" : ""}</span>` : ""}</span>` : ""}
        </div>`).join("")}</div>`;
    }).join("");
    return `${CSS}${top}
      <h4>Offene Würfe${offen.length ? ` (${offen.length})` : ""}</h4>${o || '<div class="ki-leer">nichts offen</div>'}
      <h4>Konzentration</h4>${k ? `<div>${k}</div>` : '<div class="ki-leer">niemand</div>'}
      <h4>Letzte Aktionen${game.settings.get("midi-qol", "ConfigSettings")?.undoWorkflow ? ` <a class="ki-btn" data-midiundo title="Letzte Aktion rückgängig (Midi: TP, Effekte, Ladungen)"><i class="fas fa-rotate-left"></i> letzte</a> <a class="ki-btn" data-undoliste title="Rückgängig-Liste (Midi): mehrere Aktionen, auch einen ganzen Zug"><i class="fas fa-list"></i> Liste</a>` : ""}</h4>${a || '<div class="ki-leer">noch nichts</div>'}`;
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
      const m = game.messages.get(b.dataset.undo), i = Number(b.dataset.i), u = m?.flags["midi-qol"].undoDamage[i];
      const actor = fromUuidSync(u?.actorUuid);
      if (!actor) return ui.notifications.warn("Ziel nicht gefunden.");
      await actor.update({"system.attributes.hp.value": u.oldHP, "system.attributes.hp.temp": u.oldTempHP});
      await m.setFlag(ID, "undo." + i, true);
    }));
    // Midi-Undo (Einstellung "Undo Workflow"): letzte Aktion bzw. Liste. Token-Bewegungen erfasst Midi nicht.
    content.querySelector("[data-midiundo]")?.addEventListener("click", async () => {
      if (await foundry.applications.api.DialogV2.confirm({window: {title: "Rückgängig"}, content: "<p>Letzte Aktion zurücknehmen (TP, Effekte, Ladungen)?</p>", rejectClose: false})) await MidiQOL.undoMostRecentWorkflow();
    });
    content.querySelector("[data-undoliste]")?.addEventListener("click", () => MidiQOL.showUndoWorkflowApp?.() ?? MidiQOL.showUndoQueue());
    content.querySelectorAll(".ki-kopf[data-msg]").forEach(row => row.addEventListener("click", ev => {
      if (ev.target.closest("a")) return;
      const m = game.messages.get(row.dataset.msg), P = foundry.applications.sidebar?.apps?.ChatPopout;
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
for (const h of ["createChatMessage", "updateChatMessage", "deleteChatMessage", "createActiveEffect", "deleteActiveEffect", "updateActiveEffect", "canvasReady", "updateCombat", "updateActor"]) Hooks.on(h, neuZeichnen);
Hooks.on("combatStart", () => oeffnePult());
Hooks.on("updateCombat", (c, ch) => { if (ch.round === 1 && c.started) oeffnePult(); });
Hooks.once("ready", () => { game.modules.get(ID).api = {pult: oeffnePult}; });

/* ---------- 8. Zauberflächen: Deckkraft und Name ---------- */
const flaechenNamen = new Map(); // regionId -> PIXI.Text
function flaecheAuffrischen(region) {
  const d = region.document, f = d.flags?.["midi-qol"];
  if (!f?.actorUuid) return;
  const alpha = Math.clamp((game.settings.get(ID, "flaechenDeckkraft") ?? 25) / 100, 0, 1);
  for (const c of canvas.regions.children) for (const m of c.children ?? []) if (m.region === region) m.alpha = alpha;
  const a = fromUuidSync(f.actorUuid), item = fromUuidSync(f.itemUuid ?? "");
  const text = `${item?.name ?? d.name.replace(/ \[.*\]$/, "")}${a ? ` (${short(a.name)})` : ""}`;
  let t = flaechenNamen.get(d.id);
  if (!t || t.destroyed) {
    t = new PIXI.Text(text, Object.assign(CONFIG.canvasTextStyle.clone(), {fontSize: 26, fontWeight: "bold", strokeThickness: 5, align: "center"}));
    t.anchor.set(0.5);
    canvas.controls.addChild(t);
    flaechenNamen.set(d.id, t);
  }
  t.text = text;
  t.visible = d.visibility !== CONST.REGION_VISIBILITY.GAMEMASTER || game.user.isGM;
  t.position.set(region.center.x, region.center.y);
}
Hooks.on("refreshRegion", flaecheAuffrischen);
Hooks.on("deleteRegion", d => { flaechenNamen.get(d.id)?.destroy(); flaechenNamen.delete(d.id); });
Hooks.on("canvasTearDown", () => { for (const t of flaechenNamen.values()) t.destroy(); flaechenNamen.clear(); });

/* ---------- 9. Treffer/Verfehlt über dem Ziel ---------- */
// Läuft bei allen: sobald die Midi-Karte das Angriffs-Flag bekommt (siehe angriffMerken).
const gezeigt = new Set();
Hooks.on("updateChatMessage", (msg, change) => {
  const a = foundry.utils.getProperty(change, `flags.${ID}.angriff`);
  if (!a?.ziele || !canvas?.ready) return;
  for (const z of a.ziele) {
    const key = `${msg.id}.${z.uuid}.${a.total}`;
    if (gezeigt.has(key)) continue;
    gezeigt.add(key);
    const tok = fromUuidSync(z.uuid ?? "")?.object;
    if (!tok) continue;
    const [txt, fill] = a.krit ? ["KRITISCH!", 0xffd700] : a.patzer ? ["PATZER", 0xff4040] : z.treffer ? ["TREFFER", 0x50e050] : ["VERFEHLT", 0xc0c0c0];
    canvas.interface.createScrollingText(tok.center, txt, {anchor: CONST.TEXT_ANCHOR_POINTS.TOP, direction: CONST.TEXT_ANCHOR_POINTS.TOP, fontSize: 44, fill, stroke: 0x000000, strokeThickness: 6, duration: 2500, jitter: 0});
  }
});

/* ---------- 10. BG3-Leiste: Aktion abhaken ---------- */
// Midi setzt Bonusaktion/Reaktion als Status (Effekt-IDs unten). Die BG3-Leiste koppelt das auf Foundry 14 / dnd5e 6
// selbst nicht mehr (thirdPartyCompat), deshalb gleichen wir Bonus/Reaktion hier mit ab.
// Für die Aktion merken wir uns die Runde am Akteur; stimmt sie mit der laufenden Runde überein, gilt sie als verbraucht.
const rundeKey = () => game.combat?.started ? `${game.combat.id}.${game.combat.round}` : null;
Hooks.on("midi-qol.RollComplete", async wf => {
  try {
    const a = wf?.actor, key = rundeKey();
    if (!key || wf.activity?.activation?.type !== "action" || game.combat.combatant?.actor?.id !== a?.id) return;
    if (a.isOwner && a.getFlag(ID, "aktion") !== key) await a.setFlag(ID, "aktion", key);
  } catch (err) { console.warn(ID, "aktion", err); }
});
function aktionSync(fc = ui.BG3HUD_APP?.components?.filters) {
  const btns = fc?.getAllFilterButtons?.();
  if (!btns || typeof fc._syncFilterUsedState !== "function") return;
  const by = id => btns.find(f => f.data.id === id) ?? null, key = rundeKey();
  const effs = fc.actor?.effects?.contents ?? [];
  fc._syncFilterUsedState(by("action"), !!key && fc.actor?.getFlag(ID, "aktion") === key);
  fc._syncFilterUsedState(by("bonus"), effs.some(e => e.id === "dnd5ebonusaction"));
  fc._syncFilterUsedState(by("reaction"), effs.some(e => e.id === "dnd5ereaction000"));
}
Hooks.once("ready", async () => {
  if (!game.modules.get("bg3-hud-dnd5e")?.active) return;
  try {
    const {DnD5eFilterContainer: C} = await import("/modules/bg3-hud-dnd5e/scripts/components/containers/DnD5eFilterContainer.js");
    const orig = C?.prototype?.syncUsedActionFilters;
    if (!orig) return;
    C.prototype.syncUsedActionFilters = function (...args) { const r = orig.apply(this, args); aktionSync(this); return r; };
  } catch (err) { console.warn(ID, "aktionSync", err); }
});
for (const h of ["updateActor", "updateCombat", "controlToken", "createActiveEffect", "deleteActiveEffect"]) Hooks.on(h, () => setTimeout(() => aktionSync(), 50));

/* ---------- 11. Fallen beim Hovern ---------- */
// Werte stehen am Verhalten "Makro ausführen" (flags.world.kiFalle, gesetzt von "KI – Falle in Region einrichten").
// DM: alle Fallen mit allen Werten, außerhalb der Regionen-Ebene. Spieler: nur Fallen mit kiFalle.sichtbar
// (Region-Sichtbarkeit "immer", "KI – Falle für SCs sichtbar (an/aus)"), nur Name und Hinweis, ohne Auslöser und Schaden.
function fallenText(f) {
  const ab = CONFIG.DND5E.abilities[f.ability]?.label ?? f.ability;
  const typ = CONFIG.DND5E.damageTypes[f.type]?.label ?? f.type ?? "";
  const was = f.mode === "save" ? `${ab}-Rettungswurf SG ${f.dc}${f.formula ? `, ${f.formula} ${typ}${f.onSave === "half" ? " (halb bei Erfolg)" : ""}` : ""}`
    : f.formula ? `${f.formula} ${typ}` : "nur Hinweis an den DM";
  const wann = f.event === "tokenMoveIn" ? "Betreten" : "Zugbeginn darin";
  return `<b>⚠ ${f.name}</b><br>${was}<br><small>${wann} · ${f.wer === "sc" ? "nur SCs" : "alle"}${f.einmalig ? " · einmalig" : ""}${f.sichtbar ? " · 👁 für SCs sichtbar" : ""}</small>`;
}
const spielerText = f => `<b>⚠ ${f.name}</b>${f.hinweis ? `<br>${f.hinweis}` : ""}`;
let fallenTip;
const fallenHover = foundry.utils.throttle(ev => {
  const gm = game.user.isGM;
  if (!canvas?.ready || (gm && canvas.activeLayer === canvas.regions)) return fallenTip?.remove();
  const p = ev.getLocalPosition(canvas.stage), zeilen = [];
  for (const r of canvas.scene.regions) {
    const feld = r.flags?.[ID]?.feld; // Schlachtfeld-Felder (Abschnitt 12): für alle sichtbar
    if (feld) { if (r.testPoint({x: p.x, y: p.y, elevation: 0})) zeilen.push(`<b>${r.name}</b>${feld.hinweis ? `<br><i>${feld.hinweis}</i>` : ""}`); continue; }
    let fs = r.behaviors.filter(b => b.flags?.world?.kiFalle);
    if (!gm) fs = r.visibility === CONST.REGION_VISIBILITY.ALWAYS ? fs.filter(b => !b.disabled && b.flags.world.kiFalle.sichtbar) : [];
    if (!fs.length || !r.testPoint({x: p.x, y: p.y, elevation: 0})) continue;
    if (!gm) { zeilen.push(spielerText(fs[0].flags.world.kiFalle)); continue; }
    const an = fs.filter(b => !b.disabled);
    zeilen.push(an.length ? an.map(b => fallenText(b.flags.world.kiFalle)).join("<hr>") : `<b>⚠ ${fs[0].flags.world.kiFalle.name}</b><br><small>bereits ausgelöst</small>`);
  }
  if (!zeilen.length) return fallenTip?.remove();
  fallenTip ??= Object.assign(document.createElement("div"), {id: "ki-fallen-tip"});
  fallenTip.style.cssText = "position:fixed;z-index:1000;pointer-events:none;max-width:320px;padding:6px 9px;border-radius:6px;background:rgba(20,10,10,.92);border:1px solid #c33;color:#eee;font-size:13px;line-height:1.35";
  fallenTip.innerHTML = zeilen.join("<hr>");
  fallenTip.style.left = `${ev.clientX + 18}px`; fallenTip.style.top = `${ev.clientY + 18}px`;
  document.body.append(fallenTip);
}, 60);
Hooks.on("canvasReady", () => {
  canvas.stage.off("pointermove", fallenHover).on("pointermove", fallenHover);
  canvas.app.view.addEventListener("pointerleave", () => fallenTip?.remove());
});
Hooks.on("canvasTearDown", () => fallenTip?.remove());

/* ---------- 12. Schlachtfeld-Aktionen und Boss-Ankündigungen ---------- */
// Auswahl beim Kampfstart (api.kampf, Makro "KI – Kampf starten/beenden v2").
// Allgemeine Aktionen: Ankündigung ganz am Anfang von Runde 2, Auflösung am Anfang von Runde 3, die nächste ab Runde 4 usw.
// Bosse: Ankündigung am Ende ihres Zugs, Auflösung am Anfang ihres nächsten Zugs (Reihenfolge aus der Liste).
// Geplante Aktionen und Bosse der Session stehen am Akteur "KI – Umgebung (Fallen & Gefahren)": flags.world.schlachtfeld
//   = {sitzung, aktionen: [Aktion], bosse: [{id, token, wiederholen, aktionen: [Aktion]}]}
// Aktion = {id, name, tell, loesung, img?, farbe?, felder?: {anzahl, radius, platz: "sc"|"klick"|"nahe:Token:ft"},
//   teile: [{ziel?: "felder"|"alle"|"alle-sc"|"niedrigste:wis"|"radius:Token:ft"|"ausserhalb:Token:ft:max",
//            save?: {ability, dc}, schaden?: {formula, type}, onSave?: "half"|"none", status?, dauer?, overtime?, infektion?}],
//   heilen?: {wen, formula}, spawn?: {actor}, notiz?, bleibt?: "Hinweis für liegen bleibende Felder"}
const UMGEBUNG = "KI – Umgebung (Fallen & Gefahren)";
const SF_ALLGEMEIN = [
  {id: "a-steinschlag", name: "Steinschlag", tell: "Staub rieselt von oben, über zwei Stellen knirscht es hörbar.", loesung: "Felder verlassen.",
    felder: {anzahl: 2, radius: 5, platz: "sc"}, teile: [{save: {ability: "dex", dc: 12}, schaden: {formula: "2d10", type: "bludgeoning"}}], bleibt: "Geröll: schwieriges Gelände"},
  {id: "a-feuer", name: "Feuer greift über", tell: "Funken springen über, an zwei Stellen beginnt es zu glimmen.", loesung: "Felder verlassen oder löschen (Aktion, Wasser/Decke).",
    felder: {anzahl: 2, radius: 5, platz: "sc"}, teile: [{save: {ability: "dex", dc: 12}, schaden: {formula: "2d10", type: "fire"}}], bleibt: "Brennt: wer hineingeht, nimmt Feuerschaden (DM)"},
  {id: "a-einbruch", name: "Boden bricht ein", tell: "Der Boden unter euch knackt, ein Riss läuft durch die Mitte.", loesung: "Feld verlassen.",
    felder: {anzahl: 1, radius: 10, platz: "sc"}, teile: [{save: {ability: "dex", dc: 13}, schaden: {formula: "2d10", type: "bludgeoning"}, onSave: "none", status: "prone"}], bleibt: "Loch: schwieriges Gelände"},
  {id: "a-dunst", name: "Giftiger Dunst", tell: "Ein grünlicher Schleier kriecht über den Boden und sammelt sich.", loesung: "Feld verlassen, Wind/Windstoß.",
    felder: {anzahl: 1, radius: 10, platz: "sc"}, teile: [{save: {ability: "con", dc: 12}, schaden: {formula: "2d10", type: "poison"}, status: "poisoned"}], bleibt: "Dunst: leicht verschleiert"},
  {id: "a-blitz", name: "Blitzeinschlag", tell: "Die Haare stellen sich auf, an zwei Stellen knistert die Luft.", loesung: "Felder verlassen.",
    felder: {anzahl: 2, radius: 5, platz: "sc"}, teile: [{save: {ability: "dex", dc: 14}, schaden: {formula: "4d10", type: "lightning"}}]},
  {id: "a-flut", name: "Flutwelle", tell: "Wasser rauscht heran, eine Welle türmt sich auf.", loesung: "Feld verlassen, sich festhalten (Athletik).",
    felder: {anzahl: 1, radius: 15, platz: "sc"}, teile: [{save: {ability: "str", dc: 12}, schaden: {formula: "2d10", type: "bludgeoning"}, onSave: "none", status: "prone"}]},
  {id: "a-beben", name: "Riesenstampfen", tell: "Der Boden bebt unter schweren Schritten, Steinchen tanzen.", loesung: "Festhalten, Akrobatik, nicht auf erhöhtem Grund stehen.",
    teile: [{ziel: "alle", save: {ability: "dex", dc: 12}, onSave: "none", status: "prone"}]},
  {id: "a-verstaerkung", name: "Verstärkung", tell: "Rufe und Schritte nähern sich, mehr kommen.", loesung: "Den Zugang blockieren oder den Rufer ausschalten.",
    teile: [], notiz: "Zwei weitere Gegner kommen am Rand ins Bild (DM setzt sie)."}
];
const sfDaten = () => game.actors.getName(UMGEBUNG)?.flags?.world?.schlachtfeld ?? {};
const sfAktion = id => [...(sfDaten().aktionen ?? []), ...SF_ALLGEMEIN].find(a => a.id === id);
const sfIstGM = () => game.users.activeGM?.isSelf;
const sfFlüstern = content => ChatMessage.create({content, whisper: ChatMessage.getWhisperRecipients("GM")});
const sfSC = combat => combat.combatants.filter(c => c.token?.object && c.actor?.type === "character").map(c => c.token.object);
const sfToken = (n, combat) => combat.combatants.find(c => c.token?.name?.includes(n))?.token?.object ?? canvas.tokens.placeables.find(t => t.name.includes(n));
const sfAbstand = (a, b) => canvas.grid.measurePath([a.center, b.center]).distance;
const sfFelderVon = (a, combat) => canvas.scene.regions.filter(r => r.flags?.[ID]?.feld?.aktion === a.id && r.flags[ID].feld.combat === combat.id);
function sfTeilText(t) {
  const ab = CONFIG.DND5E.abilities[t.save?.ability]?.label ?? "";
  const was = [t.save ? `${ab} SG ${t.save.dc}` : "ohne Rettungswurf", t.schaden ? `${t.schaden.formula} ${CONFIG.DND5E.damageTypes[t.schaden.type]?.label ?? t.schaden.type}${t.save && (t.onSave ?? "half") === "half" ? " (halb)" : ""}` : "",
    t.status ? CONFIG.statusEffects.find(s => s.id === t.status)?.name ?? t.status : "", t.infektion ? "Infektionsereignis" : ""].filter(Boolean).map(s => game.i18n.localize(s)).join(", ");
  const [art, n, ft] = (t.ziel ?? "felder").split(":");
  const wer = {felder: "in den Feldern", alle: "alle im Kampf", "alle-sc": "alle SCs", niedrigste: `SC mit niedrigster ${CONFIG.DND5E.abilities[n]?.label ?? n}`,
    radius: `bis ${ft} ft um ${n}`, ausserhalb: `weiter als ${ft} ft von ${n}`}[art] ?? t.ziel;
  return `${wer}: ${was}`;
}
const sfInfo = a => [...(a.teile ?? []).map(sfTeilText), a.heilen ? `${a.heilen.wen} heilen ${a.heilen.formula}` : "", a.spawn ? `leere Felder: ${a.spawn.actor}` : "", a.notiz ?? ""].filter(Boolean).join("<br>");

async function sfFelder(a, combat) {
  const f = a.felder; if (!f) return [];
  const gs = canvas.grid.size, dist = canvas.grid.distance, punkte = [];
  if (f.platz === "klick") {
    for (let i = 0; i < f.anzahl; i++) {
      ui.notifications.info(`${a.name}: Stelle ${i + 1}/${f.anzahl} auf der Karte anklicken`);
      punkte.push(await new Promise(res => canvas.stage.once("pointerdown", ev => res(ev.getLocalPosition(canvas.stage)))));
    }
  } else if (f.platz?.startsWith("nahe:")) {
    const [, n, ft] = f.platz.split(":"), t = sfToken(n, combat) ?? sfSC(combat)[0];
    for (let i = 0; i < f.anzahl; i++) { const w = Math.random() * 2 * Math.PI, d = (0.4 + 0.6 * Math.random()) * Number(ft) / dist * gs; punkte.push(canvas.grid.getCenterPoint({x: t.center.x + Math.cos(w) * d, y: t.center.y + Math.sin(w) * d})); }
  } else {
    const sc = sfSC(combat).sort(() => Math.random() - 0.5);
    for (let i = 0; i < f.anzahl; i++) punkte.push(sc.length ? {...sc[i % sc.length].center} : {...canvas.dimensions.rect.center});
  }
  return canvas.scene.createEmbeddedDocuments("Region", punkte.map(p => ({name: `⚠ ${a.name}`, color: a.farbe ?? "#9b30ff", visibility: CONST.REGION_VISIBILITY.ALWAYS,
    shapes: [{type: "circle", x: p.x, y: p.y, radius: f.radius / dist * gs}], flags: {[ID]: {feld: {aktion: a.id, combat: combat.id, hinweis: a.tell}}}})));
}

function sfZiele(t, combat, felder) {
  const alle = combat.combatants.map(c => c.token?.object).filter(o => o && !o.document.hidden && (o.actor?.system.attributes?.hp?.value ?? 1) > 0);
  const z = t.ziel ?? "felder";
  if (z === "felder") return alle.filter(o => felder.some(r => r.testPoint({x: o.center.x, y: o.center.y, elevation: o.document.elevation})));
  if (z === "alle") return alle;
  if (z === "alle-sc") return sfSC(combat);
  if (z.startsWith("niedrigste:")) { const ab = z.split(":")[1]; return sfSC(combat).sort((x, y) => x.actor.system.abilities[ab].value - y.actor.system.abilities[ab].value).slice(0, 1); }
  const [art, n, ft, max = 999] = z.split(":"), q = sfToken(n, combat);
  if (!q) return [];
  return alle.filter(o => o !== q && (art === "radius" ? sfAbstand(q, o) <= Number(ft) : sfAbstand(q, o) > Number(ft) && sfAbstand(q, o) <= Number(max)));
}

// Pro Ziel ein eigener Midi-Ablauf, alle parallel; Schaden einmal für alle. Wartet ein Ablauf lange, fragt Midi
// den Spieler meist nach einem optionalen Bonus (z.B. Dark One's Own Luck) – das ist kein Hänger.
async function sfTeil(t, a, ziele) {
  if (!ziele.length) return [];
  const umg = game.actors.getName(UMGEBUNG), st = CONFIG.statusEffects.find(s => s.id === t.status);
  const eff = t.status ? {name: `${a.name}: ${game.i18n.localize(st?.name ?? t.status)}`, img: st?.img, statuses: [t.status], transfer: false,
    duration: {seconds: t.dauer ?? 60}, changes: t.overtime ? [{key: "flags.midi-qol.OverTime", mode: 0, value: t.overtime}] : []} : null;
  if (!t.save) { // ohne Rettungswurf: Zustand direkt
    if (eff) for (const o of ziele) await o.actor.createEmbeddedDocuments("ActiveEffect", [{...eff, origin: umg?.uuid}]);
    return ziele;
  }
  const dmg = t.schaden ? await new Roll(t.schaden.formula).evaluate() : null;
  if (dmg) await dmg.toMessage({speaker: {alias: a.name}, flavor: `${a.name}: Schaden (${game.i18n.localize(CONFIG.DND5E.damageTypes[t.schaden.type]?.label ?? t.schaden.type)})`});
  const eins = async o => {
    const aid = foundry.utils.randomID(), eid = foundry.utils.randomID();
    const item = new CONFIG.Item.documentClass({name: a.name, type: "feat", img: a.img ?? "icons/magic/nature/root-vine-entangled-hands.webp", effects: eff ? [{...eff, _id: eid}] : [],
      system: {activities: {[aid]: {_id: aid, type: "save", name: "Rettungswurf", save: {ability: [t.save.ability], dc: {calculation: "", formula: String(t.save.dc)}},
        damage: {onSave: t.onSave ?? "half", parts: dmg ? [{custom: {enabled: true, formula: String(dmg.total)}, types: [t.schaden.type]}] : []},
        effects: eff ? [{_id: eid, onSave: false}] : [], target: {affects: {type: "creature"}}}}}}, {parent: umg});
    const wf = await MidiQOL.completeActivityUse(item.system.activities.get(aid), {midiOptions: {targetUuids: [o.document.uuid], ignoreUserTargets: true}});
    return wf?.failedSaves?.size ? o : null;
  };
  return (await Promise.all(ziele.map(eins))).filter(Boolean);
}

async function sfAnkuendigen(a, combat, wer) {
  await ChatMessage.create({speaker: {alias: wer ?? "Schlachtfeld"}, content: `<p><b>⚠</b> <i>${a.tell}</i></p>`});
  await sfFelder(a, combat);
  await sfFlüstern(`<b>⚡ ${a.name}</b> (${wer ? `Anfang des nächsten Zugs von ${wer}` : "Anfang der nächsten Runde"})<br><b>Lösung:</b> ${a.loesung}<br>${sfInfo(a)}`);
}

async function sfAufloesen(a, combat) {
  const felder = sfFelderVon(a, combat);
  const wahl = await foundry.applications.api.DialogV2.wait({window: {title: `⚡ ${a.name}`}, position: {width: 400},
    content: `<p><b>Lösung:</b> ${a.loesung}</p><p>${sfInfo(a)}</p>`, rejectClose: false,
    buttons: [{action: "los", label: "Auslösen", icon: "fa-solid fa-bolt", default: true}, {action: "nein", label: "Abgewendet", icon: "fa-solid fa-shield"}]});
  if (wahl !== "los") { await canvas.scene.deleteEmbeddedDocuments("Region", felder.map(r => r.id)); return sfFlüstern(`⚡ <b>${a.name}</b>: abgewendet.`); }
  for (const t of a.teile ?? []) {
    const fail = await sfTeil(t, a, sfZiele(t, combat, felder));
    if (t.infektion && fail.length) await sfFlüstern(`🍄 <b>${a.name}</b>: Infektionsereignis verfehlt, +1 Sporenstufe: ${fail.map(o => o.name).join(", ")}`);
  }
  if (a.heilen) for (const c of combat.combatants.filter(c => c.token?.name?.includes(a.heilen.wen) && c.actor)) {
    const r = await new Roll(a.heilen.formula).evaluate();
    await c.actor.applyDamage([{value: r.total, type: "healing"}]);
    await sfFlüstern(`💚 ${c.name} heilt ${r.total} (${a.name})`);
  }
  if (a.spawn) {
    const akt = game.actors.getName(a.spawn.actor);
    const freund = canvas.tokens.placeables.filter(o => o.actor?.type === "character" || o.document.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY);
    for (const r of felder.filter(r => !freund.some(o => r.testPoint({x: o.center.x, y: o.center.y, elevation: o.document.elevation})))) {
      if (!akt) break;
      const s = r.shapes[0], td = await akt.getTokenDocument({x: s.x - canvas.grid.size / 2, y: s.y - canvas.grid.size / 2});
      const [neu] = await canvas.scene.createEmbeddedDocuments("Token", [td.toObject()]);
      const [k] = await combat.createEmbeddedDocuments("Combatant", [{tokenId: neu.id, sceneId: canvas.scene.id, actorId: akt.id}]);
      await combat.rollInitiative([k.id]);
    }
  }
  if (a.notiz) await sfFlüstern(`⚡ <b>${a.name}</b>: ${a.notiz}`);
  if (a.bleibt) for (const r of felder) await r.update({[`flags.${ID}.feld.hinweis`]: a.bleibt});
  else await canvas.scene.deleteEmbeddedDocuments("Region", felder.map(r => r.id));
}

Hooks.on("updateCombat", async (combat, ch) => {
  if (!sfIstGM() || !combat.started || !("turn" in ch || "round" in ch)) return;
  const sf = combat.getFlag(ID, "sf"); if (!sf) return;
  const neu = {}, tun = []; // Zustand zuerst speichern, dann ausführen (sonst doppelt, solange das DM-Fenster offen ist)
  // Bosse: Zugende des vorigen Kämpfers, dann Zuganfang des aktuellen
  const vorher = combat.combatants.get(combat.previous?.combatantId), jetzt = combat.combatant;
  for (const b of (sfDaten().bosse ?? []).filter(b => sf.bosse?.includes(b.id))) {
    const st = foundry.utils.deepClone(sf.boss?.[b.id] ?? {n: 0, offen: null});
    if (vorher?.token?.name?.includes(b.token) && vorher.id !== jetzt?.id) {
      st.n++;
      const a = b.aktionen[b.wiederholen ? (st.n - 1) % b.aktionen.length : st.n - 1];
      if (a && !st.offen) { st.offen = a.id; tun.push(() => sfAnkuendigen(a, combat, vorher.name)); }
    }
    if (jetzt?.token?.name?.includes(b.token) && st.offen) {
      const a = b.aktionen.find(x => x.id === st.offen); st.offen = null;
      if (a) tun.unshift(() => sfAufloesen(a, combat));
    }
    neu[`boss.${b.id}`] = st;
  }
  // Allgemeine/geplante Aktionen: Runde 2 Ankündigung, Runde 3 Auflösung, Runde 4 die nächste ...
  if ("round" in ch && combat.round >= 2 && combat.round > (sf.runde ?? 1)) {
    neu.runde = combat.round;
    const r = combat.round - 2, liste = sf.aktionen ?? [];
    const a = sfAktion(liste[Math.floor(r / 2)]);
    if (a) tun.push(() => r % 2 ? sfAufloesen(a, combat) : sfAnkuendigen(a, combat));
  }
  if (!Object.keys(neu).length) return;
  await combat.update(Object.fromEntries(Object.entries(neu).map(([k, v]) => [`flags.${ID}.sf.${k}`, v])));
  for (const f of tun) try { await f(); } catch (err) { console.error(ID, "Schlachtfeld", err); ui.notifications.error(`Schlachtfeld-Aktion: ${err.message}`); }
});
Hooks.on("deleteCombat", combat => {
  if (!sfIstGM() || !canvas.scene) return;
  const ids = canvas.scene.regions.filter(r => r.flags?.[ID]?.feld?.combat === combat.id).map(r => r.id);
  if (ids.length) canvas.scene.deleteEmbeddedDocuments("Region", ids);
});

// Kampfstart mit Auswahlfenster: wer kämpft mit, welche Schlachtfeld-Aktionen. Kampf läuft → v1 (Rückfrage, beenden, Fernbedienung).
async function kampf() {
  const v1 = game.macros.getName("KI – Kampf starten/beenden");
  if (game.combat) return v1.execute();
  const toks = canvas.tokens.placeables.filter(t => t.actor);
  if (!toks.length) return ui.notifications.warn("Keine Tokens auf der Szene.");
  const esc = foundry.utils.escapeHTML, d = sfDaten();
  const sc = t => t.actor.type === "character" && t.actor.hasPlayerOwner;
  const feind = t => t.document.disposition === CONST.TOKEN_DISPOSITIONS.HOSTILE;
  const tot = t => (t.actor.system.attributes?.hp?.value ?? 1) <= 0;
  // vorgehakt: SCs, Begleiter der Spieler (z.B. Schnabel), markierte und sichtbare Gegner – Tote (0 TP) nie
  const vor = t => !tot(t) && (sc(t) || t.controlled || (t.actor.hasPlayerOwner && !feind(t)) || (feind(t) && !t.document.hidden));
  const box = (name, an, inhalt) => `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="${name}" ${an ? "checked" : ""}>${inhalt}</label>`;
  const zeile = t => box(t.id, vor(t), `<img src="${t.document.texture.src}" width="28" height="28" style="border:0">${esc(t.name)}${t.document.hidden ? " <i>(versteckt)</i>" : ""}${tot(t) ? " <i>(0 TP)</i>" : ""}`);
  const akt = a => box(`sf__${a.id}`, false, `<span title="${esc(a.tell)}">${esc(a.name)}</span>`);
  const bosse = (d.bosse ?? []).filter(b => toks.some(t => t.name.includes(b.token)));
  const teile = [["Spielercharaktere", toks.filter(sc).map(zeile)], ["Gegner", toks.filter(t => !sc(t) && feind(t)).map(zeile)], ["Andere", toks.filter(t => !sc(t) && !feind(t)).map(zeile)],
    ["Boss-Ankündigungen (Ende Zug → Anfang nächster Zug)", bosse.map(b => box(`boss__${b.id}`, true, `${esc(b.token)}: ${b.aktionen.map(a => esc(a.name)).join(" → ")}${b.wiederholen ? " → …" : ""}`))],
    [`Schlachtfeld-Aktionen ${esc(d.sitzung ?? "")} (geplant)`, (d.aktionen ?? []).map(akt)], ["Schlachtfeld-Aktionen (allgemein)", SF_ALLGEMEIN.map(akt)]];
  const wahl = await foundry.applications.api.DialogV2.prompt({window: {title: "Wer kämpft mit?"}, position: {width: 420},
    content: `<div style="max-height:65vh;overflow:auto">${teile.filter(g => g[1].length).map(([n, l]) => `<h4>${n}</h4>${l.join("")}`).join("")}
      <p><small>Erste Schlachtfeld-Aktion: Ankündigung ganz am Anfang von Runde 2, Auflösung Anfang Runde 3, dann die nächste.</small></p></div>`,
    ok: {label: "Kampf starten", callback: (ev, btn) => new foundry.applications.ux.FormDataExtended(btn.form).object}, rejectClose: false});
  if (!wahl) return;
  const ids = toks.filter(t => wahl[t.id]).map(t => t.id);
  if (!ids.length) return ui.notifications.warn("Niemand ausgewählt.");
  canvas.tokens.releaseAll();
  for (const t of toks) if (ids.includes(t.id) && !sc(t)) t.control({releaseOthers: false});
  await v1.execute(); // nimmt Markierte + alle SCs, würfelt NSC-Initiative, startet automatisch
  const c = game.combat; if (!c) return;
  const raus = c.combatants.filter(k => !ids.includes(k.tokenId));
  if (raus.length) await c.deleteEmbeddedDocuments("Combatant", raus.map(k => k.id));
  const sf = {aktionen: Object.keys(wahl).filter(k => k.startsWith("sf__") && wahl[k]).map(k => k.slice(4)), bosse: Object.keys(wahl).filter(k => k.startsWith("boss__") && wahl[k]).map(k => k.slice(6))};
  if (sf.aktionen.length || sf.bosse.length) await c.setFlag(ID, "sf", sf);
}
Hooks.once("ready", () => Object.assign(game.modules.get(ID).api ??= {}, {kampf}));
