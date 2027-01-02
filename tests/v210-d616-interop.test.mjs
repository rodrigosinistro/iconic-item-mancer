import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ELEMENTS,VERSION,SYSTEM_VERSION,validateDraft,totals,PLASMA_NOTICE,defaultDraft} from '../scripts/rules.mjs';
import {interceptSpecialHudClick} from '../scripts/special-hud-actions.mjs';
import {itemUsable} from '../scripts/special-power-automation.mjs';

class FakeApp {
  constructor(){this.element=null;}
  async _prepareContext(){return {};}
  async render(){return this;}
  async close(){this.closed=true;}
}
let n=0,created=[],resolved=[];
globalThis.foundry={applications:{api:{ApplicationV2:FakeApp,HandlebarsApplicationMixin:b=>b}},utils:{randomID:()=>String(++n).padStart(16,'0')}};
globalThis.Hooks={once(){},on(){}};
globalThis.ui={notifications:{info(){},warn(){},error(msg){throw Error(msg);}}};
const NS='multiverse-d616',MOD='iconic-item-mancer';
const uuid=id=>`Compendium.${NS}.powers.Item.${id}`;
const originUuid=`Compendium.${NS}.origins.Item.animal`;
function source(_id,name,powerSet,prerequisites='',duration='Standard'){
  return {_id,name,img:'icons/test.webp',type:'power',system:{powerSet,prerequisites,duration,numbered:0,element:'',description:'Fixture',effect:'Fixture effect'},effects:[],flags:{fixture:{intact:true}}};
}
const records=[
  source('burrow','Burrow','Super-Strength','Rank 2','Permanent'),
  source('restore','Restoring Factor','Basic','','Permanent'),
  source('gravity','Elemental Burst','Elemental Control'),
  source('plasma','Elemental Blast','Elemental Control'),
  source('energy','Energy Absorption','Basic','Rank 4'),
  source('collision1','Fixture 1','Basic'),
  source('collision2','Fixture 2','Basic')
];
function pack(key,entries){return {collection:NS+'.'+key,async getIndex({fields}){if(key==='powers')assert.ok(fields.includes('system.element'));return new Map(entries.map(x=>[x._id,x]));}};}
const packs=new Map([[NS+'.powers',pack('powers',records)],[NS+'.origins',pack('origins',[{_id:'animal',name:'Animal',type:'origin',system:{description:'Fixture'}}])]]);
globalThis.game={system:{id:NS,version:SYSTEM_VERSION},i18n:{lang:'pt-BR',localize:k=>k},packs,items:{contents:[
  {...source('world-energy','Energy Absorption','Basic',''),uuid:'Item.world-energy'},
  {...source('unique','Poder da Mesa','Basic'),uuid:'Item.unique'}
]}};
const read=name=>JSON.parse(readFileSync(new URL('../data/'+name,import.meta.url),'utf8'));
globalThis.fetch=async url=>({ok:true,json:async()=>read(String(url).split('/').at(-1))});
globalThis.fromUuid=async u=>{
  resolved.push(u);
  const doc=records.find(x=>uuid(x._id)===u);
  return doc?{uuid:u,type:'power',toObject:()=>structuredClone(doc)}:null;
};
globalThis.Item={create:async data=>{created.push(structuredClone(data));return {...data,uuid:'Item.new',effects:[],sheet:{render(){}},createEmbeddedDocuments:async()=>{}};}};
const {IconicItemMancer,readCatalog,describe}=await import('../scripts/iconic-item-mancer.js');

test('manifest, module and release name target D616 v0.3.17',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../module.json',import.meta.url),'utf8'));
  assert.equal(VERSION,'2.1.1');assert.equal(SYSTEM_VERSION,'0.3.17');
  assert.equal(manifest.version,VERSION);assert.equal(manifest.relationships.systems[0].compatibility.minimum,SYSTEM_VERSION);
  assert.match(manifest.download,/\/v2\.1\.1\/iconic-item-mancer-v2\.1\.1\.zip$/);
});
test('module title follows the Multiverse-D616 convention without changing its identity',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../module.json',import.meta.url),'utf8'));
  assert.equal(manifest.title,'Multiverse-D616 - Iconic Item Mancer');
  assert.equal(manifest.id,'iconic-item-mancer');
  assert.equal(IconicItemMancer.DEFAULT_OPTIONS.window.title,manifest.title);
  for(const lang of ['en','pt-BR']){
    const data=JSON.parse(readFileSync(new URL('../lang/'+lang+'.json',import.meta.url),'utf8'));
    assert.equal(data.ICONICITEMMANCER.Title,manifest.title);
  }
});
test('canonical compendia win over stale world copies; unique custom powers are kept',async()=>{
  const c=await readCatalog();
  assert.equal(c.powers.length,8);assert.ok(c.powers.some(p=>p.uuid===uuid('collision1')));assert.ok(c.powers.some(p=>p.uuid===uuid('collision2')));assert.equal(c.origins[0].uuid,originUuid);
  assert.equal(c.powers.find(p=>p.name==='Energy Absorption').prerequisites,'Rank 4');
  assert.ok(c.powers.some(p=>p.uuid==='Item.unique'));assert.ok(!c.powers.some(p=>p.uuid==='Item.world-energy'));
  assert.equal(c.restrictions.length,39);assert.equal(c.specials.length,30);
});
test('a missing compendium fails explicitly rather than presenting an empty catalog',async()=>{
  const original=game.packs;game.packs=new Map();
  try{await assert.rejects(readCatalog(),/Compêndio.*não encontrado/);}finally{game.packs=original;}
});
test('Godzilla powers, Gravity and Plasma saved as independent native power snapshots',async()=>{
  created=[];const app=new IconicItemMancer();await app._ensureCatalog();
  Object.assign(app.draft,{name:'Equipamento de teste',itemType:'item',originUuid,regularPowerUuids:records.slice(0,4).map(x=>uuid(x._id))});
  app._rerender=()=>{};
  app._onChange({target:{dataset:{powerElement:uuid('gravity')},value:'gravity'}});
  app._onChange({target:{dataset:{powerElement:uuid('plasma')},value:'plasma'}});
  const ctx=await app._prepareContext({});
  assert.equal(Object.keys(ELEMENTS).length,17);
  assert.equal(ctx.elementalPowers.length,2);
  assert.equal(ctx.elementalPowers[0].options.length,18);
  assert.ok(ctx.elementalPowers.some(p=>p.options.some(o=>o.value==='gravity'&&o.selected)));
  assert.ok(ctx.elementalPowers.some(p=>p.options.some(o=>o.value==='plasma'&&o.selected)));
  assert.ok(ctx.validation.warnings.includes(PLASMA_NOTICE));
  assert.equal(ctx.powerValue,4);
  const template=readFileSync(new URL('../templates/wizard.hbs',import.meta.url),'utf8');
  assert.match(template,/data-power-element="{{uuid}}"/);assert.match(template,/{{displayName}}/);
  await app._save();
  assert.equal(created.length,1);
  const doc=created[0],a=doc.flags[NS].attachedPowers;
  assert.equal(doc.flags[MOD].systemVersion,SYSTEM_VERSION);assert.equal(doc.flags[MOD].powerValue,4);
  assert.equal(a.length,4);assert.ok(a.every(e=>e.data.type==='power'));
  for(const k of ['burrow','restore']){
    const entry=a.find(e=>e.sourceUuid===uuid(k));
    assert.deepEqual(entry.data.system,records.find(x=>x._id===k).system);
  }
  assert.equal(a.find(e=>e.sourceUuid===uuid('gravity')).data.system.element,'gravity');
  assert.equal(a.find(e=>e.sourceUuid===uuid('plasma')).data.system.element,'plasma');
  assert.ok(records.every(r=>r.system.element===''));
  assert.match(doc.system.description,/Elemental Burst \(Gravity\)/);
  assert.match(doc.system.description,/Elemental Blast \(Plasma\)/);
  assert.match(doc.system.description,/Weakness: Cadmium/);
});
test('invalid element choices are rejected and deselection clears the override',async()=>{
  const app=new IconicItemMancer();await app._ensureCatalog();
  Object.assign(app.draft,{name:'Teste',itemType:'item',originUuid,regularPowerUuids:[uuid('gravity'),uuid('burrow')],powerElements:{[uuid('gravity')]:'invalid'}});
  assert.ok(validateDraft(app.draft,app.catalog).errors.some(e=>/Elemento inválido/.test(e)));
  app._rerender=()=>{};app._onChange({target:{dataset:{powerElement:uuid('gravity')},value:'gravity'}});
  assert.equal(validateDraft(app.draft,app.catalog).errors.length,0);
  app._toggleRegularPower({dataset:{powerUuid:uuid('gravity')},checked:false});
  assert.deepEqual(app.draft.powerElements,{});
  assert.equal(totals(app.draft,app.catalog).powerValue,1);
});
test('reopening imported snapshots preserves user edits even if source UUID is gone; explicit inherit changes only the chosen copy',async()=>{
  const orphan='Item.deleted-source';
  const managed={id:'managed',sourceUuid:orphan,name:'Custom Blast',data:{type:'power',name:'Custom Blast',system:{powerSet:'Elemental Control',numbered:0,element:'plasma',cost:'99',effect:'Custom'},effects:[{name:'Edited'}],flags:{custom:true}}};
  const manual={...structuredClone(managed),id:'manual',data:{...structuredClone(managed.data),system:{...managed.data.system,element:'fire'}}};
  let patch;
  const item={type:'item',name:'Importado Web',img:'i',system:{},flags:{
    [MOD]:{isIconicItem:true,origin:{uuid:originUuid,name:'Animal'},powers:{regular:[{uuid:orphan,name:managed.name}],special:[]},managedPowerIds:['managed'],wornActive:false},
    [NS]:{attachedPowers:[manual,managed]},'iconic-item-mancer-web':{version:'1.1.0'}
  },update:async p=>{patch=p;},effects:[],sheet:{render(){}}};
  const app=new IconicItemMancer({item});resolved=[];await app._ensureCatalog();
  assert.ok(app.catalog.powers.some(p=>p.uuid===orphan&&p.element==='plasma'));
  assert.equal((await app._prepareContext({})).elementalPowers[0].options.find(o=>o.selected).value,'plasma');
  assert.match(describe(app.draft,app.catalog),/Custom Blast \(Plasma\)/);
  await app._save();
  assert.deepEqual(patch['flags.'+NS+'.attachedPowers'],[manual,managed]);assert.equal(resolved.length,0);
  app.draft.powerElements[orphan]='';await app._save();
  const list=patch['flags.'+NS+'.attachedPowers'];
  assert.deepEqual(list[0],manual);assert.deepEqual(list[1],{...managed,data:{...managed.data,system:{...managed.data.system,element:''}}});
  assert.equal(patch['flags.'+MOD].wornActive,false);assert.equal(managed.data.system.element,'plasma');
  assert.equal(patch['flags.'+MOD].managedPowerIds[0],'managed');
});
test('HUD intercept uses native displayed actor, not controlled vehicle token; ordinary powers and disabled controls pass through',()=>{
  const makeActor=id=>({uuid:id,items:new Map()});
  const a=makeActor('Actor.member'),b=makeActor('Actor.vehicle');
  const entry={id:'same-id',sourceUuid:'iconic-item-mancer:special:allspeak',data:{type:'power',name:'Allspeak',system:{}}};
  const item={id:'item',type:'item',actor:a,flags:{[NS]:{attachedPowers:[entry]}}};a.items.set('item',item);
  b.items.set('item',{id:'item',type:'item',actor:b,flags:{[NS]:{attachedPowers:[]}}});
  let stopped=0;const event=(powerId,disabled=false)=>({target:{closest:()=>({dataset:{itemId:'item',powerId},disabled})},preventDefault(){},stopImmediatePropagation(){stopped++;}});
  const context={gameInstance:{...game,user:{isGM:true},multiverseD616:{turnTracker:{canActDuringTimeOut:actor=>{assert.equal(actor,a);return false;}}}},canvasInstance:{tokens:{controlled:[{actor:b}]}},resolveHudContext:()=>({actor:a,token:{actor:b}})};
  assert.equal(interceptSpecialHudClick(event('same-id'),context),true);
  assert.equal(stopped,1);
  assert.equal(interceptSpecialHudClick(event('same-id',true),context),false);
  assert.equal(interceptSpecialHudClick(event('regular'),context),false);
  assert.equal(interceptSpecialHudClick(event('same-id'),{...context,resolveHudContext:()=>({actor:null})}),false);
  assert.equal(stopped,1);
});
test('Swap Items original carrier is not usable by special-power automation',()=>{
  const actor={uuid:'Actor.original',items:[]};
  const item={id:'jacket',type:'item',actor,parent:actor,flags:{[NS]:{nativeLot32Loan:{role:'original'}}}};
  actor.items.push(item);assert.equal(itemUsable(item,actor),false);
  item.flags[NS].nativeLot32Loan.role='copy';assert.equal(itemUsable(item,actor),true);
});
