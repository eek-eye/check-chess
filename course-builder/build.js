// Builds opening course trees with Stockfish. Usage: node build.js <worker index> <worker count>
const {spawn}=require("child_process"),fs=require("fs");
const C=require("./chesslib.js"),COURSES=require("./courses.js");
const SF="/tmp/deb/opt/Check/resources/engine/stockfish";
const [WI,WN]=[+process.argv[2]||0,+process.argv[3]||1];

class Eng{constructor(){this.p=spawn(SF);this.buf="";this.wait=null;this.p.stdout.on("data",d=>{this.buf+=d;let i;while((i=this.buf.indexOf("\n"))>=0){const l=this.buf.slice(0,i);this.buf=this.buf.slice(i+1);if(this.wait)this.wait(l);}});}
 send(s){this.p.stdin.write(s+"\n");}
 until(pred,on){return new Promise(r=>{this.wait=l=>{if(on)on(l);if(pred(l)){this.wait=null;r(l);}};});}
 async init(){this.send("uci");await this.until(l=>l==="uciok");this.send("setoption name Threads value 1");this.send("setoption name Hash value 64");this.send("isready");await this.until(l=>l==="readyok");}
 async go(fen,mpv,depth,search){const res={};this.send("setoption name MultiPV value "+mpv);this.send("position fen "+fen);this.send("go depth "+depth+(search?" searchmoves "+search:""));
  await this.until(l=>l.startsWith("bestmove"),l=>{const m=l.match(/ multipv (\d+) .*score (cp|mate) (-?\d+).* pv (\S+)/);if(m&&/ depth (\d+)/.exec(l)){const v=m[2]==="cp"?+m[3]:(+m[3]>0?10000-+m[3]:-10000-+m[3]);res[+m[1]]={u:m[4],v};}});
  return Object.keys(res).sort((a,b)=>a-b).map(k=>res[k]);}
}
const cache=new Map();
async function anal(E,p,mpv,depth){const f=p.fen()+" "+(p.side>0?"w":"b")+" - - 0 1";const key=fullFen(p)+"|"+mpv+"|"+depth;if(cache.has(key))return cache.get(key);const r=await E.go(fullFen(p),mpv,depth);cache.set(key,r);return r;}
function fullFen(p){// TR fen() may already be full; normalise
 const f=p.fen();return f.split(" ").length>=4?f:f+" "+(p.side>0?"w":"b")+" - - 0 1";}

async function buildCourse(E,c){
 const [name,side,root,target,prefs=[],pm=60]=c;const L=side==="w"?1:-1;
 const R=C.fromMoves(root);const rootLen=R.sans.length;
 const maxPly=Math.max(rootLen+12,22);
 const lines=[];const queue=[];// {sans,depth,loss,u}
 const posOf=sans=>C.fromMoves(sans.join(" ")).p;
 async function oppCands(p,sans,mpv,margin){const r=await anal(E,p,mpv,12);if(!r.length)return [];const best=r[0].v;return r.filter((x,i)=>i===0||best-x.v<=margin).map(x=>({u:x.u,loss:best-x.v}));}
 async function learnerMove(p,sans){const r=await anal(E,p,3,14);if(!r.length)return null;const best=r[0];
  for(const pr of prefs){const m=C.parse(p,pr);if(!m)continue;const u=p.uci(m);let v=(r.find(x=>x.u===u)||{}).v;if(v===undefined){const q=await E.go(fullFen(p),1,12,u);v=q.length?q[0].v:-99999;}if(best.v-v<=pm)return {u,v};}
  return best;}
 async function extend(sans,seenAlt){// sans ends at some position; play on to a line end
  const p=posOf(sans);sans=sans.slice();
  while(true){const legal=p.legal();if(!legal.length)break;
   if(p.side===L){if(sans.length>=maxPly)break;const mv=await learnerMove(p,sans);if(!mv)break;const m=p.fromUci(mv.u);sans.push(C.san(p,m));p.make(m);
     if(mv.v>=450||sans.length>=maxPly)break;}
   else{const cands=await oppCands(p,sans,5,mv0margin(sans.length-rootLen));if(!cands.length)break;
     for(const cd of cands.slice(1))queue.push({sans:sans.slice(),u:cd.u,loss:cd.loss,depth:sans.length-rootLen});
     const m=p.fromUci(cands[0].u);sans.push(C.san(p,m));p.make(m);}
  }
  // a line must end on the learner's move
  if(sans.length&&((sans.length%2===1)!==(side==="w")))sans.pop();
  if(sans.length>rootLen&&!lines.some(l=>l.join(" ")===sans.join(" ")))lines.push(sans);
 }
 const mv0margin=d=>d<4?160:d<8?120:90;
 // if root ends with learner to move, extend from root; otherwise the opponent moves first
 await extend(R.sans);
 let widen=0;
 while(lines.length<target){
  if(!queue.length){widen++;if(widen>3)break;// widen: revisit opponent nodes on existing lines with more candidates
    for(const l of lines.slice())for(let i=rootLen;i<l.length;i++){const p=posOf(l.slice(0,i));if(p.side===L)continue;const r=await anal(E,p,5+3*widen,12);const best=r[0].v;for(const x of r.slice(1))if(best-x.v<=160+120*widen)queue.push({sans:l.slice(0,i),u:x.u,loss:best-x.v,depth:i-rootLen});}
    continue;}
  queue.sort((a,b)=>a.depth-b.depth||a.loss-b.loss);const q=queue.shift();
  const p=posOf(q.sans);const m=p.fromUci(q.u);if(!m)continue;const ns=q.sans.concat(C.san(p,m));
  if(lines.some(l=>l.slice(0,ns.length).join(" ")===ns.join(" ")))continue;
  await extend(ns);
 }
 return {name,side,root:R.sans,lines};
}
(async()=>{const E=new Eng();await E.init();
 const only=process.env.ONLY;const mine=COURSES.filter((c,i)=>only?c[0]===only:i%WN===WI);
 for(const c of mine){const out="/home/claude/course/out/"+c[0].replace(/[^A-Za-z0-9]+/g,"_")+".json";if(fs.existsSync(out))continue;
  const t=Date.now();const r=await buildCourse(E,c);fs.writeFileSync(out,JSON.stringify(r));
  console.log(new Date().toISOString().slice(11,19),c[0],r.lines.length+"/"+c[3],((Date.now()-t)/1000|0)+"s");}
 E.send("quit");process.exit(0);})();
