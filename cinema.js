// Only sampled scene transforms and references to local meshes/sprites are retained.
const STEP=1/30, LEAD=1.2, TAIL=.95, HOLD=5;
export class Highlight {
  constructor(){this.time=0;this.next=0;this.recent=[];this.best=null;this.holdFrom=null;}
  // A time stop lasts longer than LEAD: keep every frame from just before it until it is marked.
  hold(){if(this.holdFrom===null)this.holdFrom=this.time-LEAD}
  release(){this.holdFrom=null}
  sample(dt,capture){
    this.time+=dt;
    if(this.time<this.next)return;
    this.next=this.time+STEP;
    const frame={time:this.time,...capture()};
    this.recent.push(frame);
    const keep=this.holdFrom===null?this.time-LEAD:Math.max(this.time-HOLD,Math.min(this.time-LEAD,this.holdFrom));
    while(this.recent.length>1 && this.recent[1].time<keep)this.recent.shift();
    if(this.best && this.time<=this.best.at+TAIL+STEP)this.best.frames.push(frame);
    if(!this.best && this.time>.7){
      for(const a of frame.actors.values())if(Math.abs(a.y)<1.7){
        this.mark({x:a.x,y:a.y,radius:a.r},0,'Round replay');break;
      }
    }
  }
  mark(f,rank,title){
    if(this.best && this.best.rank>=rank)return;
    this.best={rank,title,at:this.time,focus:{x:f.x,y:f.y,r:f.radius},frames:this.recent.slice()};
  }
  clip(){
    if(this.best?.frames.length>1)return this.best;
    if(this.recent.length<2)return null;
    const actors=[...this.recent].reverse().flatMap(frame=>[...frame.actors.values()]).filter(a=>Math.abs(a.y)<4);
    const f=actors[0]||{x:0,y:0,r:1};
    return {frames:this.recent,focus:{x:f.x,y:f.y,r:f.r},title:'Round replay'};
  }
}
export function framePair(frames,time){
  let lo=0,hi=frames.length-1;
  while(lo+1<hi){const mid=(lo+hi)>>1;if(frames[mid].time<=time)lo=mid;else hi=mid}
  const a=frames[lo],b=frames[hi];
  return [a,b,Math.min(1,Math.max(0,(time-a.time)/(b.time-a.time||1)))];
}

// Move a real stroke through predicted fruit positions. Every award still comes from Round.segment.
export class TrailerBlade {
  constructor(){this.path=null;this.wait=.1;this.direction=1}
  // `cut(to, dt)` replaces the direct round.segment call (the console draws and cuts the same path);
  // `lifted()` is called when a sweep ends.
  update(round,dt,cut=null,lifted=null){
    this.cut=cut||((to,piece)=>round.segment('local',this.tip,to,round.elapsed,piece));this.lifted=lifted;
    if(!this.path&&round.timeStop){
      this.wait-=dt;if(this.wait>0)return;
      if(!this.frozenPath(round))return;
    }
    if(!this.path){
      this.wait-=dt;if(this.wait>0)return;
      const boss=round.fruits.find(f=>f.kind==='boss'&&f.y>-1.5);
      const group=round.fruits.filter(f=>f.kind!=='boss'&&f.y>-1.5&&f.vy>-1.6);
      if(!boss && (!group.length || !group.some(f=>f.y>-.15 || f.vy<1.5)))return;
      const fruits=boss?[boss]:group.sort((a,b)=>this.direction*(a.x-b.x));
      const duration=boss ? .21 : .27;
      const centers=fruits.map((f,i)=>{
        const t=duration*(i+1)/(fruits.length+1);
        return {x:f.x+f.vx*t,y:f.y+(boss?0:f.vy*t-4.45*t*t)};
      });
      const dir=this.direction,first=centers[0],last=centers.at(-1);
      const reach=boss?boss.radius*1.5:1.15;
      this.path=[{x:first.x-dir*reach,y:first.y-.48},...centers,{x:last.x+dir*reach,y:last.y+.48}];
      this.duration=duration;this.age=0;this.tip=this.path[0];round.lift('local');this.direction*=-1;
    }
    const points=this.path;this.age+=dt;
    // Substeps preserve the curved sweep on slower displays.
    const end=Math.min(1,this.age/this.duration);
    const start=Math.max(0,(this.age-dt)/this.duration);
    const steps=Math.max(1,Math.ceil((end-start)*32));
    for(let i=1;i<=steps;i++){
      const t=(start+(end-start)*i/steps)*(points.length-1),j=Math.min(points.length-2,Math.floor(t)),u=t-j;
      const a=points[j],b=points[j+1];
      const to={x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u+Math.sin(Math.PI*u)*.09};
      this.cut(to,dt/steps);this.tip=to;
    }
    if(end===1){this.path=null;this.wait=round.timeStop?.12:.22;round.lift('local');this.lifted?.()}
  }
  // During a stop nothing moves, so sweep a snake through the frozen fruit, row by row.
  frozenPath(round){
    const edge=round.width/2-.3;
    const live=round.fruits.filter(f=>f.kind!=='bomb'&&f.kind!=='boss'&&Math.abs(f.y)<4.4&&Math.abs(f.x)<edge);
    let targets=live.filter(f=>!f.marked);
    if(!targets.length)targets=live.filter(f=>f.marks.length<2);
    if(!targets.length)return false;
    targets.sort((a,b)=>b.y-a.y);
    const rows=[];
    for(const f of targets){const row=rows.at(-1);if(row&&Math.abs(row[0].y-f.y)<.7)row.push(f);else rows.push([f])}
    const centers=[];
    rows.forEach((row,i)=>{row.sort((a,b)=>((i%2?-1:1)*this.direction)*(a.x-b.x));for(const f of row)centers.push({x:f.x,y:f.y})});
    const first=centers[0],last=centers.at(-1),dir=this.direction;
    this.path=[{x:first.x-dir*1.1,y:first.y+.3},...centers,{x:last.x+dir*(rows.length%2?1.1:-1.1),y:last.y-.3}];
    this.duration=.16+.1*centers.length;this.age=0;this.tip=this.path[0];round.lift('local');this.direction*=-1;
    return true;
  }
}
