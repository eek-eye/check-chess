// Search + evaluation + the trapper personality (uses TR from engine.js)
"use strict";
const TS=(TR=>{
const {Pos,VAL,P,N,B,R,Q,K,EMPTY,OFF,N_D,B_D,R_D,K_D}=TR;
const MATE=30000,INF=32000;
const TT_BITS=20,TT_SIZE=1<<TT_BITS,TT_MASK=TT_SIZE-1;
const ttA=new Int32Array(TT_SIZE),ttB=new Int32Array(TT_SIZE),ttM=new Int32Array(TT_SIZE),ttS=new Int32Array(TT_SIZE),ttD=new Int8Array(TT_SIZE),ttF=new Int8Array(TT_SIZE);
const EXACT=1,LOWER=2,UPPER=3;
let nodes=0,stopAt=0,stopped=false,maxNodes=1e12;const killers=[],hist=new Int32Array(2*120*120);
const PASSED=[0,10,15,25,45,75,120,0];
const ATT_W=[0,0,22,22,40,80,0];
function evaluate(p,aggr){const b=p.b;let ph=p.phase>24?24:p.phase;let mg=p.mg[0]-p.mg[1],eg=p.eg[0]-p.eg[1];
 // pawns
 const wf=new Int8Array(10),bf=new Int8Array(10),wmax=new Int8Array(10).fill(-1),bmin=new Int8Array(10).fill(9);let wb=0,bb=0,score=0;
 for(let s=21;s<=98;s++){const q=b[s];if(q===P){const f=s%10;wf[f]++;}else if(q===-P){bf[s%10]++;}else if(q===B)wb++;else if(q===-B)bb++;}
 if(wb>=2){mg+=30;eg+=45;}if(bb>=2){mg-=30;eg-=45;}
 for(let s=21;s<=98;s++){const q=b[s];if(q!==P&&q!==-P)continue;const f=s%10,r=9-Math.floor(s/10);// r: 1..8 (rank)
  if(q===P){if(wf[f]>1){mg-=8;eg-=14;}if(!wf[f-1]&&!wf[f+1]){mg-=10;eg-=12;}
   let passed=true;for(let t=s-10;t>20;t-=10){if(b[t]===-P||b[t-1]===-P||b[t+1]===-P){passed=false;break;}}if(passed){mg+=PASSED[r-1]>>1;eg+=PASSED[r-1];}}
  else{if(bf[f]>1){mg+=8;eg+=14;}if(!bf[f-1]&&!bf[f+1]){mg+=10;eg+=12;}
   let passed=true;for(let t=s+10;t<99;t+=10){if(b[t]===P||b[t-1]===P||b[t+1]===P){passed=false;break;}}if(passed){mg-=PASSED[8-r]>>1;eg-=PASSED[8-r];}}}
 // mobility + king attack
 let att=[0,0],attn=[0,0];const kz=[p.kings[1],p.kings[0]];// zone of the enemy king for each color
 for(let s=21;s<=98;s++){const q=b[s];if(q===EMPTY||q===OFF)continue;const a=q>0?q:-q;if(a===P||a===K)continue;const c=q>0?0:1,ek=kz[c];let mob=0,hit=0;
  if(a===N){for(const d of N_D){const t=s+d,v=b[t];if(v===OFF)continue;if(v===EMPTY||(v>0)!==(q>0))mob++;const dd=t-ek;if(dd===0||dd===1||dd===-1||dd===10||dd===-10||dd===9||dd===-9||dd===11||dd===-11)hit++;}}
  else{const dirs=a===B?B_D:a===R?R_D:K_D;for(const d of dirs){let t=s+d;while(true){const v=b[t];if(v===OFF)break;mob++;const dd=t-ek;if(dd===0||dd===1||dd===-1||dd===10||dd===-10||dd===9||dd===-9||dd===11||dd===-11)hit++;if(v!==EMPTY)break;t+=d;}}}
  const mw=a===N?4:a===B?5:a===R?3:2,sg=c===0?1:-1;mg+=sg*mob*mw;eg+=sg*mob*mw;if(hit){att[c]+=ATT_W[a]*hit;attn[c]++;}}
 // king safety: attackers near the enemy king (the trapper weighs its own attack more)
 const ks=c=>attn[c]>=2?att[c]*attn[c]/3:att[c]/3;const aw=1+aggr;mg+=Math.round(ks(0)*(p.side>0?aw:1))-Math.round(ks(1)*(p.side<0?aw:1));
 // pawn shield
 const shield=(ks,c)=>{const d=c===0?-10:10;let n=0;for(const o of [-1,0,1]){const t=ks+d+o;if(b[t]===(c===0?P:-P))n++;else if(b[t+d]===(c===0?P:-P))n+=.5;}return n;};
 mg+=Math.round(shield(p.kings[0],0)*12)-Math.round(shield(p.kings[1],1)*12);
 score=Math.round((mg*ph+eg*(24-ph))/24);
 return (score*p.side)+12;}
function store(p,d,s,f,m,ply){const i=p.ha&TT_MASK;if(s>MATE-500)s+=ply;else if(s<-MATE+500)s-=ply;ttA[i]=p.ha;ttB[i]=p.hb;ttD[i]=d;ttS[i]=s;ttF[i]=f;ttM[i]=m;}
function probeMove(p){const i=p.ha&TT_MASK;return ttA[i]===p.ha&&ttB[i]===p.hb?ttM[i]:0;}
function order(p,ms,tm,ply){const b=p.b,sc=new Int32Array(ms.length),k=killers[ply]||[0,0],si=p.side>0?0:1;
 for(let i=0;i<ms.length;i++){const m=ms[i],to=(m>>7)&127,fr=m&127,v=b[to],pr=(m>>14)&7;
  if(m===tm)sc[i]=1e7;else if(v||(m>>17)&1){const vv=v?(v>0?v:-v):1,aa=b[fr]>0?b[fr]:-b[fr];sc[i]=1e6+VAL[vv]*10-VAL[aa]/10;}else if(pr)sc[i]=9e5+pr;else if(m===k[0])sc[i]=8e5;else if(m===k[1])sc[i]=7e5;else sc[i]=hist[si*14400+fr*120+to];}
 const idx=[...ms.keys()].sort((a,b2)=>sc[b2]-sc[a]);return idx.map(i=>ms[i]);}
function quiesce(p,alpha,beta,ply,aggr){nodes++;if((nodes&255)===0&&(Date.now()>stopAt||nodes>maxNodes))stopped=true;if(stopped)return 0;
 const sp=evaluate(p,aggr);if(sp>=beta)return sp;if(sp>alpha)alpha=sp;if(ply>60)return sp;
 const ms=order(p,p.gen(true),0,ply);
 for(const m of ms){const to=(m>>7)&127,v=p.b[to];if(v&&sp+VAL[v>0?v:-v]+200<alpha&&!((m>>14)&7))continue;
  if(!p.make(m))continue;const s=-quiesce(p,-beta,-alpha,ply+1,aggr);p.unmake();if(stopped)return 0;
  if(s>alpha){alpha=s;if(s>=beta)return s;}}return alpha;}
function nonPawn(p){const c=p.side;for(let s=21;s<=98;s++){const q=p.b[s]*c;if(q>=N&&q<=Q)return true;}return false;}
function search(p,alpha,beta,depth,ply,nullOk,aggr){
 if(ply>0&&(p.half>=100||p.rep()))return 0;
 const chk=p.inCheck();if(chk)depth++;
 if(depth<=0)return quiesce(p,alpha,beta,ply,aggr);
 nodes++;if((nodes&255)===0&&(Date.now()>stopAt||nodes>maxNodes))stopped=true;if(stopped)return 0;
 const pv=beta-alpha>1,i=p.ha&TT_MASK;let tm=0;
 if(ttA[i]===p.ha&&ttB[i]===p.hb){tm=ttM[i];if(!pv&&ttD[i]>=depth&&ply>0){let s=ttS[i];if(s>MATE-500)s-=ply;else if(s<-MATE+500)s+=ply;const f=ttF[i];if(f===EXACT||(f===LOWER&&s>=beta)||(f===UPPER&&s<=alpha))return s;}}
 const se=chk?-INF:evaluate(p,aggr);
 if(!pv&&!chk&&depth<=3&&se-110*depth>=beta&&Math.abs(beta)<MATE-500)return se;
 if(nullOk&&!pv&&!chk&&depth>=3&&se>=beta&&nonPawn(p)){p.makeNull();const s=-search(p,-beta,-beta+1,depth-3-(depth>>2),ply+1,false,aggr);p.unmakeNull();if(stopped)return 0;if(s>=beta&&s<MATE-500)return s;}
 const ms=order(p,p.gen(false),tm,ply);let best=-INF,bm=0,legal=0;const a0=alpha,si=p.side>0?0:1;
 for(const m of ms){const cap=p.b[(m>>7)&127]||((m>>17)&1)||((m>>14)&7);if(!p.make(m))continue;legal++;let s;const gch=p.inCheck();
  if(legal===1)s=-search(p,-beta,-alpha,depth-1,ply+1,true,aggr);
  else{let red=0;if(depth>=3&&legal>3&&!cap&&!chk&&!gch)red=legal>8?2:1;
   s=-search(p,-alpha-1,-alpha,depth-1-red,ply+1,true,aggr);
   if(s>alpha&&red)s=-search(p,-alpha-1,-alpha,depth-1,ply+1,true,aggr);
   if(s>alpha&&s<beta)s=-search(p,-beta,-alpha,depth-1,ply+1,true,aggr);}
  p.unmake();if(stopped)return 0;
  if(s>best){best=s;bm=m;if(s>alpha){alpha=s;if(s>=beta){if(!cap){const k=killers[ply]||(killers[ply]=[0,0]);if(k[0]!==m){k[1]=k[0];k[0]=m;}hist[si*14400+(m&127)*120+((m>>7)&127)]+=depth*depth;}break;}}}}
 if(!legal)return chk?-MATE+ply:0;
 store(p,depth,best,best>=beta?LOWER:best>a0?EXACT:UPPER,bm,ply);return best;}
function pvLine(p,n){const out=[],seen=new Set();let k=0;while(k<n){const m=probeMove(p);if(!m||seen.has(p.ha))break;seen.add(p.ha);if(!p.legal().includes(m))break;out.push(p.uci(m));p.make(m);k++;}for(let i=0;i<k;i++)p.unmake();return out;}
// iterative deepening
function iterate(p,ms,maxDepth,aggr,onInfo,nodeCap){stopAt=Date.now()+ms;stopped=false;nodes=0;maxNodes=nodeCap||1e12;killers.length=0;hist.fill(0);
 let best=0,score=0,depth=0;const legal=p.legal();if(!legal.length)return {best:0,score:p.inCheck()?-MATE:0,depth:0};best=legal[0];
 for(let d=1;d<=maxDepth;d++){let a=-INF,b=INF;if(d>=4){a=score-40;b=score+40;}
  let s=search(p,a,b,d,0,false,aggr);if(!stopped&&(s<=a||s>=b))s=search(p,-INF,INF,d,0,false,aggr);
  if(stopped)break;score=s;depth=d;const m=probeMove(p);if(m)best=m;if(onInfo)onInfo({depth:d,score:s,nodes,pv:pvLine(p,8)});
  if(Math.abs(s)>MATE-200)break;if(Date.now()>stopAt-ms*0.45||nodes>maxNodes*0.55)break;}
 return {best,score,depth};}
// score of one root move within a window, from our point of view
function moveScore(p,m,depth,lo,hi,aggr){if(!p.make(m))return null;const s=-search(p,-hi,-lo,depth,1,true,aggr);p.unmake();return s;}
function seeHang(p,to){// rough: is the piece on `to` attacked by the side to move and not defended, or attacked by something cheaper
 const v=p.b[to],a=v>0?v:-v;if(!a||a===K)return 0;const att=p.attacked(to,p.side),def=p.attacked(to,-p.side);if(!att)return 0;if(!def)return VAL[a];
 // attacked by a pawn/minor while defended? count it as winning when the attacker is cheaper
 const pd=p.side>0?[9,11]:[-9,-11];for(const d of pd)if(p.b[to+d]===P*p.side)return VAL[a]-100;
 for(const d of N_D)if(p.b[to+d]===N*p.side&&a>=R)return VAL[a]-320;return 0;}
// The trapper: choose between nearly-equal moves by how tempting the opponent's losing replies are
function think(fen,opt){opt=opt||{};const p=new Pos().setFen(fen),ms=opt.ms||1000,aggr=opt.aggr==null?0.35:opt.aggr,maxD=opt.maxDepth||64;
 const t0=Date.now();const main=iterate(p,ms*0.5,maxD,aggr,opt.onInfo,opt.nodes);const S=main.score,D=Math.max(1,main.depth);
 const out={best:p.uci(main.best),score:S,depth:D,kind:"",gain:0,pv:pvLine(p,10)};
 if(!main.best||Math.abs(S)>MATE-500||opt.pure)return out;
 const left=()=>ms-(Date.now()-t0);
 // candidates: the engine's ordering from the main search
 const cands=order(p,p.legal(),main.best,0).slice(0,opt.width||8);
 stopAt=Date.now()+Math.max(50,left()*0.9);stopped=false;nodes=0;maxNodes=opt.nodes||1e12;
 const sd=Math.max(1,D-2),info=[];const budgetBase=opt.budget||70;
 for(const m of cands){if(left()<ms*0.08)break;
  const sm=m===main.best?S:moveScore(p,m,sd,S-260,S+30,aggr);if(stopped)break;if(sm==null||sm<S-220)continue;
  // what can the opponent grab?
  p.make(m);let trap=0,trapReply="",sac=0;const replies=p.legal().map(r=>{const to=(r>>7)&127,v=p.b[to],vv=v?VAL[v>0?v:-v]:0;let g=vv,def=false;if(vv){const fr=r&127,a=p.b[fr]>0?p.b[fr]:-p.b[fr];def=p.attacked(to,-p.side);if(def)g-=VAL[a]*0.35;}p.make(r);if(p.inCheck())g+=60;p.unmake();return {r,g,vv,def};}).filter(x=>x.g>=90).sort((a,b)=>b.g-a.g).slice(0,3);
  for(let k=0;k<replies.length&&!stopped;k++){const {r,vv,def}=replies[k];if(!p.make(r))continue;const v=search(p,-INF,INF,Math.max(1,sd-1),2,true,aggr);p.unmake();if(stopped)break;
   const gain=v-sm,w=k===0?1:k===1?0.65:0.45;if(gain>=150&&gain*w>trap){trap=gain*w;trapReply=p.uci(r);}
   if(vv>=300&&!def&&gain<150&&gain>-120&&sm>=S-60)sac=Math.max(sac,vv);}
  // sacrifice: we leave a real piece hanging and it's still fine
  if(!sac){for(let s=21;s<=98;s++){const q=p.b[s];if(q&&q!==OFF&&(q>0)===(p.side<0)){const h=seeHang(p,s);if(h>=250&&sm>=S-60){sac=Math.max(sac,h);}}}}
  const chk=p.inCheck();p.unmake();
  const budget=trap>=250||sac?Math.max(budgetBase,150):budgetBase;
  if(sm<S-budget)continue;
  const sel=sm+Math.min(trap,500)*0.5+(sac?90:0)+(chk?15:0)+(opt.noise?((Math.random()*2-1)*opt.noise):0);
  info.push({m,sm,trap,trapReply,sac,sel});}
 if(!info.length)return out;
 info.sort((a,b)=>b.sel-a.sel);const pick=info[0];
 out.best=p.uci(pick.m);out.score=pick.sm;out.kind=pick.trap>=150?"trap":pick.sac?"sac":"";out.gain=Math.round(pick.trap);out.trapReply=pick.trapReply;
 if(pick.m!==main.best){p.make(pick.m);out.pv=[out.best].concat(pvLine(p,9));p.unmake();}
 return out;}
return {think,evaluate,iterate,Pos};
})(typeof TR!=="undefined"?TR:require("./engine.js"));
if(typeof module!=="undefined")module.exports=TS;
