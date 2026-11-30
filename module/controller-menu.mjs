import { equippedAttackShortcuts, hasUnarmedCombatStyle, unarmedDamage } from "./combat-shortcuts.mjs";
import { EFFECT_ABILITIES, activeCharacterEffects } from "./character-effects.mjs";
import { isInventoryItem } from "./inventory.mjs";

export const CONTROLLER_LABELS = Object.freeze({
    xbox: ["A", "B", "X", "Y"], playstation: ["✕", "○", "□", "△"],
    switch: ["B", "A", "Y", "X"], generic: ["Bouton 1", "Bouton 2", "Bouton 3", "Bouton 4"]
});

const branch = (id, label, children = []) => ({ id, label, children });
const leaf = (id, label, detail = "") => ({ id, label, detail });
const signed = value => Number(value) >= 0 ? `+${Number(value)}` : String(value);
const sorted = items => [...items].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));

function itemDetails(item) {
    const system = item.system;
    return branch(item.id, item.name, [
        branch(`${item.id}:rolls`, "Jets", Object.entries(system.rolls ?? {}).map(([id, roll]) =>
            leaf(id, roll.name || "Jet", roll.formula))),
        branch(`${item.id}:conditions`, "Conditions", Object.entries(system.conditions ?? {}).map(([id, rule]) =>
            leaf(id, rule.label || "Condition", rule.enabled ? "Active" : "Inactive"))),
        branch(`${item.id}:effects`, "Effets", Object.entries(system.effectRules ?? {}).map(([id, rule]) =>
            leaf(id, rule.label || "Effet", rule.enabled === false ? "Désactivé" : "Activé")))
    ]);
}

/** Read-only snapshot. No leaf contains a callback into an actor, roll or document update. */
export function buildControllerMenu(actor) {
    const items = sorted(actor.items ?? []);
    const weapons = equippedAttackShortcuts(actor).map(weapon => ({
        ...leaf(weapon.id, weapon.name), weapon: true,
        preview: [ ["Attaque", weapon.attack], ["Dégâts", weapon.formula],
            ["Prise", weapon.hasVersatile ? (weapon.twoHanded ? "Deux mains" : "Une main") : "—"] ]
    }));
    weapons.push({ ...leaf("improvised", "Attaque improvisée"), weapon: true, separator: true,
        preview: [["Dégâts", `1d4 ${signed(actor.system.abilities.strength.modifier)}`]] });
    if (!hasUnarmedCombatStyle(actor)) weapons.push({ ...leaf("unarmed", "Attaque au corps"), weapon: true,
        preview: [["Dégâts", String(unarmedDamage(actor).damage)]] });

    const inventory = items.filter(isInventoryItem), seen = new Set();
    function inventoryNode(item) {
        seen.add(item.id);
        const children = item.type === "container" ? inventory.filter(child =>
            child.system.containerId === item.id && !seen.has(child.id)).map(inventoryNode) : [];
        return branch(item.id, item.name, [...children,
            leaf(`${item.id}:equip`, item.system.equipped ? "Déséquiper" : "Équiper"),
            leaf(`${item.id}:transfer`, "Transférer"), leaf(`${item.id}:drop`, "Déposer")]);
    }
    const containers = new Set(inventory.filter(item => item.type === "container").map(item => item.id));
    const roots = inventory.filter(item => !containers.has(item.system.containerId)).map(inventoryNode);
    // Keep orphaned/cyclic legacy inventory reachable without recursing forever.
    for (const item of inventory) if (!seen.has(item.id)) roots.push(inventoryNode(item));
    const typeList = type => items.filter(item => item.type === type).map(itemDetails);
    const abilityList = save => Object.entries(EFFECT_ABILITIES).map(([key, label]) =>
        leaf(key, label, signed(save ? actor.system.savingThrows?.[key]?.total ?? 0
            : actor.system.abilities[key]?.modifier ?? 0)));
    return branch("root", actor.name, [
        branch("combat", "Combattre", [branch("attack", "Attaquer", weapons),
            branch("aptitudes", "Aptitudes", typeList("aptitude")),
            branch("spells", "Sorts", [branch("known", "Sorts connus"), branch("equipment", "Sorts de l’équipement")]),
            branch("consumables", "Objets — consommables")]),
        branch("stance", "Posture", [leaf("neutral", "Neutre"), leaf("dodge", "Esquive"), leaf("guard", "Garde"),
            branch("block", "Blocage", items.filter(item => item.system.equipped
                && (item.type === "shield" || (item.type === "weapon" && new Set(item.system.properties).has("guard"))))
                .map(item => leaf(item.id, item.name))),
            branch("wait", "Attente", [branch("before", "Avant une unité"), branch("after", "Après une unité")])]),
        branch("misc", "Divers", [branch("abilities", "Caractéristiques", abilityList(false)),
            branch("saves", "Sauvegardes", abilityList(true)),
            branch("skills", "Compétences", items.filter(item => item.type === "skill").map(item => leaf(item.id, item.name))),
            branch("traits", "Traits", typeList("trait")),
            branch("state", "État", [branch("effects", "Effets actifs", activeCharacterEffects(actor).map((rule, index) =>
                leaf(`effect:${index}`, rule.label || rule.sourceName || "Effet actif"))),
            branch("sources", "Conditions et effets", [...typeList("aptitude"), ...typeList("trait")]),
            branch("alterations", "Altérations", items.filter(item => item.type === "alteration").map(item => leaf(item.id, item.name))),
            branch("injuries", "Blessures", items.filter(item => item.type === "injury").map(item => leaf(item.id, item.name)))])]),
        branch("inventory", "Inventaire", roots), leaf("move", "Se déplacer")
    ]);
}

export class ControllerMenuState {
    constructor(root) { this.stack = [{ node: root, index: 0 }]; }
    get current() { return this.stack.at(-1); }
    get selected() { return this.current.node.children[this.current.index]; }
    move(delta) {
        const count = this.current.node.children.length;
        if (count) this.current.index = (this.current.index + delta + count) % count;
    }
    confirm() {
        if (this.selected?.children) {
            this.stack.push({ node: this.selected, index: 0 });
            return "opened";
        }
        return "preview";
    }
    back() { return this.stack.length > 1 ? (this.stack.pop(), true) : false; }
}

/** Standard Gamepad positions; label choice never remaps physical controls. */
export class ControllerMenuInput {
    constructor() { this.reset(); }
    reset() { this.previous = null; this.direction = 0; this.repeatAt = 0; }
    read(pad, now) {
        if (!pad || pad.mapping !== "standard") { this.reset(); return []; }
        const pressed = index => Boolean(pad.buttons[index]?.pressed || pad.buttons[index]?.value > 0.5);
        const buttons = [0, 1, 2, 3].map(pressed);
        const direction = pressed(12) ? -1 : pressed(13) ? 1
            : (pad.axes[1] < -0.6 ? -1 : pad.axes[1] > 0.6 ? 1 : 0);
        if (!this.previous) {
            this.previous = buttons; this.direction = direction; this.repeatAt = now + 350;
            return [];
        }
        const commands = buttons.flatMap((down, index) => down && !this.previous[index]
            ? [["confirm", "back", "damage", "bonus"][index]] : []);
        if (direction && (direction !== this.direction || now >= this.repeatAt)) {
            commands.unshift(direction < 0 ? "up" : "down");
            this.repeatAt = now + (direction !== this.direction ? 350 : 100);
        }
        this.previous = buttons; this.direction = direction;
        return commands;
    }
}
