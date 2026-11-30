import { buildControllerMenu, ControllerMenuState, ControllerMenuInput, CONTROLLER_LABELS } from "../controller-menu.mjs";

const SYSTEM = "arcane-advent";
let menu;
function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export class ControllerMenu {
    constructor(actor, { labels = () => game.settings.get(SYSTEM, "controllerButtonLabels"),
        pads = () => navigator.getGamepads?.() ?? [], active = () => document.hasFocus() } = {}) {
        this.actor = actor;
        this.state = new ControllerMenuState(buildControllerMenu(actor));
        this.labels = labels; this.pads = pads; this.active = active;
        this.input = new ControllerMenuInput();
        this.onKey = this.onKey.bind(this);
        this.tick = this.tick.bind(this);
    }
    open() {
        if (this.root) return this;
        this.state = new ControllerMenuState(buildControllerMenu(this.actor));
        this.input.reset(); this.message = "";
        this.previousFocus = document.activeElement;
        this.root = element("section", "aa-controller-menu");
        this.root.setAttribute("role", "dialog");
        this.root.setAttribute("aria-label", `Menu manette — ${this.actor.name}`);
        this.root.tabIndex = -1;
        document.body.append(this.root);
        this.root.addEventListener("contextmenu", event => { event.preventDefault(); event.stopPropagation(); });
        document.addEventListener("keydown", this.onKey, true);
        this.render(); this.root.focus({ preventScroll: true });
        this.frame = requestAnimationFrame(this.tick);
        return this;
    }
    close() {
        cancelAnimationFrame(this.frame);
        document.removeEventListener("keydown", this.onKey, true);
        this.root?.remove(); this.root = null;
        this.input.reset();
        if (this.previousFocus?.isConnected) this.previousFocus.focus({ preventScroll: true });
        if (menu === this) menu = null;
    }
    onKey(event) {
        if (event.ctrlKey || event.altKey || event.metaKey
            || event.target.closest?.("input,textarea,select,[contenteditable=true]")) return;
        const command = { ArrowUp: "up", ArrowDown: "down", Enter: "confirm", Escape: "back", KeyX: "damage", KeyY: "bonus" }[event.code];
        if (!command) return;
        event.preventDefault(); event.stopImmediatePropagation();
        if (!event.repeat || ["up", "down"].includes(command)) this.command(command);
    }
    command(command) {
        this.message = "";
        if (command === "up" || command === "down") this.state.move(command === "up" ? -1 : 1);
        else if (command === "back") {
            if (!this.state.back()) { this.close(); return; }
        } else if (command === "confirm") {
            if (this.state.confirm() === "preview") this.message = this.state.selected
                ? `${this.state.selected.label} — aperçu uniquement.` : "Ce menu est vide pour le moment.";
        } else if (this.state.selected?.weapon && ["damage", "bonus"].includes(command)) {
            this.message = `${command === "damage" ? "Dégâts" : "Dégâts bonus"} — aperçu uniquement.`;
        }
        this.render();
    }
    tick(now) {
        if (!this.root) return;
        if (!this.actor.isOwner || this.actor.deleted) { this.close(); return; }
        let pads = [];
        try { pads = [...this.pads()]; } catch { /* Keyboard navigation remains available if browser access is denied. */ }
        const pad = pads.find(pad => pad && pad.connected !== false && pad.mapping === "standard");
        if (document.visibilityState === "hidden" || !this.active()) this.input.reset();
        else {
            // A newly connected controller starts from a neutral baseline.
            if (this.padIndex !== pad?.index) this.input.reset();
            this.padIndex = pad?.index;
            for (const command of this.input.read(pad, now)) {
                this.command(command);
                if (!this.root) return;
            }
        }
        const status = pad ? "Manette connectée" : "Clavier : ↑ ↓ · Entrée · Échap";
        if (this.connection) this.connection.textContent = status;
        this.frame = requestAnimationFrame(this.tick);
    }
    render() {
        if (!this.root) return;
        this.root.replaceChildren();
        const top = element("div", "aa-controller-top");
        top.append(element("span", "", "Menu manette · Aperçu"));
        const close = element("button", "aa-controller-close", "×");
        close.type = "button"; close.setAttribute("aria-label", "Fermer le menu");
        close.addEventListener("click", () => this.close()); top.append(close); this.root.append(top);
        const stage = element("div", "aa-controller-stage");
        const depth = this.state.stack.length;
        // All ancestors remain present; reduce the overlap step on narrow screens.
        const step = Math.max(4, Math.min(68, (window.innerWidth - (this.state.selected?.preview ? 580 : 390)) / Math.max(1, depth - 1)));
        stage.style.setProperty("--aa-menu-step", `${step}px`);
        stage.style.width = `${264 + (depth - 1) * step}px`;
        this.state.stack.forEach(({ node, index }, level) => {
            const current = level === depth - 1;
            const pane = element("div", `aa-controller-pane${current ? " is-current" : " is-parent"}`);
            pane.style.left = `${level * step}px`; pane.style.top = `${level * 44}px`;
            pane.setAttribute("aria-hidden", String(!current));
            pane.append(element("h3", "", node.label));
            const list = element("div", "aa-controller-list"); list.setAttribute("role", "menu");
            if (!node.children.length) list.append(element("p", "aa-controller-empty", "Aucune entrée pour le moment."));
            node.children.forEach((entry, entryIndex) => {
                const row = element("button", `aa-controller-row${entryIndex === index ? " is-selected" : ""}${entry.separator ? " has-separator" : ""}`);
                row.type = "button"; row.setAttribute("role", "menuitem"); row.tabIndex = current ? 0 : -1;
                row.disabled = !current; row.title = entry.label;
                if (entry.children) row.setAttribute("aria-haspopup", "menu");
                row.append(element("span", "aa-controller-pointer", "👉"), element("span", "aa-controller-bullet", "•"));
                const clip = element("span", "aa-controller-label");
                const text = element("span", "", entry.label); clip.append(text); row.append(clip);
                row.append(element("span", "aa-controller-chevron", entry.children ? "›" : ""));
                row.addEventListener("click", () => { this.state.current.index = entryIndex; this.command("confirm"); });
                list.append(row);
            });
            pane.append(list); stage.append(pane);
        });
        this.root.append(stage);
        stage.style.height = `${Math.max(...[...stage.children].map(pane => pane.offsetTop + pane.offsetHeight))}px`;
        const selected = this.state.selected;
        if (selected?.preview || selected?.detail) {
            const preview = element("aside", "aa-controller-preview");
            preview.style.marginTop = `${(depth - 1) * 44 + 48}px`;
            preview.append(element("h4", "", selected.weapon ? "Jets de l’arme" : selected.label));
            for (const [label, value] of selected.preview ?? [["Valeur", selected.detail]]) {
                const row = element("div", ""); row.append(element("span", "", label), element("strong", "", value)); preview.append(row);
            }
            this.root.append(preview);
        }
        const legends = element("div", "aa-controller-legends");
        const labels = CONTROLLER_LABELS[this.labels()] ?? CONTROLLER_LABELS.xbox;
        const commands = [[0, selected?.weapon ? "Attaquer" : "Accepter", "confirm"], [1, "Retour", "back"]];
        if (selected?.weapon) commands.push([2, "Dégâts", "damage"], [3, "Dgts. bonus", "bonus"]);
        for (const [button, label, command] of commands) {
            const legend = element("button", ""); legend.type = "button";
            legend.append(element("kbd", "", labels[button]), document.createTextNode(` ${label}`));
            legend.addEventListener("click", () => this.command(command)); legends.append(legend);
        }
        this.root.append(legends);
        const message = element("p", "aa-controller-message", this.message || "Navigation uniquement · aucune action de jeu");
        message.setAttribute("role", "status"); this.root.append(message);
        this.connection = element("p", "aa-controller-connection", "Clavier : ↑ ↓ · Entrée · Échap");
        this.root.append(this.connection);
        const row = this.root.querySelector(".is-current .is-selected");
        row?.scrollIntoView({ block: "nearest" });
        for (const label of this.root.querySelectorAll(".is-current .aa-controller-label")) {
            const overflow = label.firstChild.scrollWidth - label.clientWidth;
            if (overflow > 0) {
                label.classList.add("is-long"); label.style.setProperty("--aa-label-overflow", `${-overflow}px`);
            }
        }
    }
}

export function openControllerMenu() {
    if (menu?.root) { menu.close(); return; }
    const controlled = canvas.tokens?.controlled ?? [];
    if (controlled.length !== 1 || !controlled[0].actor?.isOwner
        || !["character", "npc"].includes(controlled[0].actor.type)) {
        ui.notifications.warn("Sélectionne un seul personnage que tu peux contrôler."); return;
    }
    menu = new ControllerMenu(controlled[0].actor).open();
    return menu;
}

export function registerControllerMenu() {
    game.settings.register(SYSTEM, "controllerButtonLabels", {
        name: "Manette — légendes des boutons", hint: "Présentation des boutons du menu manette. Les emplacements des commandes restent identiques.",
        scope: "client", config: true, type: String, default: "xbox",
        choices: { xbox: "Xbox", playstation: "PlayStation", switch: "Switch", generic: "Générique (Bouton 1, 2…)" },
        onChange: () => menu?.render()
    });
    game.keybindings.register(SYSTEM, "controllerMenu", {
        name: "Afficher / masquer le menu manette", hint: "Menu du personnage sélectionné. Première version : navigation uniquement.",
        editable: [], onDown: () => { openControllerMenu(); return true; }
    });
    game.arcaneAdvent.openControllerMenu = openControllerMenu;
    Hooks.on("getSceneControlButtons", controls => {
        if (!controls.tokens) return;
        controls.tokens.tools.arcaneControllerMenu = { name: "arcaneControllerMenu", title: "Menu manette", icon: "fa-solid fa-gamepad",
            button: true, onChange: () => openControllerMenu() };
    });
    Hooks.on("canvasTearDown", () => menu?.close());
    Hooks.on("controlToken", () => {
        if (menu && (canvas.tokens.controlled.length !== 1 || canvas.tokens.controlled[0].actor !== menu.actor)) menu.close();
    });
    Hooks.on("deleteActor", actor => { if (menu?.actor === actor) menu.close(); });
}
