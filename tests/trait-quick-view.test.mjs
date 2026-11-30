import test from "node:test";
import assert from "node:assert/strict";
import { activeCharacterEffects } from "../module/character-effects.mjs";

globalThis.Item = class {};
globalThis.Actor = class {};
globalThis.foundry = {
    abstract: { TypeDataModel: class {} },
    data: { fields: {} },
    applications: {
        sheets: { ActorSheetV2: class { async _prepareContext() { return {}; } } },
        api: { HandlebarsApplicationMixin: Base => Base }
    }
};

const { ArcaneCharacterSheet } = await import("../module/applications/actor/character-sheet.mjs");
const { ArcaneActor } = await import("../module/documents/actor.mjs");

function fixture(editable = true) {
    const trait = {
        id: "dragon", type: "trait", name: "Enfant de Dragon", sort: 1,
        system: {
            description: "Exceptions conservées", requirements: "Ancienne note conservée",
            effectActivation: { enabled: true, mode: "conditions" }, conditionMatch: "any",
            effectRules: {
                force: { kind: "stat", target: "strength", amount: 2, coefficient: 1, enabled: true },
                save: { kind: "roll", scope: "save", advantage: true, enabled: false }
            },
            conditions: {
                manual: { kind: "manual", label: "Transformation", enabled: true },
                automatic: { kind: "automatic", metric: "pdc", operator: "<", value: 5 }
            }
        }
    };
    const keys = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
    const system = {
        identity: {}, abilities: Object.fromEntries(keys.map(key => [key, { value: 10, modifier: 0 }])),
        savingThrows: Object.fromEntries(keys.map(key => [key, { mastery: 0, total: 0 }])),
        defense: { zones: {}, shieldBonus: 0 }, deathSaves: {},
        consciousness: { value: 10, max: 20, effectiveMax: 20 },
        fever: { value: 0, max: 5, effectiveMax: 5 },
        consciousnessDice: { value: 1, max: 1, effectiveMax: 1 },
        modifierTotals: {}, manualModifiers: {}, trackers: {},
        encumbrance: { stage: "free", carried: 0, maximum: 100, percentage: 0 }
    };
    const sheet = Object.create(ArcaneCharacterSheet.prototype);
    Object.defineProperty(sheet, "isEditable", { value: editable });
    sheet.actor = {
        items: [trait], system, getFlag: () => true,
        inventory: { roots: [], totalWeight: 0 },
        async createEmbeddedDocuments(type, documents) { return { type, documents }; }
    };
    const open = {
        "details[data-source-effects][open]": [{ dataset: { sourceEffects: trait.id } }],
        "details[data-source-conditions][open]": [{ dataset: { sourceConditions: trait.id } }]
    };
    sheet.element = { querySelector: () => null, querySelectorAll: selector => open[selector] ?? [] };
    return { sheet, trait };
}

test("les Traits exposent leurs effets et critères avec leurs états et conservent les volets ouverts", async () => {
    const { sheet, trait } = fixture();
    const before = structuredClone(trait);
    const context = await sheet._prepareContext({});
    const view = context.traits[0];
    assert.equal(view.effectsOpen, true);
    assert.equal(view.conditionsOpen, true);
    assert.equal(view.effectCount, 2);
    assert.equal(view.effectActive, true);
    assert.match(view.effectEntries[0].summary, /Force.*\+2/);
    assert.equal(view.effectEntries[0].status, "Actif");
    assert.equal(view.effectEntries[1].status, "Désactivé");
    assert.deepEqual(view.conditionEntries.map(entry => entry.satisfied), [true, false]);
    assert.deepEqual(view.conditionEntries.map(({ label, manual }) => ({ label, manual })), [
        { label: "Transformation", manual: true }, { label: "Condition automatique", manual: false }
    ]);
    assert.ok(view.conditionEntries.every(entry => !("summary" in entry)));
    assert.equal(view.effectEntries[0].active, true);
    assert.equal(view.effectEntries[1].active, false);
    assert.deepEqual(trait, before);
});

test("les volets restent consultables sans édition et gèrent un Trait sans effets ni critères", async () => {
    const { sheet, trait } = fixture(false);
    trait.system.effectRules = {};
    trait.system.conditions = {};
    const context = await sheet._prepareContext({});
    assert.equal(context.canEditState, false);
    assert.deepEqual(context.traits[0].effectEntries, []);
    assert.deepEqual(context.traits[0].conditionEntries, []);
    assert.equal(context.traits[0].effectActive, false);
});

test("le bouton de création lie immédiatement la nouvelle Aptitude au Trait et respecte les permissions", async () => {
    const { sheet, trait } = fixture();
    sheet.actor.items.get = id => sheet.actor.items.find(item => item.id === id);
    const created = [];
    sheet.actor.createEmbeddedDocuments = async (type, documents) => created.push({ type, documents });
    const action = ArcaneCharacterSheet.DEFAULT_OPTIONS.actions.createLinkedAptitude;
    await action.call(sheet, null, { dataset: { traitId: trait.id } });
    assert.equal(created.length, 1);
    assert.equal(created[0].type, "Item");
    assert.equal(created[0].documents[0].type, "aptitude");
    assert.equal(created[0].documents[0].system.traitId, trait.id);
    await action.call({ isEditable: false }, null, { dataset: { traitId: trait.id } });
    assert.equal(created.length, 1);
});

for (const [actionName, itemType, dataKey, rowAttribute] of [
    ["goToLinkedTrait", "trait", "traitId", "data-trait-row"],
    ["goToLinkedAptitude", "aptitude", "itemId", "data-aptitude-row"]
]) {
    test(`${actionName} rejoint la bonne carte, même sans permission d’édition`, () => {
        const item = { id: "linked-item", type: itemType };
        const calls = [];
        const sheet = {
            isEditable: false,
            actor: { items: new Map([[item.id, item]]) },
            element: {
                querySelector(selector) {
                    assert.equal(selector, `[${rowAttribute}="${item.id}"]`);
                    return { scrollIntoView: options => calls.push(options) };
                }
            }
        };
        const action = ArcaneCharacterSheet.DEFAULT_OPTIONS.actions[actionName];
        action.call(sheet, null, { dataset: { [dataKey]: item.id } });
        assert.deepEqual(calls, [{ behavior: "smooth", block: "nearest" }]);

        // Un élément disparu ou d’un autre type ne doit pas déclencher de navigation.
        action.call(sheet, null, { dataset: { [dataKey]: "missing" } });
        item.type = "weapon";
        action.call(sheet, null, { dataset: { [dataKey]: item.id } });
        assert.equal(calls.length, 1);

        item.type = itemType;
        sheet.element.querySelector = () => null;
        assert.doesNotThrow(() => action.call(sheet, null, { dataset: { [dataKey]: item.id } }));
    });
}

test("les récapitulatifs montrent l’état individuel des effets selon leur sélection de conditions", async () => {
    const { sheet, trait } = fixture();
    trait.system.effectRules.force.conditionMode = "selected";
    trait.system.effectRules.force.conditionIds = ["automatic"];
    trait.system.effectRules.save.enabled = true;
    trait.system.effectRules.save.conditionMode = "selected";
    trait.system.effectRules.save.conditionIds = ["manual"];
    const aptitude = linkedAptitude(trait);
    sheet.actor.items.push(aptitude);
    const context = await sheet._prepareContext({});
    for (const view of [context.traits[0], context.aptitudes[0]]) {
        assert.equal(view.effectActive, true);
        assert.deepEqual(view.effectEntries.map(rule => rule.active), [false, true]);
        assert.deepEqual(view.effectEntries.map(rule => rule.status), ["Inactif", "Actif"]);
        assert.ok(view.effectEntries.every(rule => rule.enabled));
    }
});

function linkedAptitude(trait) {
    return {
        ...structuredClone(trait), id: "torrent", type: "aptitude", name: "Torrent Ailé",
        system: {
            ...structuredClone(trait.system), category: "technique", traitId: trait.id, level: 3, showOptions: {},
            effectDuration: { enabled: false, remaining: 0, unit: "turns" },
            recoveryCounter: { remaining: 0, max: 0, unit: "turns" },
            castingCounter: { remaining: 0, max: 0, unit: "turns" },
            chargeCounter: { remaining: 0, max: 0 }, rolls: {}, targeting: { mode: "self" }
        }
    };
}

test("Traits et Aptitudes partagent les mêmes récapitulatifs sans exposer les critères automatiques", async () => {
    const { sheet, trait } = fixture();
    trait.system.conditions.automatic.label = "Danger imminent";
    trait.system.effectRules.stealth = {
        kind: "roll", scope: "skill", skill: "Discrétion", ability: "dexterity",
        label: "Avantage en Discrétion", advantage: true, enabled: true
    };
    const aptitude = linkedAptitude(trait);
    sheet.actor.items.push(aptitude);
    const before = structuredClone(sheet.actor.items);
    sheet.element.querySelectorAll = selector => {
        if (selector === "details[data-source-effects][open]") return [{ dataset: { sourceEffects: aptitude.id } }];
        if (selector === "details[data-source-conditions][open]") return [{ dataset: { sourceConditions: trait.id } }];
        return [];
    };
    const context = await sheet._prepareContext({});
    const traitView = context.traits[0], aptitudeView = context.aptitudes[0];
    assert.deepEqual(aptitudeView.effectEntries, traitView.effectEntries);
    assert.equal(traitView.effectEntries[2].label, "Avantage en Discrétion");
    assert.equal(traitView.effectEntries[2].summary, "Dextérité · Discrétion · Avantage");
    assert.deepEqual(aptitudeView.conditionEntries, traitView.conditionEntries);
    assert.equal(aptitudeView.conditionEntries[1].label, "Danger imminent");
    assert.equal(aptitudeView.effectsOpen, true);
    assert.equal(traitView.effectsOpen, false);
    assert.equal(aptitudeView.conditionsOpen, false);
    assert.equal(traitView.conditionsOpen, true);
    assert.deepEqual(sheet.actor.items, before);
});

for (const type of ["trait", "aptitude"]) {
    test(`la bascule manuelle d’un ${type} met à jour seulement son critère et recalcule son état`, async () => {
        const { sheet, trait } = fixture();
        const source = type === "trait" ? trait : linkedAptitude(trait);
        if (type === "aptitude") sheet.actor.items.push(source);
        sheet.actor.items.get = id => sheet.actor.items.find(item => item.id === id);
        const writes = [];
        source.update = async changes => {
            writes.push(changes);
            source.system.conditions.manual.enabled = changes["system.conditions.manual.enabled"];
        };
        const action = ArcaneCharacterSheet.DEFAULT_OPTIONS.actions.toggleManualCondition;
        const target = { dataset: { itemId: source.id, conditionId: "manual" } };
        const view = context => (type === "trait" ? context.traits : context.aptitudes)[0];
        for (const expected of [false, true]) {
            await action.call(sheet, null, target);
            assert.deepEqual(writes.at(-1), { "system.conditions.manual.enabled": expected });
            const context = await sheet._prepareContext({});
            assert.equal(view(context).conditionEntries[0].satisfied, expected);
            assert.equal(view(context).effectActive, expected);
        }
        await action.call({ isEditable: false }, null, target);
        await action.call(sheet, null, { dataset: { itemId: source.id, conditionId: "automatic" } });
        await action.call(sheet, null, { dataset: { itemId: source.id, conditionId: "missing" } });
        await action.call(sheet, null, { dataset: { itemId: "missing", conditionId: "manual" } });
        source.type = "object";
        await action.call(sheet, null, target);
        assert.equal(writes.length, 2);
    });
}

for (const type of ["trait", "aptitude"]) {
    test(`la bascule d’effet d’un ${type} conserve ses autres effets et ses conditions d’activation`, async () => {
        const { sheet, trait } = fixture();
        const source = type === "trait" ? trait : linkedAptitude(trait);
        if (type === "aptitude") sheet.actor.items.push(source);
        sheet.actor.items.get = id => sheet.actor.items.find(item => item.id === id);
        for (const rule of Object.values(source.system.effectRules)) {
            rule.activationMode = "conditions";
            rule.conditionIds = ["manual", "automatic"];
            rule.conditionMatch = "any";
        }
        const writes = [];
        source.update = async changes => {
            writes.push(changes);
            for (const [path, value] of Object.entries(changes)) {
                const match = /^system\.effectRules\.(force|save)\.enabled$/.exec(path);
                assert.ok(match, "La bascule ne doit modifier que l’activation d’un effet existant");
                source.system.effectRules[match[1]].enabled = value;
            }
        };
        const action = ArcaneCharacterSheet.DEFAULT_OPTIONS.actions.toggleEffectRule;
        const target = id => ({ dataset: { itemId: source.id, effectId: id } });
        const view = context => (type === "trait" ? context.traits : context.aptitudes)[0];
        const sourceState = structuredClone(source.system.effectActivation);
        const conditions = structuredClone(source.system.conditions);
        for (const [id, expected] of [["force", false], ["save", true], ["force", true], ["save", false]]) {
            await action.call(sheet, null, target(id));
            assert.deepEqual(writes.at(-1), { [`system.effectRules.${id}.enabled`]: expected });
            assert.equal(activeCharacterEffects(sheet.actor).some(rule => rule.sourceId === source.id && rule.id === id), expected);
            const sourceView = view(await sheet._prepareContext({}));
            const entry = sourceView.effectEntries.find(rule => rule.id === id);
            assert.equal(entry.enabled, expected);
            assert.equal(entry.active, expected);
            assert.equal(sourceView.effectActive, sourceView.effectEntries.some(rule => rule.active));
        }
        assert.deepEqual(source.system.effectActivation, sourceState);
        assert.deepEqual(source.system.conditions, conditions);

        // Un effet activé reste soumis aux conditions de sa source.
        source.system.conditions.manual.enabled = false;
        await action.call(sheet, null, target("save"));
        const entries = view(await sheet._prepareContext({})).effectEntries;
        assert.equal(entries.find(rule => rule.id === "save").enabled, true);
        assert.equal(entries.find(rule => rule.id === "save").active, false);
        assert.equal(activeCharacterEffects(sheet.actor).some(rule => rule.sourceId === source.id), false);

        // Une ancienne règle sans champ enabled se comporte comme une règle activée.
        delete source.system.effectRules.force.enabled;
        await action.call(sheet, null, target("force"));
        assert.equal(source.system.effectRules.force.enabled, false);
        const count = writes.length;
        await action.call({ isEditable: false }, null, target("force"));
        await action.call(sheet, null, target("missing"));
        await action.call(sheet, null, { dataset: { itemId: "missing", effectId: "force" } });
        source.type = "object";
        await action.call(sheet, null, target("force"));
        assert.equal(writes.length, count);
    });
}

test("réactiver un ancien effet manuel reprend ses réglages individuels et l’affranchit du verrou commun", async () => {
    const { sheet, trait } = fixture();
    trait.system.effectActivation = { mode: "manual", enabled: false, active: false };
    sheet.actor.items.get = id => id === trait.id ? trait : null;
    let changes;
    trait.update = async updates => { changes = updates; };
    const action = ArcaneCharacterSheet.DEFAULT_OPTIONS.actions.toggleEffectRule;
    await action.call(sheet, null, { dataset: { itemId: trait.id, effectId: "force" } });
    assert.equal(changes["system.effectRules.force.enabled"], true);
    assert.equal(changes["system.effectRules.force.activationMode"], "always");
    assert.equal(changes["system.effectRules.force.conditionMode"], "selected");
    assert.ok(!Object.keys(changes).some(key => key.startsWith("system.effectActivation")));
});

test("le bouton Blocage expose les statistiques réelles et suit les changements du personnage et de son équipement", async () => {
    const { sheet } = fixture();
    const sword = { id: "sword", name: "Épée", type: "weapon", system: {
        equipped: true, weaponClass: "Épée", properties: new Set(["guard"]), damageTypes: new Set()
    } };
    const expertise = { id: "expertise", type: "expertise", name: "Épéiste", system: {
        domain: "weaponClass", classes: ["Épée"], propertyFilters: { guard: "required" }, bonus: 2
    } };
    sheet.actor.items.push(sword, expertise);
    sheet.actor.getWeaponAbilityData = () => ({ label: "Force", modifier: 2 });
    sheet.actor.getExpertiseBonus = ArcaneActor.prototype.getExpertiseBonus;
    sheet.actor.getGuardStatistics = ArcaneActor.prototype.getGuardStatistics;
    sheet.actor.system.abilities.strength.modifier = 2;
    sheet.actor.system.abilities.dexterity.modifier = 3;

    for (const stance of ["none", "dodge", "defend"]) {
        sheet.actor.system.defense.stance = stance;
        const context = await sheet._prepareContext({});
        assert.deepEqual(context.combatStances.map(({ key, selected }) => [key, selected]),
            [["dodge", stance === "dodge"], ["defend", stance === "defend"]]);
        assert.equal(context.guardAction.available, stance === "defend");
        assert.equal(context.guardAction.itemId, sword.id);
        assert.equal(context.guardAction.hasEquipment, true);
        assert.equal(context.guardAction.defense, 17);
        assert.ok(context.guardAction.title.includes("10 + FOR (+2) + DEX (+3) + Expertise (+2) = 17"));
        assert.match(context.guardAction.title, /Épée.*17.*\+7/);
    }
    sheet.actor.system.abilities.dexterity.modifier = 5;
    assert.equal((await sheet._prepareContext({})).guardAction.defense, 19);
    sheet.actor.system.abilities.strength.modifier = -2;
    assert.equal((await sheet._prepareContext({})).guardAction.defense, 15);
    expertise.system.bonus = 4;
    assert.equal((await sheet._prepareContext({})).guardAction.defense, 17);

    sword.system.equipped = false;
    const shield = { id: "shield", name: "Pavois", type: "shield", system: {
        equipped: true, guardEnabled: true, shieldClass: "Pavois", defenseBonus: 4
    } };
    sheet.actor.items.push(shield);
    sheet.actor.system.abilities.constitution.modifier = 3;
    expertise.system.domain = "shieldClass";
    expertise.system.classes = ["Pavois"];
    expertise.system.propertyFilters = {};
    const context = await sheet._prepareContext({});
    assert.equal(context.guardAction.defense, 19);
    assert.equal(context.guardAction.itemId, shield.id);
    assert.ok(context.guardAction.title.includes("10 + FOR (-2) + CON (+3) + Défense du bouclier (+4) + Expertise (+4) = 19"));
    shield.system.defenseBonus = 2;
    assert.equal((await sheet._prepareContext({})).guardAction.defense, 17);
    shield.system.equipped = false;
    const unavailable = await sheet._prepareContext({});
    assert.equal(unavailable.guardAction.available, false);
    assert.equal(unavailable.guardAction.itemId, "");
    assert.equal(unavailable.guardAction.hasEquipment, false);
    assert.equal(unavailable.guardAction.defense, undefined);
});

test("les récapitulatifs des Techniques affichent les quatre compteurs et leurs limites", async () => {
    const { sheet, trait } = fixture();
    const aptitude = linkedAptitude(trait);
    Object.assign(aptitude.system, {
        effectDuration: { enabled: true, remaining: 0, unit: "longRest" },
        recoveryCounter: { remaining: 1, max: 2, unit: "longRest" },
        chargeCounter: { remaining: 0, max: 2 }, castingCounter: { remaining: 2, max: 2, unit: "turns" }
    });
    sheet.actor.items.push(aptitude);
    const { aptitudes: [view] } = await sheet._prepareContext({});
    assert.equal(view.isTechnique, true);
    assert.equal(view.effectDuration.active, true);
    assert.equal(view.effectDuration.label, "Repos Long");
    assert.equal(view.effectDuration.canDecrease, false);
    assert.deepEqual(view.options.map(({ key, active, canDecrease, canIncrease }) =>
        [key, active, canDecrease, canIncrease]), [
        ["recovery", true, true, true], ["charge", true, false, true], ["casting", true, true, false]
    ]);
});
