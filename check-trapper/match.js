// quick match: Check Trapper vs Stockfish (UCI_Elo)
const TS=require("./search.js"),TR=require("./engine.js");const {spawn}=require("child_process");
const [elo,games,ms,maxD]=process.argv.slice(2).map(Number);
const SF="/tmp/deb/opt/Check/resources/engine/stockfish";
const OPEN=["e2e4 e7e5","d2d4 d7d5","e2e4 c7c5","c2c4 e7e5","e2e4 e7e6","d2d4 g8f6","g1f3 d7d5","e2e4 c7c6","e2e4 d7d6","d2d4 f7f5"];
function sf(){const p=spawn(SF);let buf="",wait=null;p.stdout.on("data",d=>{buf+=d;let i;while((i=buf.indexOf("\n"))>=0){const l=buf.slice(0,i);buf=buf.slice(i+1);if(wait&&wait.test(l)){const w=wait;wait=null;w.res(l);}}});
 const send=s=>p.stdin.write(s+"\n");const until=(re)=>new Promise(res=>{wait={test:l=>re.test(l),res};});
 return {send,until,kill:()=>p.kill()};}
(async()=>{const e=sf();e.send("uci");await e.until(/uciok/);e.send("setoption name UCI_LimitStrength value true");e.send("setoption name UCI_Elo value "+elo);e.send("setoption name Threads value 1");e.send("isready");await e.until(/readyok/);
 let score=0,res=[];
 for(let g=0;g<games;g++){const p=new TR.Pos().setFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");const moves=OPEN[Math.floor(g/2)%OPEN.length].split(" ");for(const u of moves)p.make(p.fromUci(u));
  const meW=g%2===0;let result=null,ply=0;const all=moves.slice();
  e.send("ucinewgame");
  while(!result){const legal=p.legal();if(!legal.length){result=p.inCheck()?(p.side>0?"0-1":"1-0"):"1/2";break;}
   if(p.half>=100||ply>300){result="1/2";break;}
   // repetition (3-fold approx)
   let reps=0;for(let i=p.hist.length-2;i>=0;i-=2)if(p.hist[i]===p.ha)reps++;if(reps>=2){result="1/2";break;}
   // insufficient material
   const pcs=[...p.b].filter(x=>x&&x!==7&&Math.abs(x)!==6);if(!pcs.length||(pcs.length===1&&(Math.abs(pcs[0])===2||Math.abs(pcs[0])===3))){result="1/2";break;}
   const myTurn=(p.side>0)===meW;let u;
   if(myTurn){const r=TS.think(p.fen(),{ms:5000,nodes:maxD||12000,noise:8});u=r.best;}
   else{e.send("position startpos moves "+all.join(" "));e.send("go movetime "+ms);const l=await e.until(/^bestmove/);u=l.split(" ")[1];}
   const m=p.fromUci(u);if(!m){console.log("bad move",u,p.fen());result="?";break;}p.make(m);all.push(u);ply++;}
  const pts=result==="1/2"?0.5:result==="?"?0.5:((result==="1-0")===meW?1:0);score+=pts;res.push(pts);
  process.stdout.write(`g${g+1} ${meW?"W":"B"} ${result} (${all.length} plies) score ${score}/${g+1}\n`);}
 const pct=score/games,diff=pct<=0?-800:pct>=1?800:Math.round(-400*Math.log10(1/pct-1));
 console.log(`vs SF ${elo}: ${score}/${games} = ${(pct*100).toFixed(0)}% -> about ${elo+diff} (±large)`);e.kill();process.exit(0);})();
