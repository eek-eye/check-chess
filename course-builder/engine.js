// Check Trapper: a small chess engine with a trap-setting personality.
// Mailbox 10x12 board, alpha-beta search, and a root layer that prefers traps, sacrifices and attacking moves.
"use strict";
const TR=(()=>{
const EMPTY=0,OFF=7,P=1,N=2,B=3,R=4,Q=5,K=6;
const VAL=[0,100,320,330,500,900,0];
const N_D=[-21,-19,-12,-8,8,12,19,21],B_D=[-11,-9,9,11],R_D=[-10,-1,1,10],K_D=[-11,-10,-9,-1,1,9,10,11];
const sq120=(f,r)=>21+f+(7-r)*10; // r: 0=rank1
const SQ64=new Int8Array(120).fill(-1),SQ120=new Int8Array(64);
for(let r=0;r<8;r++)for(let f=0;f<8;f++){const s=sq120(f,r);SQ64[s]=(7-r)*8+f;SQ120[(7-r)*8+f]=s;} // 64-index: a8=0 .. h1=63
const name=s=>{const i=SQ64[s];return "abcdefgh"[i&7]+(8-(i>>3));};
// piece-square tables (a8..h1, white's view), mg/eg
const PST_MG=[null,
[0,0,0,0,0,0,0,0,98,134,61,95,68,126,34,-11,-6,7,26,31,65,56,25,-20,-14,13,6,21,23,12,17,-23,-27,-2,-5,12,17,6,10,-25,-26,-4,-4,-10,3,3,33,-12,-35,-1,-20,-23,-15,24,38,-22,0,0,0,0,0,0,0,0],
[-167,-89,-34,-49,61,-97,-15,-107,-73,-41,72,36,23,62,7,-17,-47,60,37,65,84,129,73,44,-9,17,19,53,37,69,18,22,-13,4,16,13,28,19,21,-8,-23,-9,12,10,19,17,25,-16,-29,-53,-12,-3,-1,18,-14,-19,-105,-21,-58,-33,-17,-28,-19,-23],
[-29,4,-82,-37,-25,-42,7,-8,-26,16,-18,-13,30,59,18,-47,-16,37,43,40,35,50,37,-2,-4,5,19,50,37,37,7,-2,-6,13,13,26,34,12,10,4,0,15,15,15,14,27,18,10,4,15,16,0,7,21,33,1,-33,-3,-14,-21,-13,-12,-39,-21],
[32,42,32,51,63,9,31,43,27,32,58,62,80,67,26,44,-5,19,26,36,17,45,61,16,-24,-11,7,26,24,35,-8,-20,-36,-26,-12,-1,9,-7,6,-23,-45,-25,-16,-17,3,0,-5,-33,-44,-16,-20,-9,-1,11,-6,-71,-19,-13,1,17,16,7,-37,-26],
[-28,0,29,12,59,44,43,45,-24,-39,-5,1,-16,57,28,54,-13,-17,7,8,29,56,47,57,-27,-27,-16,-16,-1,17,-2,1,-9,-26,-9,-10,-2,-4,3,-3,-14,2,-11,-2,-5,2,14,5,-35,-8,11,2,8,15,-3,1,-1,-18,-9,10,-15,-25,-31,-50],
[-65,23,16,-15,-56,-34,2,13,29,-1,-20,-7,-8,-4,-38,-29,-9,24,2,-16,-20,6,22,-22,-17,-20,-12,-27,-30,-25,-14,-36,-49,-1,-27,-39,-46,-44,-33,-51,-14,-14,-22,-46,-44,-30,-15,-27,1,7,-8,-64,-43,-16,9,8,-15,36,12,-54,8,-28,24,14]];
const PST_EG=[null,
[0,0,0,0,0,0,0,0,178,173,158,134,147,132,165,187,94,100,85,67,56,53,82,84,32,24,13,5,-2,4,17,17,13,9,-3,-7,-7,-8,3,-1,4,7,-6,1,0,-5,-1,-8,13,8,8,10,13,0,2,-7,0,0,0,0,0,0,0,0],
[-58,-38,-13,-28,-31,-27,-63,-99,-25,-8,-25,-2,-9,-25,-24,-52,-24,-20,10,9,-1,-9,-19,-41,-17,3,22,22,22,11,8,-18,-18,-6,16,25,16,17,4,-18,-23,-3,-1,15,10,-3,-20,-22,-42,-20,-10,-5,-2,-20,-23,-44,-29,-51,-23,-15,-22,-18,-50,-64],
[-14,-21,-11,-8,-7,-9,-17,-24,-8,-4,7,-12,-3,-13,-4,-14,2,-8,0,-1,-2,6,0,4,-3,9,12,9,14,10,3,2,-6,3,13,19,7,10,-3,-9,-12,-3,8,10,13,3,-7,-15,-14,-18,-7,-1,4,-9,-15,-27,-23,-9,-23,-5,-9,-16,-5,-17],
[13,10,18,15,12,12,8,5,11,13,13,11,-3,3,8,3,7,7,7,5,4,-3,-5,-3,4,3,13,1,2,1,-1,2,3,5,8,4,-5,-6,-8,-11,-4,0,-5,-1,-7,-12,-8,-16,-6,-6,0,2,-9,-9,-11,-3,-9,2,3,-1,-5,-13,4,-20],
[-9,22,22,27,27,19,10,20,-17,20,32,41,58,25,30,0,-20,6,9,49,47,35,19,9,3,22,24,45,57,40,57,36,-18,28,19,47,31,34,39,23,-16,-27,15,6,9,17,10,5,-22,-23,-30,-16,-16,-23,-36,-32,-33,-28,-22,-43,-5,-32,-20,-41],
[-74,-35,-18,-18,-11,15,4,-17,-12,17,14,17,17,38,23,11,10,17,23,15,20,45,44,13,-8,22,24,27,26,33,26,3,-18,-4,21,24,27,23,9,-11,-19,-3,11,21,23,16,7,-9,-27,-11,4,13,14,4,-5,-17,-53,-34,-21,-11,-28,-14,-24,-43]];
const MGV=[0,82,337,365,477,1025,0],EGV=[0,94,281,297,512,936,0],PH=[0,0,1,1,2,4,0];
// precompute per-square scores for both colors (index by 120-square)
const MG=[],EG=[];for(let c=0;c<2;c++){MG[c]=[];EG[c]=[];for(let p=1;p<=6;p++){MG[c][p]=new Int16Array(120);EG[c][p]=new Int16Array(120);
 for(let i=0;i<64;i++){const s=SQ120[i],j=c===0?i:((7-(i>>3))*8+(i&7));MG[c][p][s]=MGV[p]+PST_MG[p][j];EG[c][p][s]=EGV[p]+PST_EG[p][j];}}}
// zobrist (two 32-bit halves)
let seed=0x9e3779b9;const rnd=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed|0;};
const ZA=new Int32Array(13*120),ZB=new Int32Array(13*120);for(let i=0;i<ZA.length;i++){ZA[i]=rnd();ZB[i]=rnd();}
const ZSA=rnd(),ZSB=rnd(),ZCA=new Int32Array(16),ZCB=new Int32Array(16),ZEA=new Int32Array(120),ZEB=new Int32Array(120);
for(let i=0;i<16;i++){ZCA[i]=rnd();ZCB[i]=rnd();}for(let i=0;i<120;i++){ZEA[i]=rnd();ZEB[i]=rnd();}
const pidx=p=>p+6; // -6..6 -> 0..12

class Pos{
 constructor(){this.b=new Int8Array(120).fill(OFF);for(const s of SQ120)this.b[s]=EMPTY;this.side=1;this.castle=0;this.ep=0;this.half=0;this.ply=0;
  this.ha=0;this.hb=0;this.mg=[0,0];this.eg=[0,0];this.phase=0;this.kings=[0,0];this.hist=[];this.stack=[];}
 setFen(f){const [pl,t,c,e,h]=f.trim().split(/\s+/);for(const s of SQ120)this.b[s]=EMPTY;let i=0;
  for(const ch of pl){if(ch==="/")continue;if(/\d/.test(ch)){i+=+ch;continue;}const lo=ch.toLowerCase(),p=" pnbrqk".indexOf(lo);this.b[SQ120[i]]=ch===lo?-p:p;i++;}
  this.side=t==="b"?-1:1;this.castle=(c.includes("K")?1:0)|(c.includes("Q")?2:0)|(c.includes("k")?4:0)|(c.includes("q")?8:0);
  this.ep=e&&e!=="-"?sq120("abcdefgh".indexOf(e[0]),+e[1]-1):0;this.half=+h||0;this.hist=[];this.stack=[];this.recalc();return this;}
 recalc(){this.mg=[0,0];this.eg=[0,0];this.phase=0;this.ha=0;this.hb=0;
  for(const s of SQ120){const p=this.b[s];if(!p)continue;const c=p>0?0:1,a=Math.abs(p);this.mg[c]+=MG[c][a][s];this.eg[c]+=EG[c][a][s];this.phase+=PH[a];this.ha^=ZA[pidx(p)*120+s];this.hb^=ZB[pidx(p)*120+s];if(a===K)this.kings[c]=s;}
  if(this.side<0){this.ha^=ZSA;this.hb^=ZSB;}this.ha^=ZCA[this.castle];this.hb^=ZCB[this.castle];if(this.ep){this.ha^=ZEA[this.ep];this.hb^=ZEB[this.ep];}}
 fen(){let o="",i=0;for(let r=0;r<8;r++){let e=0;for(let f=0;f<8;f++){const p=this.b[SQ120[r*8+f]];if(!p)e++;else{if(e){o+=e;e=0;}const ch=" pnbrqk"[Math.abs(p)];o+=p>0?ch.toUpperCase():ch;}}if(e)o+=e;if(r<7)o+="/";}
  const c=(this.castle&1?"K":"")+(this.castle&2?"Q":"")+(this.castle&4?"k":"")+(this.castle&8?"q":"")||"-";return `${o} ${this.side>0?"w":"b"} ${c} ${this.ep?name(this.ep):"-"} ${this.half} 1`;}
 attacked(s,by){const b=this.b;// by: 1 white, -1 black
  const pd=by>0?[9,11]:[-9,-11];for(const d of pd)if(b[s+d]===P*by)return true;
  for(const d of N_D)if(b[s+d]===N*by)return true;for(const d of K_D)if(b[s+d]===K*by)return true;
  for(const d of B_D){let t=s+d;while(b[t]===EMPTY)t+=d;if(b[t]===B*by||b[t]===Q*by)return true;}
  for(const d of R_D){let t=s+d;while(b[t]===EMPTY)t+=d;if(b[t]===R*by||b[t]===Q*by)return true;}return false;}
 inCheck(){return this.attacked(this.kings[this.side>0?0:1],-this.side);}
 // move: from | to<<7 | promo<<14 | flag<<17  (flag 1 ep, 2 castle, 4 double)
 gen(caps){const b=this.b,me=this.side,out=[];
  for(const s of SQ120){const p=b[s];if(!p||(p>0)!==(me>0))continue;const a=p*me;
   if(a===P){const f=me>0?-10:10,start=me>0?(s>=81&&s<=88):(s>=31&&s<=38),last=me>0?(s>=31&&s<=38):(s>=81&&s<=88),t=s+f;
    if(b[t]===EMPTY){if(last){for(const pr of [Q,R,B,N])out.push(s|t<<7|pr<<14);}else if(!caps){out.push(s|t<<7);if(start&&b[t+f]===EMPTY)out.push(s|(t+f)<<7|4<<17);}}
    for(const d of [f-1,f+1]){const u=s+d,q=b[u];if(q!==OFF&&q&&(q>0)!==(me>0)){if(last){for(const pr of [Q,R,B,N])out.push(s|u<<7|pr<<14);}else out.push(s|u<<7);}else if(u===this.ep&&this.ep)out.push(s|u<<7|1<<17);}
   }else if(a===N||a===K){for(const d of a===N?N_D:K_D){const t=s+d,q=b[t];if(q===OFF)continue;if(q===EMPTY){if(!caps)out.push(s|t<<7);}else if((q>0)!==(me>0))out.push(s|t<<7);}
    if(a===K&&!caps){const c=this.castle;if(me>0){if(c&1&&!b[96]&&!b[97]&&b[98]===R&&!this.attacked(95,-1)&&!this.attacked(96,-1)&&!this.attacked(97,-1))out.push(95|97<<7|2<<17);
      if(c&2&&!b[94]&&!b[93]&&!b[92]&&b[91]===R&&!this.attacked(95,-1)&&!this.attacked(94,-1)&&!this.attacked(93,-1))out.push(95|93<<7|2<<17);}
     else{if(c&4&&!b[26]&&!b[27]&&b[28]===-R&&!this.attacked(25,1)&&!this.attacked(26,1)&&!this.attacked(27,1))out.push(25|27<<7|2<<17);
      if(c&8&&!b[24]&&!b[23]&&!b[22]&&b[21]===-R&&!this.attacked(25,1)&&!this.attacked(24,1)&&!this.attacked(23,1))out.push(25|23<<7|2<<17);}}
   }else{const dirs=a===B?B_D:a===R?R_D:K_D;for(const d of dirs){let t=s+d;while(true){const q=b[t];if(q===OFF)break;if(q===EMPTY){if(!caps)out.push(s|t<<7);}else{if((q>0)!==(me>0))out.push(s|t<<7);break;}t+=d;}}}}
  return out;}
 put(s,p){this.b[s]=p;const c=p>0?0:1,a=p>0?p:-p;this.mg[c]+=MG[c][a][s];this.eg[c]+=EG[c][a][s];this.phase+=PH[a];this.ha^=ZA[pidx(p)*120+s];this.hb^=ZB[pidx(p)*120+s];}
 take(s){const p=this.b[s];this.b[s]=EMPTY;const c=p>0?0:1,a=p>0?p:-p;this.mg[c]-=MG[c][a][s];this.eg[c]-=EG[c][a][s];this.phase-=PH[a];this.ha^=ZA[pidx(p)*120+s];this.hb^=ZB[pidx(p)*120+s];return p;}
 make(m){const fr=m&127,to=(m>>7)&127,pr=(m>>14)&7,fl=m>>17,me=this.side,b=this.b;
  const u={m,cap:b[to],castle:this.castle,ep:this.ep,half:this.half,ha:this.ha,hb:this.hb,mg0:this.mg[0],mg1:this.mg[1],eg0:this.eg[0],eg1:this.eg[1],ph:this.phase,k0:this.kings[0],k1:this.kings[1]};
  this.hist.push(this.ha);this.stack.push(u);
  this.ha^=ZCA[this.castle];this.hb^=ZCB[this.castle];if(this.ep){this.ha^=ZEA[this.ep];this.hb^=ZEB[this.ep];}
  let cap=0;if(fl&1){const cs=to+(me>0?10:-10);cap=this.take(cs);u.epcap=cs;}else if(b[to])cap=this.take(to);
  const p=this.take(fr);this.put(to,pr?pr*me:p);
  if(fl&2){if(to===97){this.put(96,this.take(98));}else if(to===93){this.put(94,this.take(91));}else if(to===27){this.put(26,this.take(28));}else if(to===23){this.put(24,this.take(21));}}
  if((p>0?p:-p)===K)this.kings[me>0?0:1]=to;
  this.castle&=CR[fr]&CR[to];this.ep=fl&4?(fr+to)>>1:0;this.half=(cap||(p>0?p:-p)===P)?0:this.half+1;
  this.ha^=ZCA[this.castle];this.hb^=ZCB[this.castle];if(this.ep){this.ha^=ZEA[this.ep];this.hb^=ZEB[this.ep];}
  this.side=-me;this.ha^=ZSA;this.hb^=ZSB;this.ply++;
  if(this.attacked(this.kings[me>0?0:1],-me)){this.unmake();return false;}return true;}
 unmake(){const u=this.stack.pop();this.hist.pop();const m=u.m,fr=m&127,to=(m>>7)&127,pr=(m>>14)&7,fl=m>>17;this.side=-this.side;const me=this.side,b=this.b;
  let p=b[to];if(pr)p=P*me;b[fr]=p;b[to]=fl&1?EMPTY:u.cap;if(fl&1)b[u.epcap]=-P*me;
  if(fl&2){if(to===97){b[98]=b[96];b[96]=EMPTY;}else if(to===93){b[91]=b[94];b[94]=EMPTY;}else if(to===27){b[28]=b[26];b[26]=EMPTY;}else if(to===23){b[21]=b[24];b[24]=EMPTY;}}
  this.castle=u.castle;this.ep=u.ep;this.half=u.half;this.ha=u.ha;this.hb=u.hb;this.mg[0]=u.mg0;this.mg[1]=u.mg1;this.eg[0]=u.eg0;this.eg[1]=u.eg1;this.phase=u.ph;this.kings[0]=u.k0;this.kings[1]=u.k1;this.ply--;}
 makeNull(){const u={m:0,ep:this.ep,ha:this.ha,hb:this.hb};this.stack.push(u);this.hist.push(this.ha);if(this.ep){this.ha^=ZEA[this.ep];this.hb^=ZEB[this.ep];}this.ep=0;this.side=-this.side;this.ha^=ZSA;this.hb^=ZSB;this.ply++;}
 unmakeNull(){const u=this.stack.pop();this.hist.pop();this.side=-this.side;this.ep=u.ep;this.ha=u.ha;this.hb=u.hb;this.ply--;}
 legal(){const out=[];for(const m of this.gen(false)){if(this.make(m)){this.unmake();out.push(m);}}return out;}
 uci(m){const pr=(m>>14)&7;return name(m&127)+name((m>>7)&127)+(pr?" pnbrqk"[pr]:"");}
 fromUci(u){for(const m of this.legal())if(this.uci(m)===u)return m;return 0;}
 rep(){let n=0;for(let i=this.hist.length-2,k=0;i>=0&&k<this.half;i-=2,k+=2)if(this.hist[i]===this.ha&&++n>=1)return true;return false;}
}
const CR=new Int8Array(120).fill(15);CR[95]=12;CR[98]=14;CR[91]=13;CR[25]=3;CR[28]=11;CR[21]=7;
function perft(p,d){if(!d)return 1;let n=0;for(const m of p.gen(false)){if(p.make(m)){n+=d===1?1:perft(p,d-1);p.unmake();}}return n;}
return {Pos,perft,VAL,P,N,B,R,Q,K,EMPTY,OFF,N_D,B_D,R_D,K_D,MG,EG,SQ120,SQ64,name};
})();
if(typeof module!=="undefined")module.exports=TR;
