const TR=require("./engine.js");
const sqn=s=>TR.name(s);
function san(p,m){
  const fr=m&127,to=(m>>7)&127,pr=(m>>14)&7,pc=Math.abs(p.b[fr]);
  let s;
  if(pc===6&&Math.abs((to%10)-(fr%10))===2)s=(to%10)>(fr%10)?"O-O":"O-O-O";
  else{
    const cap=p.b[to]!==0||(pc===1&&(to%10)!==(fr%10));
    if(pc===1){s=(cap?sqn(fr)[0]+"x":"")+sqn(to)+(pr?"="+" PNBRQK"[pr]:"");}
    else{
      const L=p.legal().filter(x=>x!==m&&((x>>7)&127)===to&&Math.abs(p.b[x&127])===pc);
      let d="";if(L.length){const sf=L.some(x=>sqn(x&127)[0]===sqn(fr)[0]),sr=L.some(x=>sqn(x&127)[1]===sqn(fr)[1]);d=!sf?sqn(fr)[0]:!sr?sqn(fr)[1]:sqn(fr);}
      s=" PNBRQK"[pc]+d+(cap?"x":"")+sqn(to);
    }
  }
  p.make(m);const chk=p.inCheck();const mate=chk&&p.legal().length===0;p.unmake();
  return s+(mate?"#":chk?"+":"");
}
function parse(p,t){t=t.replace(/[+#!?]/g,"");for(const m of p.legal())if(san(p,m).replace(/[+#]/g,"")===t)return m;return 0;}
function fromMoves(str){const p=new TR.Pos();p.setFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");const sans=[];for(const t of str.split(/\s+/).filter(x=>x&&!/^\d+\.+$/.test(x))){const m=parse(p,t);if(!m)throw new Error("bad "+t+" in "+str);sans.push(san(p,m));p.make(m);}return {p,sans};}
module.exports={TR,san,parse,fromMoves};
