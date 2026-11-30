import { registerTokenMovementSettings, tokenMovementSpeed } from "./token-movement.mjs";
import { registerCombatTokenHUD, stanceTokenIcon, tokenDefensesDisplayed } from "./token-combat-hud.mjs";

const SCOPE = "arcane-advent";
const RESOURCES = {
    consciousness: { setting: "tokenConsciousnessColor", label: "Points de Conscience", color: "#bd3737" },
    fever: { setting: "tokenFeverColor", label: "Points de Fièvre", color: "#f2c94c" }
};

function belowTokens() { return game.settings.get(SCOPE, "tokenBarsBelow"); }
function characterToken(token) { return ["character", "npc"].includes((token?.actor ?? token?.document?.actor)?.type); }
function resourceStyle(attribute) {
    const resource = RESOURCES[attribute];
    if (!resource) return null;
    // ColorField settings return a Color instance; defaults may still be strings.
    const chosen = game.settings.get(SCOPE, resource.setting);
    return { ...resource, color: chosen?.css ?? chosen ?? resource.color };
}
function resourceBars(token) {
    // Foundry keeps these Graphics on the container as bar1/bar2 properties;
    // they are not named children and getChildByName therefore returns null.
    return ["bar1", "bar2"].map(name => token.bars?.[name])
        .filter(bar => bar?.visible && bar.height > 0);
}

// Extend the configured class, preserving Foundry's drawing, visibility and
// permissions. The layout only changes display positions, never resource data.
export function createArcaneTokenClass(BaseToken) {
    return class ArcaneToken extends BaseToken {
        _aaNameplateY = null;

        async _drawEffects() {
            await super._drawEffects();
            const icon = stanceTokenIcon(this.actor);
            if (icon) {
                await this._drawEffect(icon);
                this.renderFlags.set({ refreshEffects: true });
            }
        }

        _getAnimationMovementSpeed(options = {}) {
            if (Number.isFinite(options.movementSpeed) && options.movementSpeed > 0) return options.movementSpeed;
            return tokenMovementSpeed(this, {
                mode: game.settings.get(SCOPE, "tokenMovementMode") ?? "tracker",
                fixedSpeed: game.settings.get(SCOPE, "tokenMovementFixedSpeed") ?? 12
            }) ?? super._getAnimationMovementSpeed(options);
        }

        _getBarColors(index, data) {
            const resource = resourceStyle(data.attribute);
            if (!resource) return super._getBarColors(index, data);
            const color = foundry.utils.Color.fromString(resource.color);
            // Keep the chosen resource color at every fill level.
            return { empty: color, full: color };
        }

        _refreshSize() {
            super._refreshSize();
            this._aaNameplateY = this.nameplate?.y ?? null;
            this._layoutArcaneBars();
        }

        _refreshNameplate() {
            super._refreshNameplate();
            this.nameplate.style.fontFamily = "Vecna";
            this.nameplate.style.fontWeight = "700";
            const screenScale = (canvas.stage?.scale?.x ?? 1) * (canvas.dimensions?.uiScale ?? 1);
            const fontSize = Math.max(24, 18 / Math.max(screenScale, 0.01));
            this.nameplate.style.fontSize = fontSize;
            this.nameplate.style.dropShadow = false;
            this.nameplate.style.stroke = "#000000";
            this.nameplate.style.strokeThickness = 2 * fontSize / 24;
            this._aaNameplateY = this.nameplate?.y ?? null;
            this._layoutArcaneBars();
        }

        _refreshTooltip() {
            super._refreshTooltip();
            this._layoutArcaneElevation();
        }

        _layoutArcaneElevation() {
            if (!this.tooltip) return;
            const { height } = this.document.getSize();
            const bars = resourceBars(this);
            const anchor = this.tooltip.anchor?.y ?? 1;
            if (characterToken(this)) {
                const gap = 2 * (canvas.dimensions?.uiScale ?? 1);
                const bottomBars = !belowTokens() ? bars.filter(bar => bar.y >= height / 2 && bar.y < height) : [];
                const inset = bottomBars.length ? height - Math.min(...bottomBars.map(bar => bar.y)) + gap : gap;
                this.tooltip.y = height - inset - (this.tooltip.height ?? 0) * (1 - anchor);
                return;
            }
            // Scene objects retain their existing elevation layout.
            const top = bars.length ? Math.min(...bars.map(bar => bar.y)) : height;
            const bottom = bars.length ? Math.max(...bars.map(bar => bar.y + bar.height)) : height;
            this.tooltip.y = (top + bottom) / 2 + (anchor - 0.5) * (this.tooltip.height ?? 0);
        }

        drawBars() {
            const result = super.drawBars();
            this._layoutArcaneBars();
            return result;
        }

        _layoutArcaneBars() {
            if (!this.nameplate) return;
            const { height } = this.document.getSize();
            const gap = 2 * (canvas.dimensions?.uiScale ?? 1);
            const baseline = this._aaNameplateY ?? height + gap;
            const inside = characterToken(this);
            const bars = resourceBars(this);
            // Only the token whose open HUD shows defenses moves its name inside.
            this.nameplate.y = inside
                ? tokenDefensesDisplayed(this)
                    ? gap + (this.nameplate.height ?? 0) * (this.nameplate.anchor?.y ?? 0)
                    : -gap - (this.nameplate.height ?? 0) * (1 - (this.nameplate.anchor?.y ?? 0))
                : baseline;
            if (!belowTokens() || !this.bars) {
                this._layoutArcaneElevation();
                return;
            }
            let y = height + gap;
            for (const bar of bars) {
                bar.position.set(0, y);
                y += bar.height;
            }
            if (bars.length && !inside) this.nameplate.y = Math.max(baseline, y + gap);
            this._layoutArcaneElevation();
        }
    };
}

export function styleTokenHUD(app, html) {
    const root = html instanceof HTMLElement ? html : html?.[0];
    if (!root || !app.document) return;
    root.classList.add("aa-token-resources");
    const split = characterToken(app.object) || ["character", "npc"].includes(app.document.actor?.type);
    root.classList.toggle("aa-token-resources-split", split);
    root.classList.toggle("aa-token-bars-below", Boolean(belowTokens()) || split);
    for (const name of ["bar1", "bar2"]) {
        const field = root.querySelector(`.attribute.${name}`);
        if (!field) continue;
        const attribute = app.document.getBarAttribute(name)?.attribute;
        const resource = resourceStyle(attribute);
        field.style.removeProperty("--aa-token-resource-color");
        field.style.removeProperty("--aa-token-resource-column");
        if (!resource) continue;
        if (split) field.style.setProperty("--aa-token-resource-column", attribute === "consciousness" ? "1" : "2");
        field.style.setProperty("--aa-token-resource-color", resource.color);
        const input = field.querySelector("input");
        if (input) {
            input.setAttribute("aria-label", resource.label);
            input.title = resource.label;
        }
    }
    // HUD controls use unscaled CSS pixels, while canvas bars use scene pixels.
    const token = app.object;
    if (token) {
        const { height } = app.document.getSize();
        const scale = canvas.dimensions?.uiScale ?? 1;
        const name = token.nameplate;
        const nameInset = split && name?.visible
            ? Math.max(0, (name.height ?? 0) * (name.anchor?.y ?? 0) - name.y) / scale : 0;
        root.style.setProperty("--aa-token-name-inset", `${nameInset}px`);
        const visibleBars = token.bars?.visible === false ? [] : resourceBars(token);
        const bottom = Math.max(height, ...visibleBars.map(bar => bar.y + bar.height),
            token.nameplate?.visible ? token.nameplate.y + token.nameplate.height * (1 - (token.nameplate.anchor?.y ?? 0)) : height);
        root.style.setProperty("--aa-token-resource-offset", `${(bottom - height) / scale + 4}px`);
    }
}

function refreshTokenBars() {
    if (!canvas?.ready) return;
    for (const token of canvas.tokens?.placeables ?? []) {
        // Update geometry before rebuilding an open HUD so its offset uses
        // the new bar layout rather than waiting for the next canvas frame.
        token.drawBars();
        token.renderFlags.set({ refreshBars: true, refreshNameplate: true });
    }
    const hud = canvas.hud?.token;
    if (hud?.rendered) hud.render({ force: true });
}

export function registerTokenBars() {
    registerTokenMovementSettings();
    registerCombatTokenHUD();
    game.settings.register(SCOPE, "tokenBarsBelow", {
        name: "Placer les deux barres sous les jetons",
        hint: "Accole les deux barres sous le jeton. Pour les personnages, le nom est au-dessus du cadre, l’élévation reste en bas à l’intérieur et les champs PdC/PdF sont côte à côte en dessous.",
        scope: "world", config: true, type: Boolean, default: true, onChange: refreshTokenBars
    });
    for (const resource of Object.values(RESOURCES)) {
        game.settings.register(SCOPE, resource.setting, {
            name: `Couleur des ${resource.label} sur les jetons`,
            hint: "Couleur de la barre et du champ de saisie sur la scène.",
            scope: "world", config: true,
            type: new foundry.data.fields.ColorField({ required: true, nullable: false, blank: false, initial: resource.color }),
            default: resource.color, onChange: refreshTokenBars
        });
    }
    CONFIG.Token.objectClass = createArcaneTokenClass(CONFIG.Token.objectClass);
    if (CONFIG.Token.documentClass) {
        const Base = CONFIG.Token.documentClass;
        CONFIG.Token.documentClass = class extends Base {
            getBarAttribute(...args) {
                const data = super.getBarAttribute(...args);
                const maximum = this.actor?.system?.[data?.attribute]?.effectiveMax;
                return data?.type === "bar" && RESOURCES[data.attribute] && Number.isFinite(maximum)
                    ? { ...data, max: maximum } : data;
            }
        };
    }
    Hooks.on("renderTokenHUD", styleTokenHUD);
    let lastNameplateScale;
    Hooks.on("canvasPan", () => {
        const scale = (canvas.stage?.scale?.x ?? 1) * (canvas.dimensions?.uiScale ?? 1);
        if (scale === lastNameplateScale) return;
        lastNameplateScale = scale;
        for (const token of canvas.tokens?.placeables ?? []) {
            token.renderFlags.set({ refreshNameplate: true });
        }
    });
}
