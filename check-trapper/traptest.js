const TS=require("./search.js");
const P=[
 ["Black to move, Elephant-trap setup available (…Nbd7)","rnbqkb1r/ppp2ppp/4pn2/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR b KQkq - 3 4"],
 ["Black to move after 1.e4 e5 2.Nf3 Nc6 3.Bc4 (Blackburne Shilling …Nd4)","r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"],
 ["White to move, Légal-style setup (Nc3 / Nxe5 ideas)","rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5"],
 ["White to move, quiet middlegame","r2q1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R2QK2R w KQ - 0 9"],
 ["Black to move, Englund position (…Qe7 bait)","r1bqkbnr/pppp1ppp/2n5/4P3/8/5N2/PPP1PPPP/RNBQKB1R b KQkq - 2 3"]];
for(const [n,f] of P){const t0=Date.now();const r=TS.think(f,{ms:8000,nodes:35000,noise:0,aggr:.45});const pure=TS.think(f,{ms:8000,nodes:35000,pure:true});
 console.log(n,"\n  trapper:",r.best,r.kind||"-",r.kind==="trap"?"(bait: "+r.trapReply+", +"+r.gain+")":"","score",r.score,"| plain engine:",pure.best,pure.score,"|",(Date.now()-t0)+"ms");}
