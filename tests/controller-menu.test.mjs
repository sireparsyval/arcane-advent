import test from "node:test";
import assert from "node:assert/strict";
import { buildControllerMenu, ControllerMenuState, ControllerMenuInput, CONTROLLER_LABELS } from "../module/controller-menu.mjs";

export function fixture() {
    return { name: "Shéhéradrice", type: "character", isOwner: true,
        items: [{ id: "sword", name: "Grande épée", type: "weapon", system: { equipped: true,
            properties: new Set(["versatile"]), damageFormula: "1d8", versatile: { twoHanded: true, damageFormula: "1d12" } } }],
        system: { abilities: { strength: { modifier: 3 } }, effectRules: {} },
        getWeaponAbilityData: () => ({ key: "strength", modifier: 3 }), getExpertiseBonus: () => 2,
        update() { throw Error("No writes allowed"); }, rollWeaponAttack() { throw Error("No rolls allowed"); }
    };
}
const find = (root, id) => root.children.find(node => node.id === id);
test("controller menu reads equipped weapons and their current grip without changing documents", () => {
    const actor = fixture(), tree = buildControllerMenu(actor);
    const attacks = find(find(tree, "combat"), "attack").children;
    assert.deepEqual(attacks.map(node => node.id), ["sword", "improvised", "unarmed"]);
    assert.deepEqual(attacks[0].preview, [["Attaque", "+5"], ["Dégâts", "1d12"], ["Prise", "Deux mains"]]);
    actor.items[0].system.corporeal = true; actor.items[0].system.replacesUnarmed = true;
    assert.deepEqual(find(find(buildControllerMenu(actor), "combat"), "attack").children.map(node => node.id), ["sword", "improvised"]);
});
test("controller inventory preserves nesting and keeps orphaned or cyclic containers reachable", () => {
    const actor = fixture();
    actor.items = [
        { id: "bag", name: "Sac", type: "container", system: {} },
        { id: "child", name: "Pierre", type: "object", system: { containerId: "bag" } },
        { id: "orphan", name: "Orphelin", type: "object", system: { containerId: "gone" } },
        { id: "a", name: "A", type: "container", system: { containerId: "b" } },
        { id: "b", name: "B", type: "container", system: { containerId: "a" } }
    ];
    const tree = find(buildControllerMenu(actor), "inventory");
    assert.equal(find(tree, "bag").children[0].id, "child");
    assert.ok(find(tree, "orphan")); assert.equal(find(tree, "a").children[0].id, "b");
    const ids = []; const visit = node => { ids.push(node.id); node.children?.forEach(visit); }; visit(tree);
    assert.equal(ids.filter(id => id === "a").length, 1);
    assert.equal(ids.filter(id => id === "child").length, 1);
});
test("navigation wraps, retains parent selection and treats leaves as previews", () => {
    const state = new ControllerMenuState(buildControllerMenu(fixture()));
    state.move(-1); assert.equal(state.selected.id, "move"); assert.equal(state.confirm(), "preview");
    state.move(1); state.confirm(); state.confirm();
    assert.equal(state.stack.length, 3); assert.equal(state.selected.id, "sword");
    assert.equal(state.confirm(), "preview"); assert.equal(state.stack.length, 3);
    state.move(1); assert.equal(state.back(), true); assert.equal(state.selected.id, "attack");
    state.back(); assert.equal(state.back(), false);
});
test("empty branches can open and return without invalid selection", () => {
    const state = new ControllerMenuState({ children: [{ id: "empty", children: [] }] });
    state.confirm(); state.move(1); assert.equal(state.selected, undefined);
    assert.equal(state.confirm(), "preview"); assert.equal(state.back(), true);
});
function pad(buttons = [], axis = 0) {
    return { index: 0, connected: true, mapping: "standard", axes: [0, axis],
        buttons: Array.from({ length: 16 }, (_, index) => ({ pressed: buttons.includes(index) })) };
}
test("gamepad ignores held buttons on connection and requires a fresh press for confirm/back", () => {
    const input = new ControllerMenuInput();
    assert.deepEqual(input.read(pad([0]), 0), []); assert.deepEqual(input.read(pad([0]), 100), []);
    input.read(pad(), 110); assert.deepEqual(input.read(pad([0]), 120), ["confirm"]);
    assert.deepEqual(input.read(pad([1]), 130), ["back"]);
    input.read(null, 140); assert.deepEqual(input.read(pad([1]), 150), []);
});
test("gamepad repeats D-pad and stick navigation with a deadzone and delay", () => {
    const input = new ControllerMenuInput(); input.read(pad(), 0);
    assert.deepEqual(input.read(pad([13]), 1), ["down"]);
    assert.deepEqual(input.read(pad([13]), 200), []);
    assert.deepEqual(input.read(pad([13]), 351), ["down"]);
    assert.deepEqual(input.read(pad([13]), 400), []);
    assert.deepEqual(input.read(pad([13]), 451), ["down"]);
    assert.deepEqual(input.read(pad([], -0.8), 460), ["up"]);
    assert.deepEqual(input.read(pad([], 0.3), 470), []);
    assert.deepEqual(input.read({ ...pad([0]), mapping: "" }, 480), []);
});
test("all four legend styles preserve the same physical standard button positions", () => {
    assert.deepEqual(CONTROLLER_LABELS.xbox, ["A", "B", "X", "Y"]);
    assert.deepEqual(CONTROLLER_LABELS.playstation, ["✕", "○", "□", "△"]);
    assert.deepEqual(CONTROLLER_LABELS.switch, ["B", "A", "Y", "X"]);
    assert.equal(CONTROLLER_LABELS.generic[0], "Bouton 1");
});
