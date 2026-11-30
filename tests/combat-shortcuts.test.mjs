import test from "node:test";
import assert from "node:assert/strict";
import { unarmedDamage, hasUnarmedCombatStyle, equippedAttackShortcuts, weaponAttackIcon } from "../module/combat-shortcuts.mjs";
import { newEffectRule } from "../module/character-effects.mjs";
function actor(items = [], settings = {}) {
    return { items, getFlag: () => settings, system: { abilities: { strength: {modifier:2}, dexterity:{modifier:4} }, effectRules: {} },
        getWeaponAbilityData: () => ({ key:"strength", modifier:2 }), getExpertiseBonus: () => 3 };
}

test("seul un style corporel équipé explicitement choisi masque le bouton sans arme", () => {
    const weapon = { type: "weapon", system: { equipped: true, corporeal: true, replacesUnarmed: false } };
    const a = actor([weapon]);
    assert.equal(hasUnarmedCombatStyle(a), false);
    weapon.system.replacesUnarmed = true;
    assert.equal(hasUnarmedCombatStyle(a), true);
    weapon.system.equipped = false; assert.equal(hasUnarmedCombatStyle(a), false);
    weapon.system.equipped = true; weapon.system.corporeal = false;
    assert.equal(hasUnarmedCombatStyle(a), false);
    weapon.system.corporeal = true;
    const second = { type: "weapon", system: { equipped: true, corporeal: true, replacesUnarmed: true } };
    a.items.push(second); weapon.system.replacesUnarmed = false;
    assert.equal(hasUnarmedCombatStyle(a), true);
    second.system.replacesUnarmed = false;
    assert.equal(hasUnarmedCombatStyle(a), false);
});
test("unarmed damage uses Force and ignores old Expertise, ability and bonus-action settings", () => {
    const items=[{id:"e",type:"expertise",system:{bonus:9}}];
    const a=actor(items,{expertiseIds:["e"],ability:"dexterity",bonusAction:true});
    assert.deepEqual(unarmedDamage(a),{damage:3});
    a.system.abilities.strength.modifier=-2;
    assert.deepEqual(unarmedDamage(a),{damage:-1});
});

test("equipped shortcuts follow equipment order, show the full attack bonus and select icons and secondary damage", () => {
    const weapon = (id, properties, sort, equipped = true) => ({id,name:id,type:"weapon",sort,system:{properties:new Set(properties),equipped,damageFormula:"1d4",versatile:{damageFormula:"1d6"}}});
    const a = actor([weapon("bow",["ammunition"],3),weapon("blade",["light","versatile"],1),weapon("knife",["thrown"],2),weapon("off",[],0,false)]);
    a.system.effectRules.attack = {...newEffectRule("roll"),scope:"attack",amount:2};
    const rows = equippedAttackShortcuts(a);
    assert.deepEqual(rows.map(r=>r.id),["blade","knife","bow"]);
    assert.deepEqual(rows.map(r=>r.icon),["⚔️","🗡️","🏹"]);
    assert.equal(rows[0].attack,"+7"); assert.equal(rows[0].versatile,"1d6"); assert.equal(rows[0].light,true);
    assert.equal(rows[0].formula,"1d4");
});

test("two corporeal weapons do not hide a third light weapon, including unconfigured damage", () => {
    const weapon=(id,corporeal,properties,formula)=>({id,name:id,type:"weapon",system:{equipped:true,corporeal,properties:new Set(properties),damageFormula:formula,versatile:{damageFormula:""}}});
    const items=[weapon("martial",true,["light"],"1d3"),weapon("tail",true,[],"1d4"),weapon("knife",false,["light","thrown","versatile"],"  ")];
    const rows=equippedAttackShortcuts(actor(items));
    assert.deepEqual(rows.map(row=>row.id),["martial","tail","knife"]);
    assert.equal(rows[2].light,true);
    assert.equal(rows[2].hasVersatile,true);
    assert.equal(rows[2].formula,"1d4");
    assert.equal(rows[2].versatile,"1d4");
    assert.equal(rows[2].icon,"🗡️");
    items[2].system.damageFormula="1d6";
    assert.equal(equippedAttackShortcuts(actor(items))[2].formula,"1d6");
});

test("shared attack icons cover melee, thrown and ranged weapons with the same priority", () => {
    for(const [properties,icon] of [[[],"⚔️"],[["thrown"],"🗡️"],[["ammunition"],"🏹"],[["thrown","ammunition"],"🗡️"]]) {
        assert.equal(weaponAttackIcon({system:{properties:new Set(properties)}}),icon);
    }
});

test("le raccourci de dégâts choisit une seule formule selon la prise Polyvalente et conserve l’action bonus", () => {
    const weapon={id:"w",name:"Épée",type:"weapon",system:{equipped:true,properties:new Set(["versatile","light"]),damageFormula:"1d6",versatile:{damageFormula:"1d10",twoHanded:false}}};
    const a=actor([weapon]);
    assert.equal(equippedAttackShortcuts(a)[0].formula,"1d6");
    weapon.system.versatile.twoHanded=true;
    let row=equippedAttackShortcuts(a)[0];
    assert.equal(row.formula,"1d10"); assert.equal(row.twoHanded,true); assert.equal(row.light,true);
    weapon.system.versatile.damageFormula=" ";
    assert.equal(equippedAttackShortcuts(a)[0].formula,"1d4");
    weapon.system.properties.delete("versatile");
    row=equippedAttackShortcuts(a)[0];
    assert.equal(row.formula,"1d6"); assert.equal(row.twoHanded,false);
});

test("conditional unarmed effects update normal and bonus damage and resolve sheet references", () => {
    const rule = { ...newEffectRule(), target:"unarmedDamage", amountFormula:"@abilities.dexterity.modifier",
        activationMode:"conditions", conditionIds:["ready"] };
    const trait = { id:"trait",type:"trait",name:"Poings",system:{conditions:{ready:{kind:"manual",enabled:true}},effectRules:{damage:rule}} };
    const a = actor([trait,{id:"e",type:"expertise",system:{bonus:2}}],{expertiseIds:["e"],bonusAction:true});
    assert.equal(unarmedDamage(a).damage,7);
    trait.system.conditions.ready.enabled=false;
    assert.equal(unarmedDamage(a).damage,3);
    trait.system.conditions.ready.enabled=true; rule.enabled=false;
    assert.equal(unarmedDamage(a).damage,3);
});

test("unarmed bonuses before and after multiplication follow the standard effect calculation", () => {
    const a = actor();
    a.system.effectRules = {
        before:{...newEffectRule(),target:"unarmedDamage",amount:1,addBefore:true,coefficient:2},
        after:{...newEffectRule(),target:"unarmedDamage",amount:3},
        unrelated:{...newEffectRule(),target:"defense",amount:100}
    };
    assert.equal(unarmedDamage(a).damage,11);
});
