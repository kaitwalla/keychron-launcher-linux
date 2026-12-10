#!/usr/bin/env node
// Pinned, fail-closed patch for the supplied Launcher V1.5.5 bundle.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUNDLE = 'main.9ac9d4627bb69ceb.js';
const digest = s => crypto.createHash('sha256').update(s).digest('hex');
const ORIGINAL_SHA = '05ce845d107c26905523db50467abc6a7efeb4a206732d5da3402596e6e47971';
const edits = [
 [':null!==this.advancedStringToKeycode(w)?this.advancedStringToKeycode(w):0)', ':null!==this.originalAdvancedStringToKeycode(w)?this.originalAdvancedStringToKeycode(w):0)'],
 ['setKeyMap(U,z){return new e.c', 'setKeyMap(U,z){z={...z,code:_.Eh.persistentModifierCode(z.code)};return new e.c'],
 ['setKeyMap(ee,Q){return new e.c', 'setKeyMap(ee,Q){Q={...Q,code:_.Eh.persistentModifierCode(Q.code)};return new e.c'],
 ['code2Byte(w){const le=', `persistentModifierCode(w){return 3840===w?4064:1792===w?2016:w}code2Byte(w){const raw=this.originalCode2Byte(w),value=this.persistentModifierCode(raw);globalThis.launcherDebug?.record("encode",{binding:w,raw,value,modifiers:value>>8&31,base:value&255,protocol:t.t.prototol});return value}originalCode2Byte(w){const le=`],
 ['advancedStringToKeycode(w){const L=', `advancedStringToKeycode(w){return this.persistentModifierCode(this.originalAdvancedStringToKeycode(w))}originalAdvancedStringToKeycode(w){const L=`],
 ['code2Key(w,L){const ve=', `code2Key(w,L){const kind=3840===w||4064===w?"HYPR":1792===w||2016===w?"MEH":null;const result=kind?{keyCode:kind+"(KC_NO)",keyName:"HYPR"===kind?"Hyper":"Meh",name:"HYPR"===kind?"Hyper":"Meh",keyTitle:"Hold "+("HYPR"===kind?"Control + Shift + Option + Command":"Control + Shift + Option")+" until release",keyVal:w,keyHex:w.toString(16),capName:"HYPR"===kind?"Hyper":"Meh"}:this.originalCode2Key(w,L);globalThis.launcherDebug?.record("decode",{model:L?.name,protocol:L?.protocol,value:w,binding:result.keyCode,modifiers:w>>8&31,base:w&255});return result}originalCode2Key(w,L){const ve=`],
 ['setJson(w,L={}){if(', `setJson(w,L={}){w=w.map(group=>"special"!==group.id?group:{...group,keycodes:[...group.keycodes.filter(key=>!['HYPR(KC_NO)','MEH(KC_NO)'].includes(key.code)),{name:"Hyper",shortName:"Hyper",code:"HYPR(KC_NO)",title:"Hold Control + Shift + Option + Command until release"},{name:"Meh",shortName:"Meh",code:"MEH(KC_NO)",title:"Hold Control + Shift + Option until release"}]});if(`],
];
export { edits as previousEdits };
const layerEdits = [
 ['persistentModifierCode(w){return 3840===w?4064:1792===w?2016:w}', 'persistentModifierCode(w){const {FN_MO13,FN_MO23,_QK_MOMENTARY}=t.t.getKeycodeEnum();return w===FN_MO13?_QK_MOMENTARY+1:w===FN_MO23?_QK_MOMENTARY+2:3840===w?4064:1792===w?2016:w}'],
 [String.raw`this.fnLayerKeycodes=[{name:"Fn(1)\n(Fn3)",code:"FN_MO13",title:"Hold = Layer 1, Hold with Fn2 = Layer 3",shortName:"Fn(1)"},{name:"Fn(2)\n(Fn3)",code:"FN_MO23",title:"Hold = Layer 2, Hold with Fn1 = Layer 3",shortName:"Fn(2)"}]`,
  String.raw`this.originalFnLayerKeycodes=[{name:"Fn(1)\n(Fn3)",code:"FN_MO13",title:"Hold = Layer 1, Hold with Fn2 = Layer 3",shortName:"Fn(1)"},{name:"Fn(2)\n(Fn3)",code:"FN_MO23",title:"Hold = Layer 2, Hold with Fn1 = Layer 3",shortName:"Fn(2)"}],this.fnLayerKeycodes=this.originalFnLayerKeycodes.map((key,index)=>({...key,name:key.shortName,title:"Hold = Layer "+(index+1)}))`],
 ['??this.fnLayerKeycodes.find(le=>le.code===w)??null', '??this.originalFnLayerKeycodes.find(le=>le.code===w)??null'],
];
const currentEdits = [...edits, ...layerEdits];
function patched(original, patchEdits=currentEdits) {
 if (digest(original) !== ORIGINAL_SHA) throw new Error('Unsupported bundle: original SHA-256 mismatch; refusing to patch.');
 let result = original.toString('utf8');
 for (const [before, after] of patchEdits) {
  if (result.split(before).length !== 2) throw new Error('Patch anchor must occur exactly once: '+before);
  result=result.replace(before,after);
 }
 return Buffer.from(result);
}
function recoverOriginal(current, patchEdits) {
 let result=current.toString('utf8');
 for(const [before,after] of [...patchEdits].reverse()) {
  if(result.split(after).length!==2) return null;
  result=result.replace(after,before);
 }
 const original=Buffer.from(result);
 return digest(original)===ORIGINAL_SHA && patched(original,patchEdits).equals(current) ? original : null;
}
// A clone ships the patched bundle but not the ignored local snapshot. Recover
// its exact original by reversing guarded replacements, then verify the digest.
export function readOriginalBundle(root=ROOT) {
 const {live,backup}=paths(root);
 if(fs.existsSync(backup)) {
  const original=fs.readFileSync(backup);
  if(digest(original)!==ORIGINAL_SHA) throw new Error('Unsupported bundle: original SHA-256 mismatch; refusing recovery.');
  return original;
 }
 const current=fs.readFileSync(live);
 if(digest(current)===ORIGINAL_SHA) return current;
 const original=recoverOriginal(current,currentEdits)??recoverOriginal(current,edits);
 if(!original) throw new Error('Unsupported bundle: original SHA-256 mismatch; refusing recovery.');
 return original;
}
function paths(root) {return {live:path.join(root,'web-bundle',BUNDLE), backup:path.join(root,'.launcher-original','web-bundle',BUNDLE)}}
function atomicWrite(file, bytes) {const temp=file+'.hyper-meh.tmp';fs.writeFileSync(temp,bytes);fs.renameSync(temp,file)}
export function applyPatch(root=ROOT) {
 const {live,backup}=paths(root), current=fs.readFileSync(live);
 const original=readOriginalBundle(root), expected=patched(original);
 const alreadyPatched=current.equals(expected);
 if (!alreadyPatched&&!current.equals(original)&&!current.equals(patched(original,edits))) {
  throw new Error('Live bundle differs from original and expected patch; refusing overwrite.');
 }
 if (!fs.existsSync(backup)) {
  fs.mkdirSync(path.dirname(path.dirname(backup)),{recursive:true});
  fs.cpSync(path.join(root,'web-bundle'),path.dirname(backup),{recursive:true,errorOnExist:true,force:false});
  atomicWrite(backup,original);
 }
 if (alreadyPatched) return 'already patched';
 atomicWrite(live,expected);return 'patched';
}
export function rollbackPatch(root=ROOT) {
 const {live}=paths(root), original=readOriginalBundle(root), expected=patched(original), current=fs.readFileSync(live);
 if (!current.equals(expected)&&!current.equals(original)&&!current.equals(patched(original,edits))) {
  throw new Error('Live bundle has other edits; refusing rollback.');
 }
 atomicWrite(live,original);return 'rolled back';
}
export function verifyPatch(root=ROOT) {
 const {live}=paths(root);
 if (!fs.readFileSync(live).equals(patched(readOriginalBundle(root)))) throw new Error('Patch is missing or modified.');
 return 'patch verified';
}
if (process.argv[1] && fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))) {
 try {const action=process.argv[2]||'apply';const fn={apply:applyPatch,rollback:rollbackPatch,verify:verifyPatch}[action];if(!fn)throw new Error('Usage: node scripts/patch-hyper-meh.mjs [apply|rollback|verify]');console.log(fn())}catch(error){console.error(error.message);process.exitCode=1}
}
