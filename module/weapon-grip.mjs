export function weaponUsesVersatileDamage(weapon) {
    return new Set(weapon?.system?.properties ?? []).has("versatile")
        && weapon.system.versatile?.twoHanded === true;
}
