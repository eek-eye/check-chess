// Turns out/*.json into the CHECK_COURSES data block (/home/claude/course/courses-data.js)
const fs=require("fs"),COURSES=require("./courses.js");
const s=fs.readFileSync("/home/claude/bx/Check.html","utf8");
const k=s.indexOf("CHESS_OPENINGS_LIST=")+20;let d=0,j=k;for(;;j++){if(s[j]=="[")d++;else if(s[j]=="]"){d--;if(!d)break;}}
const O=eval(s.slice(k,j+1)).map(o=>[o[0],o[2].split(/\s+/).filter(x=>x&&!/^\d+\.+$/.test(x)).join(" ")]);
const num=(sans,from,to)=>{let o=[];for(let i=from;i<to;i++){const n=(i>>1)+1;o.push(i%2===0?n+"."+sans[i]:(i===from?n+"..."+sans[i]:sans[i]));}return o.join(" ");};
const pgn=sans=>sans.map((m,i)=>i%2===0?((i>>1)+1)+". "+m:m).join(" ");
const out=[],report=[];
for(const c of COURSES){const f="/home/claude/course/out/"+c[0].replace(/[^A-Za-z0-9]+/g,"_")+".json";
 if(!fs.existsSync(f)){report.push([c[0],0,c[3]]);continue;}
 const r=JSON.parse(fs.readFileSync(f));const rootS=r.root.join(" ");
 let eco="A00",best=-1;for(const [e,m] of O)if((rootS+" ").startsWith(m+" ")&&m.length>best){best=m.length;eco=e;}
 const lines=r.lines.slice().sort((a,b)=>a.join(" ").localeCompare(b.join(" ")));const R=r.root.length;
 const named=lines.map(l=>{let n=R+1;while(n<l.length&&lines.some(o=>o!==l&&o.slice(0,n).join(" ")===l.slice(0,n).join(" ")))n++;
   const from=Math.max(R,n-4);return [(from>R?"… ":"")+num(l,from,Math.min(n,l.length)),pgn(l)];});
 const seen={};for(const x of named){seen[x[0]]=(seen[x[0]]||0)+1;if(seen[x[0]]>1)x[0]+=" ("+seen[x[0]]+")";}
 out.push({n:c[0].replace(/:/g,""),s:c[1],e:eco,l:named});report.push([c[0],lines.length,c[3]]);
}
fs.writeFileSync("/home/claude/course/courses-data.js","const CHECK_COURSES="+JSON.stringify(out)+";");
let tot=0;for(const x of report){tot+=x[1];console.log((x[1]>=x[2]?"OK ":"LOW")+" "+x[0]+" "+x[1]+"/"+x[2]);}console.log("total",tot);
