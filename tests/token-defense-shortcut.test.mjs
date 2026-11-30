import test from "node:test";
import assert from "node:assert/strict";
import { registerCombatTokenHUD, toggleSelectedTokenDefenses } from "../module/token-combat-hud.mjs";

test("le raccourci V est modifiable et ne se répète pas quand la touche est maintenue", () => {
    let binding;
    globalThis.game = { keybindings: { register(scope, key, value) { binding = { scope, key, ...value }; } } };
    globalThis.Hooks = { on() {} };
    registerCombatTokenHUD();
    assert.equal(binding.scope, "arcane-advent");
    assert.deepEqual(binding.editable, [{ key: "KeyV" }]);
    assert.equal(binding.repeat, false);
    assert.equal(binding.onDown, toggleSelectedTokenDefenses);
});

test("V ouvre le HUD du personnage sélectionné et rafraîchit le HUD déjà ouvert", async () => {
    const token = { actor: { type: "character" }, isOwner: true };
    const calls = [];
    const hud = { rendered: false, async bind(value) { calls.push("bind"); this.object = value; this.rendered = true; },
        async render() { calls.push("render"); } };
    globalThis.game = { user: { isGM: false } };
    globalThis.canvas = { ready: true, tokens: { active: true, controlled: [token] }, hud: { token: hud } };
    assert.equal(toggleSelectedTokenDefenses(), true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(hud.object, token);
    assert.equal(toggleSelectedTokenDefenses(), true);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ["bind", "render"]);
    canvas.tokens.controlled = [];
    assert.equal(toggleSelectedTokenDefenses(), true);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ["bind", "render", "render"]);
    canvas.tokens.controlled = [token, token];
    assert.equal(toggleSelectedTokenDefenses(), false);
    canvas.tokens.controlled = [token]; token.isOwner = false;
    assert.equal(toggleSelectedTokenDefenses(), false);
    token.isOwner = true; token.actor.type = "storage";
    assert.equal(toggleSelectedTokenDefenses(), false);
    canvas.tokens.active = false;
    assert.equal(toggleSelectedTokenDefenses(), false);
});
