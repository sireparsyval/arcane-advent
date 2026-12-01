import { ControllerMenu, registerControllerMenu, openControllerMenu } from "../../module/applications/controller-menu.mjs";

export async function runControllerMenuTests({ test, assert, equal }) {
    let style = "xbox";
    const actor = { name: "Shéhéradrice <img src=x>", type: "character", isOwner: true,
        items: [{ id: "sword", name: "Grande épée de la Croque-Morts au nom vraiment beaucoup trop long", type: "weapon",
            system: { equipped: true, properties: new Set(["versatile"]), damageFormula: "1d8",
                versatile: { twoHanded: true, damageFormula: "1d12" } } }],
        system: { abilities: { strength: { modifier: 3 } }, effectRules: {} },
        getWeaponAbilityData: () => ({ key: "strength", modifier: 3 }), getExpertiseBonus: () => 2,
        update() { throw Error("No writes allowed"); }, rollWeaponAttack() { throw Error("No rolls allowed"); }
    };
    const view = new ControllerMenu(actor, { labels: () => style, pads: () => [], active: () => true });
    const key = code => document.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true }));
    await test("controller menus overlap, dim ancestors, escape user names and navigate from the keyboard", () => {
        view.open();
        assert(!view.root.querySelector("img"));
        key("Enter"); key("Enter");
        equal(view.state.stack.length, 3);
        const panes = [...view.root.querySelectorAll(".aa-controller-pane")];
        equal(panes.length, 3); equal(view.root.querySelectorAll(".is-parent").length, 2);
        assert(panes[1].getBoundingClientRect().left < panes[0].getBoundingClientRect().right);
        equal(view.root.querySelector(".aa-controller-preview strong").textContent, "+5");
        assert(view.root.textContent.includes("1d12"));
        assert(view.root.querySelector(".is-current .is-selected .is-long"));
        assert(getComputedStyle(view.root.querySelector(".is-current .aa-controller-pointer")).opacity === "1");
        const selected = view.root.querySelector(".is-current .is-selected");
        const pointer = selected.querySelector(".aa-controller-pointer").getBoundingClientRect();
        const bullet = selected.querySelector(".aa-controller-bullet").getBoundingClientRect();
        const label = selected.querySelector(".aa-controller-label").getBoundingClientRect();
        assert(pointer.right <= bullet.left && bullet.right <= label.left);
    });
    await test("controller legends switch brands including contextual attack and damage commands", () => {
        for (const [value, labels] of [["xbox", ["A", "B", "X", "Y"]], ["playstation", ["✕", "○", "□", "△"]],
            ["switch", ["B", "A", "Y", "X"]], ["generic", ["Bouton 1", "Bouton 2", "Bouton 3", "Bouton 4"]]]) {
            style = value; view.render();
            equal([...view.root.querySelectorAll("kbd")].map(node => node.textContent), labels);
            assert(view.root.querySelector(".aa-controller-legends").getBoundingClientRect().top
                >= view.root.querySelector(".aa-controller-stage").getBoundingClientRect().bottom);
        }
    });
    await test("final controller commands stay inert and return restores the selected parent", () => {
        key("Enter"); assert(view.root.textContent.includes("aperçu uniquement"));
        key("KeyX"); assert(view.root.querySelector(".aa-controller-message").textContent.startsWith("Dégâts"));
        key("KeyY"); assert(view.root.querySelector(".aa-controller-message").textContent.startsWith("Dégâts bonus"));
        equal(view.state.stack.length, 3);
        key("Escape"); equal(view.state.selected.id, "attack");
        key("ArrowDown"); key("ArrowDown"); key("Enter"); key("Enter");
        assert(view.root.textContent.includes("Aucune entrée"));
        key("ArrowDown"); key("Enter"); key("Escape");
        equal(view.state.current.node.id, "spells");
        view.close(); assert(!document.querySelector(".aa-controller-menu"));
    });
    await test("simulated controller input navigates the view and disconnect does not lock the keyboard", () => {
        const pad = buttons => ({ index: 0, connected: true, mapping: "standard", axes: [0, 0],
            buttons: Array.from({ length: 16 }, (_, index) => ({ pressed: buttons.includes(index) })) });
        let currentPad = pad([]);
        view.pads = () => currentPad ? [currentPad] : []; view.open();
        const tick = time => { cancelAnimationFrame(view.frame); view.tick(time); cancelAnimationFrame(view.frame); };
        tick(0); currentPad = pad([0]); tick(1);
        equal(view.state.current.node.id, "combat");
        currentPad = pad([]); tick(2); currentPad = pad([13]); tick(3);
        equal(view.state.selected.id, "aptitudes");
        currentPad = null; tick(4); key("Escape");
        equal(view.state.current.node.id, "root");
        key("Escape"); assert(!view.root);
    });
    await test("Foundry registers a client legend setting, configurable shortcut and token tool", () => {
        const previous = { settings: game.settings, keybindings: game.keybindings, arcaneAdvent: game.arcaneAdvent,
            hooks: globalThis.Hooks, controlled: canvas.tokens.controlled };
        const settings = new Map(), bindings = new Map(), hooks = new Map();
        try {
            game.settings = { register: (_scope, key, value) => settings.set(key, value), get: () => "xbox" };
            game.keybindings = { register: (_scope, key, value) => bindings.set(key, value) };
            game.arcaneAdvent = {};
            globalThis.Hooks = { on: (key, fn) => hooks.set(key, fn) };
            registerControllerMenu();
            equal(settings.get("controllerButtonLabels").scope, "client");
            equal(Object.keys(settings.get("controllerButtonLabels").choices).length, 4);
            assert(bindings.get("controllerMenu").onDown);
            const controls = { tokens: { tools: {} } }; hooks.get("getSceneControlButtons")(controls);
            assert(controls.tokens.tools.arcaneControllerMenu.button);
            canvas.tokens.controlled = [{ actor }];
            const opened = openControllerMenu(); assert(opened?.root);
            hooks.get("canvasTearDown")(); assert(!opened.root);
        } finally {
            Object.assign(game, { settings: previous.settings, keybindings: previous.keybindings, arcaneAdvent: previous.arcaneAdvent });
            globalThis.Hooks = previous.hooks; canvas.tokens.controlled = previous.controlled;
            view.close();
        }
    });
}
