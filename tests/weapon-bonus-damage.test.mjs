import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { activeCharacterEffects, resolveRollEffects } from "../module/character-effects.mjs";
import { weaponUsesVersatileDamage } from "../module/weapon-grip.mjs";
const source = readFileSync(new URL("../module/documents/actor.mjs",import.meta.url),"utf8");
const declaration = source.slice(source.indexOf("    async rollWeaponDamage("), source.indexOf("    getWeaponAbilityData("));
const rollDamage = new Function("activeCharacterEffects", "resolveRollEffects", "weaponUsesVersatileDamage", "return ({"+declaration.trim()+"}).rollWeaponDamage")(activeCharacterEffects, resolveRollEffects, weaponUsesVersatileDamage);

test("light versatile bonus damage uses the secondary die and retains only negative ability modifiers", async () => {
    const messages=[];
    globalThis.foundry={dice:{Roll:class {
        constructor(formula){this.formula=formula;} async evaluate(){} async toMessage(data){messages.push(data);}
    }},documents:{ChatMessage:{getSpeaker:()=>({})}}};
    const weapon={id:"w",type:"weapon",name:"Lame",system:{damageFormula:"1d4",versatile:{damageFormula:"1d6"}}};
    let modifier=3;
    const actor={system:{},items:new Map([["w",weapon]]),getWeaponAbilityData:()=>({modifier})};
    assert.equal((await rollDamage.call(actor,"w",{versatile:true,bonusAction:true})).formula,"1d6");
    assert.match(messages.at(-1).flavor,/polyvalents.*bonus/);
    modifier=-2;
    assert.equal((await rollDamage.call(actor,"w",{versatile:true,bonusAction:true})).formula,"1d6 - 2");
    assert.equal((await rollDamage.call(actor,"w",{bonusAction:true})).formula,"1d4 - 2");
    modifier=3;
    assert.equal((await rollDamage.call(actor,"w",{versatile:true})).formula,"1d6 + 3");
});

test("les formules vides utilisent 1d4 avec Force ou Finesse et les règles normales d’action bonus", async () => {
    globalThis.foundry={dice:{Roll:class{
        constructor(formula){this.formula=formula;} async evaluate(){} async toMessage(){}
    }},documents:{ChatMessage:{getSpeaker:()=>({})}}};
    const abilityDeclaration=source.slice(source.indexOf("    getWeaponAbilityData("),source.indexOf("    getExpertiseBonus("));
    const getWeaponAbilityData=new Function("return ({"+abilityDeclaration.trim()+"}).getWeaponAbilityData")();
    const weapon={id:"knife",type:"weapon",name:"Couteau",system:{damageFormula:"",versatile:{damageFormula:"  "},properties:new Set()}};
    const actor={system:{abilities:{strength:{modifier:2},dexterity:{modifier:4}}},items:new Map([["knife",weapon]]),getWeaponAbilityData};
    for(const options of [{},{bonusAction:true},{versatile:true},{versatile:true,bonusAction:true}]) {
        assert.equal((await rollDamage.call(actor,"knife",options)).formula,options.bonusAction?"1d4":"1d4 + 2");
    }
    weapon.system.properties.add("finesse");
    assert.equal((await rollDamage.call(actor,"knife")).formula,"1d4 + 4");
    weapon.system.damageFormula="2d6";
    assert.equal((await rollDamage.call(actor,"knife")).formula,"2d6 + 4");
    assert.equal((await rollDamage.call(actor,"knife",{versatile:true})).formula,"1d4 + 4");
});

test("les jets automatiques suivent la prise Polyvalente tandis que les jets explicites restent disponibles", async () => {
    globalThis.foundry={dice:{Roll:class{
        constructor(formula){this.formula=formula;} async evaluate(){} async toMessage(){}
    }},documents:{ChatMessage:{getSpeaker:()=>({})}}};
    const weapon={id:"w",type:"weapon",name:"Épée",system:{properties:new Set(["versatile"]),damageFormula:"1d6",versatile:{damageFormula:"1d10",twoHanded:false}}};
    const actor={system:{},items:new Map([["w",weapon]]),getWeaponAbilityData:()=>({modifier:3})};
    assert.equal((await rollDamage.call(actor,"w")).formula,"1d6 + 3");
    weapon.system.versatile.twoHanded=true;
    assert.equal((await rollDamage.call(actor,"w")).formula,"1d10 + 3");
    assert.equal((await rollDamage.call(actor,"w",{bonusAction:true})).formula,"1d10");
    assert.equal((await rollDamage.call(actor,"w",{versatile:false})).formula,"1d6 + 3");
    weapon.system.versatile.damageFormula="";
    assert.equal((await rollDamage.call(actor,"w")).formula,"1d4 + 3");
    weapon.system.properties.clear();
    assert.equal((await rollDamage.call(actor,"w")).formula,"1d6 + 3");
});
