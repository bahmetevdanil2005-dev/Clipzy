/* Главный цикл */
let last=performance.now(),T=0;
(function loop(now){
  try{const dt=Math.min(.05,(now-last)/1000);last=now;T+=dt;window.__clipzyElapsedTime=T;
  if(playing&&AC){pos=AC.currentTime-t0;if(pos>=total&&!exporting){pos=total;pause()}if(!exporting)$('seek').value=pos}
  if(!offline&&(($('create').classList.contains('active')&&!$('result').hidden)||exporting))drawVideo(T);
  if($('library').classList.contains('active')){
    if(!$('grid').hidden){for(const c of cards){if(!c.visible)continue;const g=c.g;
      g.setTransform(240/VW,0,0,320/VH,0,0);g.globalAlpha=1;g.shadowBlur=0;c.inst.draw(g,T,VW,VH);g.shadowBlur=0}}
    else if(!$('agrid').hidden){for(const c of acards)if(c.visible)drawAnimCard(c,T)}
    else if(!$('elgrid').hidden){for(const c of elcards)if(c.visible)drawElCard(c,T)}}
  }catch(e){reportErr(e,'главный цикл')}
  requestAnimationFrame(loop)})(performance.now());
