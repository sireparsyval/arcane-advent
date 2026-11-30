import { renderCombatTokenHUD, toggleDefenseHUD, clearDefenseNameInset, tokenDefensesDisplayed } from "../../module/token-combat-hud.mjs";
import { createArcaneTokenClass } from "../../module/token-bars.mjs";

export async function runCombatHUDTests({ test, assert, equal }) {
    const root = document.createElement("div");
    root.id = "token-hud"; root.style.cssText = "width:320px;height:320px;position:relative;margin:180px auto";
    const actor = { type: "character", isOwner: true, uuid: "Actor.hud", items: [],
        system: { defense: { stance: "none", zones: { head: 12, torso: 15, arms: 13, legs: 14 } }, rollMode: "normal" },
        async update(changes) {
            if (changes["system.defense.stance"]) this.system.defense.stance = changes["system.defense.stance"];
            if (changes["system.rollMode"]) this.system.rollMode = changes["system.rollMode"];
        } };
    class BaseToken {}
    const Token = createArcaneTokenClass(BaseToken);
    const token = Object.assign(new Token(), { actor, document: { getSize: () => ({ height: 320 }) },
        nameplate: { y: -22, height: 20, anchor: { y: 0 }, visible: true } });
    const app = { document: { actor }, object: token, rendered: true, render() { draw(); } };
    const draw = () => {
        root.innerHTML = '<div class="col left"><button data-action="sort"></button><button data-action="locked"></button><button data-action="config"></button></div><div class="col right"><button data-action="visibility"></button><button data-action="togglePalette" data-palette="effects"></button><div class="palette" data-palette="effects"></div><button data-action="togglePalette" data-palette="movementActions"></button><div class="palette" data-palette="movementActions"></div><button data-action="target"></button><button data-action="combat"></button></div>';
        renderCombatTokenHUD(app, root);
    };
    const click = async key => {
        root.querySelector(`[data-aa-combat-control="${key}"]`).click();
        await new Promise(resolve => setTimeout(resolve, 0));
    };
    document.querySelector("main").replaceChildren(root);
    draw();
    await test("character stance and manual roll controls cycle independently without replacing native buttons", async () => {
        for (const stance of ["dodge", "defend", "none"]) {
            await click("stance"); equal(actor.system.defense.stance, stance);
            if (stance === "dodge") {
                assert(root.querySelector('[data-aa-combat-control="stance"] img').getAttribute("src") === "icons/svg/wingfoot.svg", "Dodge icon differs from the token marker");
            }
        }
        for (const mode of ["advantage", "disadvantage", "normal"]) {
            await click("mode"); equal(actor.system.rollMode, mode);
        }
        assert(root.querySelector('[data-action="target"]'), "Native targeting disappeared");
        equal(root.querySelectorAll("[data-aa-combat-control]").length, 3);
        const order = column => [...root.querySelectorAll(`.col.${column} > button`)].map(button => button.dataset.aaCombatControl ?? button.dataset.palette ?? button.dataset.action);
        equal(order("left"), ["combat", "target", "visibility", "sort", "locked"]);
        equal(order("right"), ["effects", "mode", "stance", "defenses", "movementActions"]);
        assert(!root.querySelector('[data-action="config"]'), "Configuration control should be removed");
        assert(root.querySelector('.col.right .palette[data-palette="effects"]'), "Status palette did not follow its button");
        assert(root.querySelector('[data-palette="effects"] i.fa-sparkles'), "Effects should use the monochrome sparkles icon");
        assert(root.querySelector('.col.right .palette[data-palette="movementActions"]'), "Movement palette disappeared");
    });
    await test("defenses toggle on the right before movement and show four read-only values above the token", async () => {
        const toggle = root.querySelector('[data-aa-combat-control="defenses"]');
        assert(toggle.nextElementSibling.dataset.palette === "movementActions", "Defense toggle is not before movement");
        assert(!root.querySelector(".aa-token-defenses"), "Defenses should initially be hidden");
        await click("defenses");
        const panel = root.querySelector(".aa-token-defenses");
        equal(token.nameplate.y, 2);
        assert(tokenDefensesDisplayed(token), "Open defense HUD should inset the name");
        equal([...panel.querySelectorAll("input")].map(input => input.value), ["12", "15", "13", "14"]);
        assert([...panel.querySelectorAll("input")].every(input => input.readOnly), "Defense inputs are editable");
        assert(panel.getBoundingClientRect().bottom < root.getBoundingClientRect().top, "Defenses overlap the token");
        await click("defenses"); assert(!root.querySelector(".aa-token-defenses"), "Hide did not remove the panel");
        equal(token.nameplate.y, -22);
        await toggleDefenseHUD(app, token);
        assert(root.querySelector(".aa-token-defenses"), "Keyboard toggle did not show defenses");
        equal(token.nameplate.y, 2);
        clearDefenseNameInset(app);
        equal(token.nameplate.y, -22);
        assert(!tokenDefensesDisplayed(token), "Closing the HUD should restore the name");
        draw();
        await click("defenses");
        assert(!root.querySelector(".aa-token-defenses"), "Button and keyboard toggle do not share their state");
    });
    await test("HUD defenses reuse armor and active effect reduction tooltips", async () => {
        actor.items = [{ type: "protection", system: { equipped: true, zones: new Set(["torso"]), damageReductions: { Feu: 3 } } }];
        await click("defenses");
        assert(root.querySelector('[data-defense-zone="torso"]').dataset.tooltipHtml.includes("Feu"), "Missing reduction tooltip");
        assert(!root.querySelector('[data-defense-zone="head"]').dataset.tooltipHtml, "Reduction leaked to the head");
        actor.system.defense.zones.torso = 18; draw();
        equal(root.querySelector('[data-defense-zone="torso"] input').value, "18");
    });
    await test("non-owner stance controls are disabled and scene objects do not receive character controls", () => {
        const gm = game.user.isGM;
        game.user.isGM = false; actor.isOwner = false;
        try {
            draw();
            assert(root.querySelector('[data-aa-combat-control="stance"]').disabled, "Non-owner can change stance");
            assert(root.querySelector('[data-aa-combat-control="mode"]').disabled, "Non-owner can change mode");
            root.replaceChildren(); actor.type = "storage";
            renderCombatTokenHUD(app, root);
            equal(root.querySelectorAll("[data-aa-combat-control]").length, 0);
        } finally { game.user.isGM = gm; actor.isOwner = true; actor.type = "character"; }
    });
}
