const fs=require('fs');
const {loadToc,makeReader}=require('./qdb');
const path=require('path');
// 와우 포에버 AddOns 폴더. 다르면 ADDONS 환경 변수로 지정한다.
const ADDONS=process.env.ADDONS||"C:/Program Files (x86)/World of Warcraft/_forever_/Interface/AddOns";
const A=path.join(ADDONS,"QuestieDB")+"/";
// 중간 결과(quests.json, npcs.json)는 커밋하지 않는 build 폴더에 둔다.
const BUILD=path.join(__dirname,"build"); fs.mkdirSync(BUILD,{recursive:true});
const map=loadToc(A+"QuestieDB_Forever.toc"); const r=makeReader(map);
const s=v=>Buffer.isBuffer(v)?v.toString('utf8'):v;
// l10n
let ko={}; try{ ko=r.compressed('X-l10n-koKR-Quest'); }catch(e){console.error('l10n',e.message)}
let koN={}; try{ koN=r.compressed('X-l10n-koKR-Npc'); }catch(e){console.error('l10nnpc',e.message)}
const k1=Object.keys(ko)[0]; console.error('ko sample', k1, JSON.stringify(ko[k1]).slice(0,200));
// xp
const xp={};
for (const f of ['support/Forever/QuestXP/xpDB-classic.lua','support/Forever/QuestXP/xpDB-traces.lua']) {
  const t=fs.readFileSync(A+f,'utf8'); const re=/\[(\d+)\]\s*=\s*\{(-?\d+),\s*(\d+)\}/g; let m; let n=0;
  while((m=re.exec(t))){ xp[m[1]]={lvl:+m[2],xp:+m[3],src:f.includes('traces')?'trace':'classic'}; n++; } console.error(f,n);
}
const ids=r.compressed('X-Quest-IDS'); const npcIds=r.compressed('X-Npc-IDS'); const koQ={}; ids.forEach((id,i)=>{const v=ko[0]&&ko[0][i]; if(v) koQ[id]=s(v);}); const koNp={}; npcIds.forEach((id,i)=>{const v=koN[0]&&koN[0][i]; if(v) koNp[id]=s(v);}); console.error('ko lens',ko[0]&&ko[0].length,ids.length,koN[0]&&koN[0].length,npcIds.length);
const npcCache={};
function npc(id){ if(npcCache[id]!==undefined) return npcCache[id];
  const row=r.raw(`X-Npc-${id}-S`); if(!row) return npcCache[id]=null;
  const sp=r.raw(`X-Npc-${id}-7`);
  const nm=koNp[id]||s(row[1]);
  return npcCache[id]={id,name:s(nm),en:s(row[1]),zone:row[9],spawns:sp};
}
const out=[]; const g=(x,i)=>{ if(!x) return null; const v=Array.isArray(x)?x[i]:x[i+1]; return v&&v.length?v:null; };
for (const id of ids){
  const row=r.raw(`X-Quest-${id}-S`); if(!row) continue;
  const f=i=>r.raw(`X-Quest-${id}-${i}`);
  const kname=koQ[id]||null;
  const st=f(2), fi=f(3);
  const q={id,name:kname||s(row[1]),en:s(row[1]),req:row[4]||0,lvl:row[5]||0,races:row[6]||0,classes:row[7]||0,zone:row[17]||0,
    flags:row[23]||0,special:row[24]||0,sourceItem:row[11]||null,
    startNpc:g(st,0),startObj:g(st,1),startItem:g(st,2),endNpc:g(fi,0),endObj:g(fi,1),
    preGroup:f(12),preSingle:f(13),next:row[22]||null,exclusive:f(16),breadcrumbFor:row[27]||null,skill:f(18),minRep:f(19),parent:row[25]||null,
    maxLevel:row[32]||null, objectives:f(10), xp:xp[id]||null};
  out.push(q);
}
fs.writeFileSync(path.join(BUILD,'quests.json'),JSON.stringify(out));
// collect npcs referenced
const need=new Set(); for(const q of out){ for(const k of ['startNpc','endNpc']) if(Array.isArray(q[k])) q[k].forEach(x=>need.add(x)); }
const npcs={}; for(const id of need){ const n=npc(id); if(n) npcs[id]=n; }
fs.writeFileSync(path.join(BUILD,'npcs.json'),JSON.stringify(npcs));
console.error('quests',out.length,'npcs',Object.keys(npcs).length);
