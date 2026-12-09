#!/usr/bin/env node
// Pinned, fail-closed patch for the supplied Launcher V1.5.6 bundle.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUNDLE = 'main.feac53d244a9d2a4.js';
const digest = s => crypto.createHash('sha256').update(s).digest('hex');
const ORIGINAL_SHA = 'b3c701c200f531249045fb75e0587490aee555a8c80f6066854ff4549ec10bc8';
const edits = [
 [':null!==this.advancedStringToKeycode(f)?this.advancedStringToKeycode(f):0)', ':null!==this.originalAdvancedStringToKeycode(f)?this.originalAdvancedStringToKeycode(f):0)'],
 ['setKeyMap(L,I){return new e.c', 'setKeyMap(L,I){I={...I,code:v.Eh.persistentModifierCode(I.code)};return new e.c'],
 ['setKeyMap(q,Q){return new e.c', 'setKeyMap(q,Q){Q={...Q,code:v.Eh.persistentModifierCode(Q.code)};return new e.c'],
 ['code2Byte(f){const W=', `persistentModifierCode(f){return 3840===f?4064:1792===f?2016:f}code2Byte(f){const raw=this.originalCode2Byte(f),value=this.persistentModifierCode(raw);globalThis.launcherDebug?.record("encode",{binding:f,raw,value,modifiers:value>>8&31,base:value&255,protocol:t.t.prototol});return value}originalCode2Byte(f){const W=`],
 ['advancedStringToKeycode(f){const z=', `advancedStringToKeycode(f){return this.persistentModifierCode(this.originalAdvancedStringToKeycode(f))}originalAdvancedStringToKeycode(f){const z=`],
 ['code2Key(f,z){const K=', `code2Key(f,z){const kind=3840===f||4064===f?"HYPR":1792===f||2016===f?"MEH":null;const result=kind?{keyCode:kind+"(KC_NO)",keyName:"HYPR"===kind?"Hyper":"Meh",name:"HYPR"===kind?"Hyper":"Meh",keyTitle:"Hold "+("HYPR"===kind?"Control + Shift + Option + Command":"Control + Shift + Option")+" until release",keyVal:f,keyHex:f.toString(16),capName:"HYPR"===kind?"Hyper":"Meh"}:this.originalCode2Key(f,z);globalThis.launcherDebug?.record("decode",{model:z?.name,protocol:z?.protocol,value:f,binding:result.keyCode,modifiers:f>>8&31,base:f&255});return result}originalCode2Key(f,z){const K=`],
 ['setJson(f,z={}){if(', `setJson(f,z={}){f=f.map(group=>"special"!==group.id?group:{...group,keycodes:[...group.keycodes.filter(key=>!['HYPR(KC_NO)','MEH(KC_NO)'].includes(key.code)),{name:"Hyper",shortName:"Hyper",code:"HYPR(KC_NO)",title:"Hold Control + Shift + Option + Command until release"},{name:"Meh",shortName:"Meh",code:"MEH(KC_NO)",title:"Hold Control + Shift + Option until release"}]});if(`],
];
function patched(original) {
 if (digest(original) !== ORIGINAL_SHA) throw new Error('Unsupported bundle: original SHA-256 mismatch; refusing to patch.');
 let result = original.toString('utf8');
 for (const [before, after] of edits) {
  if (result.split(before).length !== 2) throw new Error('Patch anchor must occur exactly once: '+before);
  result=result.replace(before,after);
 }
 return Buffer.from(result);
}
// A clone ships the patched bundle but not the ignored local snapshot. Recover
// its exact original by reversing guarded replacements, then verify the digest.
export function readOriginalBundle(root=ROOT) {
 const {live,backup}=paths(root);
 if(fs.existsSync(backup)) return fs.readFileSync(backup);
 const current=fs.readFileSync(live);
 if(digest(current)===ORIGINAL_SHA) return current;
 let result=current.toString('utf8');
 for(const [before,after] of [...edits].reverse()) {
  if(result.split(after).length!==2) throw new Error('Unsupported bundle: original SHA-256 mismatch; refusing recovery.');
  result=result.replace(after,before);
 }
 const original=Buffer.from(result);
 if(digest(original)!==ORIGINAL_SHA) throw new Error('Unsupported bundle: original SHA-256 mismatch; refusing recovery.');
 return original;
}
function paths(root) {return {live:path.join(root,'web-bundle',BUNDLE), backup:path.join(root,'.launcher-original','web-bundle',BUNDLE)}}
function atomicWrite(file, bytes) {const temp=file+'.hyper-meh.tmp';fs.writeFileSync(temp,bytes);fs.renameSync(temp,file)}
export function applyPatch(root=ROOT) {
 const {live,backup}=paths(root), current=fs.readFileSync(live);
 if (!fs.existsSync(backup)) {
  // Validate BEFORE creating a complete untouched application snapshot.
  const recovered=readOriginalBundle(root);
  patched(recovered);
  fs.mkdirSync(path.dirname(path.dirname(backup)),{recursive:true});
  fs.cpSync(path.join(root,'web-bundle'),path.dirname(backup),{recursive:true,errorOnExist:true,force:false});
  atomicWrite(backup,recovered);
 }
 const original=fs.readFileSync(backup), expected=patched(original);
 if (current.equals(expected)) return 'already patched';
 if (!current.equals(original)) throw new Error('Live bundle differs from original and expected patch; refusing overwrite.');
 atomicWrite(live,expected);return 'patched';
}
export function rollbackPatch(root=ROOT) {
 const {live}=paths(root), original=readOriginalBundle(root), expected=patched(original), current=fs.readFileSync(live);
 if (!current.equals(expected)&&!current.equals(original)) throw new Error('Live bundle has other edits; refusing rollback.');
 atomicWrite(live,original);return 'rolled back';
}
export function verifyPatch(root=ROOT) {
 const {live,backup}=paths(root);
 if (!fs.readFileSync(live).equals(patched(readOriginalBundle(root)))) throw new Error('Patch is missing or modified.');
 return 'patch verified';
}
if (process.argv[1] && fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))) {
 try {const action=process.argv[2]||'apply';const fn={apply:applyPatch,rollback:rollbackPatch,verify:verifyPatch}[action];if(!fn)throw new Error('Usage: node scripts/patch-hyper-meh.mjs [apply|rollback|verify]');console.log(fn())}catch(error){console.error(error.message);process.exitCode=1}
}
