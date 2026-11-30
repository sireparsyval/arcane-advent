import { activeCharacterEffects } from "./character-effects.mjs";
import { bindDefenseReductionTooltips, DEFENSE_ZONE_LABELS } from "./defense-reductions.mjs";

const STANCES = ["none", "dodge", "defend"];
const MODES = ["normal", "advantage", "disadvantage"];
const STANCE_VIEWS = {
    none: ["Neutre", "fa-person"], dodge: ["Esquive", "fa-shoe-prints"], defend: ["Garde", "fa-shield-halved"]
};
const MODE_VIEWS = {
    normal: ["Neutre", "fa-minus"], advantage: ["Avantage", "fa-up-long"], disadvantage: ["Désavantage", "fa-down-long"]
};
const defenseVisibility = new WeakMap();
const pendingDefenseHUD = new WeakSet();
const defenseHUDTokens = new WeakMap();
const insetNameTokens = new WeakSet();

export function tokenDefensesDisplayed(token) { return insetNameTokens.has(token); }

export function clearDefenseNameInset(app) {
    const token = defenseHUDTokens.get(app);
    if (!token) return;
    defenseHUDTokens.delete(app);
    insetNameTokens.delete(token);
    token._layoutArcaneBars?.();
}

function updateDefenseNameInset(app, shown) {
    clearDefenseNameInset(app);
    const token = app.object;
    if (!shown || !token) return;
    defenseHUDTokens.set(app, token);
    insetNameTokens.add(token);
    token._layoutArcaneBars?.();
}

export async function toggleDefenseHUD(app, token) {
    if (!app || pendingDefenseHUD.has(app) || !["character", "npc"].includes(token?.actor?.type)) return;
    pendingDefenseHUD.add(app);
    try {
        const alreadyOpen = app.rendered && app.object === token;
        defenseVisibility.set(app, alreadyOpen ? !(defenseVisibility.get(app) ?? false) : true);
        if (alreadyOpen) await app.render({ force: true });
        else await app.bind(token);
    } finally { pendingDefenseHUD.delete(app); }
}

export function toggleSelectedTokenDefenses() {
    if (!canvas?.ready || !canvas.tokens?.active) return false;
    const selected = canvas.tokens.controlled ?? [];
    const hud = canvas.hud?.token;
    const token = selected.length === 1 ? selected[0] : selected.length === 0 && hud?.rendered ? hud.object : null;
    if (!hud || !["character", "npc"].includes(token?.actor?.type) || !(token.isOwner || game.user.isGM)) return false;
    void toggleDefenseHUD(hud, token).catch(error => ui.notifications.error(error.message));
    return true;
}

export function nextCombatState(value, states) {
    return states[(states.indexOf(value) + 1) % states.length];
}

export function stanceTokenIcon(actor) {
    if (!["character", "npc"].includes(actor?.type)) return null;
    return { dodge: "icons/svg/wingfoot.svg", defend: "icons/svg/shield.svg" }[actor.system?.defense?.stance] ?? null;
}

export function orderCombatTokenHUD(root) {
    const left = root.querySelector(".col.left"), right = root.querySelector(".col.right");
    if (!left || !right) return;
    root.querySelector('[data-action="config"]')?.remove();
    const effects = root.querySelector('[data-action="togglePalette"][data-palette="effects"]');
    if (effects) {
        const icon = root.ownerDocument.createElement("i");
        icon.className = "fa-solid fa-sparkles";
        icon.setAttribute("aria-hidden", "true");
        effects.replaceChildren(icon);
    }
    const move = (column, selector, palette) => {
        const button = root.querySelector(selector);
        if (button) column.append(button);
        if (palette) {
            const menu = root.querySelector(`.palette[data-palette="${palette}"]`);
            if (menu) column.append(menu);
        }
    };
    for (const [selector, palette] of [
        ['[data-action="combat"]'],
        ['[data-action="target"]'],
        ['[data-action="visibility"]'], ['[data-action="sort"]'], ['[data-action="locked"]']
    ]) move(left, selector, palette);
    for (const [selector, palette] of [
        ['[data-action="togglePalette"][data-palette="effects"]', "effects"], ['[data-aa-combat-control="mode"]'],
        ['[data-aa-combat-control="stance"]'], ['[data-aa-combat-control="defenses"]'],
        ['[data-action="togglePalette"][data-palette="movementActions"]', "movementActions"]
    ]) move(right, selector, palette);
}

export function renderCombatTokenHUD(app, html) {
    const root = html?.querySelector ? html : html?.[0];
    const actor = app.document?.actor;
    updateDefenseNameInset(app, Boolean(root && ["character", "npc"].includes(actor?.type) && defenseVisibility.get(app)));
    if (!root || !["character", "npc"].includes(actor?.type)) return;
    const right = root.querySelector(".col.right"), left = root.querySelector(".col.left");
    if (!right || !left) return;
    root.querySelectorAll("[data-aa-combat-control], .aa-token-defenses").forEach(element => element.remove());
    const editable = Boolean(actor.isOwner || game.user.isGM);
    const makeButton = (key, label, icon) => {
        const button = root.ownerDocument.createElement("button");
        button.type = "button"; button.className = "control-icon";
        button.dataset.aaCombatControl = key;
        button.title = label; button.setAttribute("aria-label", label);
        const image = root.ownerDocument.createElement("i");
        image.className = `fa-solid ${icon}`; image.setAttribute("aria-hidden", "true"); button.append(image);
        return button;
    };
    for (const [key, field, states, views, current] of [
        ["stance", "system.defense.stance", STANCES, STANCE_VIEWS, actor.system.defense?.stance ?? "none"],
        ["mode", "system.rollMode", MODES, MODE_VIEWS, actor.system.rollMode ?? "normal"]
    ]) {
        const [label, icon] = views[current] ?? views[states[0]];
        const next = nextCombatState(current, states);
        const button = makeButton(key, `${key === "stance" ? "Stance" : "Jets manuels"} : ${label} · Passer à ${views[next][0]}`, icon);
        if (key === "stance" && current === "dodge") {
            const image = root.ownerDocument.createElement("img");
            image.src = stanceTokenIcon(actor); image.alt = "";
            image.setAttribute("aria-hidden", "true");
            button.replaceChildren(image);
        }
        button.classList.toggle("active", current !== states[0]);
        button.disabled = !editable;
        button.addEventListener("click", async event => {
            event.preventDefault(); event.stopPropagation();
            if (button.disabled || !(actor.isOwner || game.user.isGM)) return;
            button.disabled = true;
            try {
                const value = key === "stance" ? actor.system.defense?.stance : actor.system.rollMode;
                await actor.update({ [field]: nextCombatState(value ?? states[0], states) });
            } catch (error) { ui.notifications.error(error.message); }
            finally { if (app.document?.actor === actor) app.render({ force: true }); }
        });
        right.append(button);
    }

    const shown = defenseVisibility.get(app) ?? false;
    const toggle = makeButton("defenses", `${shown ? "Masquer" : "Afficher"} les Défenses`, "fa-shield");
    toggle.classList.toggle("active", shown); toggle.setAttribute("aria-pressed", String(shown));
    right.append(toggle);
    toggle.addEventListener("click", event => {
        event.preventDefault(); event.stopPropagation();
        defenseVisibility.set(app, !shown);
        app.render({ force: true });
    });
    orderCombatTokenHUD(root);
    if (!shown) return;
    const panel = root.ownerDocument.createElement("div");
    panel.className = "aa-token-defenses";
    panel.setAttribute("aria-label", "Défenses du personnage");
    for (const [zone, label] of Object.entries(DEFENSE_ZONE_LABELS)) {
        const field = root.ownerDocument.createElement("label");
        field.className = "attribute"; field.dataset.defenseZone = zone;
        const name = root.ownerDocument.createElement("span"); name.textContent = label;
        const value = root.ownerDocument.createElement("input");
        value.type = "text"; value.readOnly = true;
        value.value = String(actor.system.defense?.zones?.[zone] ?? 0);
        value.setAttribute("aria-label", `Défense — ${label}`);
        field.append(name, value); panel.append(field);
    }
    const shields = Array.from(actor.items ?? []).filter(item => item.type === "shield" && item.system?.equipped);
    if (shields.length) {
        const shield = root.ownerDocument.createElement("span"); shield.dataset.defenseShield = "";
        shield.className = "aa-token-shield";
        shield.textContent = `Bouclier +${shields.reduce((sum, item) => sum + (Number(item.system.defenseBonus) || 0), 0)}`;
        panel.append(shield);
    }
    bindDefenseReductionTooltips(panel, actor.items ?? [], activeCharacterEffects(actor));
    root.append(panel);
}

export function registerCombatTokenHUD() {
    game.keybindings?.register("arcane-advent", "toggleTokenDefenses", {
        name: "Afficher / masquer les Défenses du personnage",
        hint: "Affiche ou masque les valeurs de Défense du personnage sélectionné. Ouvre son menu de jeton si nécessaire. Sélectionnez un seul personnage.",
        editable: [{ key: "KeyV" }],
        onDown: toggleSelectedTokenDefenses,
        repeat: false
    });
    Hooks.on("renderTokenHUD", renderCombatTokenHUD);
    Hooks.on("closeTokenHUD", clearDefenseNameInset);
    const refresh = actor => {
        if (!actor || !canvas?.ready) return;
        for (const token of canvas.tokens?.placeables ?? []) {
            if (token.actor === actor || token.actor?.uuid === actor.uuid) token.drawEffects();
        }
        const hud = canvas.hud?.token;
        if (hud?.rendered && (hud.document?.actor === actor || hud.document?.actor?.uuid === actor.uuid)) hud.render({ force: true });
    };
    Hooks.on("updateActor", refresh);
    for (const event of ["createItem", "updateItem", "deleteItem", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) {
        Hooks.on(event, document => refresh(document.parent?.documentName === "Actor" ? document.parent : document.parent?.actor));
    }
}
