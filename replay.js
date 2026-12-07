import * as T from 'three';
import {juice,pieceRotation,markLine,strokeMark} from './scene.js';
import {cracks} from './juice.js';
import {framePair} from './cinema.js';
import {drawRibbon,TRAIL_LIFE} from './blade.js';
import {DOUBLE_OFFSET} from './powers.js';
import {accents} from './looks.js';

export function snapshot(dojo){
  const actors=new Map(),drops=new Map(),trails=[];
  for(const {f,template} of dojo.objects.values()){
    actors.set(f.id,{template,x:f.x,y:f.y,z:0,angle:f.angle,r:f.radius,color:juice(f),kind:f.kind,boss:f.boss,hits:f.boss==='watermelon'?f.hits:0,marks:f.marked?f.marks.slice():null});
  }
  for(const s of dojo.halves)if(s.life>0)actors.set(s.key,{template:s.template,x:s.x,y:s.y,z:s.z,angle:s.angle,r:s.r,color:s.color,kind:'piece',
    base:s.base,roll:s.roll,rollSpin:s.rollSpin,sign:s.sign,age:s.age||0});
  for(const d of dojo.drops)if(d.life>0)drops.set(d.key,{x:d.x,y:d.y,r:d.r,life:d.life,sprite:d.sprite});
  const now=performance.now()/1000;
  for(const [id,b] of dojo.trails){
    const points=b.path.drawn.filter(p=>now-p.t<TRAIL_LIFE+.05);
    if(points.length>1){
      const style=dojo.trailLook;
      const color=style?.id!=='steel'&&style&&Object.keys(dojo.powers||{}).length===1?style.color:b.color;
      trails.push({color,style:style?.id,double:dojo.powers?.[id]?.double>0,points:points.map(p=>({x:p.x,y:p.y,t:p.t,start:p.start}))});
    }
  }
  return {actors,drops,trails,now,stopped:dojo.frozen};
}
const mix=(a,b,t)=>a+(b-a)*t;
export class ReplayView {
  constructor(dojo,clip){
    this.dojo=dojo;this.clip=clip;this.elapsed=0;this.objects=new Map();this.vec=new T.Vector3();
    dojo.clear();dojo.wallCtx.clearRect(0,0,dojo.w,dojo.h);
    this.start=clip.frames[0].time;this.length=clip.frames.at(-1).time-this.start;
  }
  project(x,y,z=0){
    const d=this.dojo;
    if(d.camera){
      const v=this.vec.set(x,y,z).project(d.camera);
      return [(v.x+1)*d.w/2,(1-v.y)*d.h/2];
    }
    const f=this.clip.focus;
    return [d.w/2+((x-f.x)*Math.cos(this.angle)-z*Math.sin(this.angle))*d.ppu*this.zoom,d.h/2-(y-f.y)*d.ppu*this.zoom];
  }
  draw(dt){
    // Frozen frames hold still, so they play faster than the slow-motion around them.
    this.elapsed+=dt*(this.stopped?1.7:.52);
    const d=this.dojo,f=this.clip.focus,p=Math.min(1,this.elapsed/Math.max(.001,this.length));
    this.angle=-.48+.97*p;
    this.zoom=Math.max(1.12,Math.min(2.35,d.width/(f.r*4.5)))*(.87+.18*Math.sin(Math.PI*p));
    if(d.camera){
      const radius=12;
      d.camera.position.set(f.x+radius*Math.sin(this.angle),f.y+1.2+Math.sin(p*Math.PI)*.6,radius*Math.cos(this.angle));
      d.camera.lookAt(f.x,f.y,0);d.camera.zoom=this.zoom;d.camera.updateProjectionMatrix();d.camera.updateMatrixWorld();
    }
    const [a,b,t]=framePair(this.clip.frames,this.start+this.elapsed),c=d.ctx;
    if(this.stopped!==!!a.stopped){this.stopped=!!a.stopped;document.body.classList.toggle('timestop',this.stopped)}
    c.clearRect(0,0,d.w,d.h);
    for(const [id,entry] of this.objects)if(!a.actors.has(id)){d.put(entry.template,entry.obj);this.objects.delete(id)}
    for(const [id,v] of a.actors){
      const next=b.actors.get(id)||v, x=mix(v.x,next.x,t),y=mix(v.y,next.y,t),z=mix(v.z,next.z,t),angle=mix(v.angle,next.angle,t);
      let entry=this.objects.get(id);
      if(!entry){entry={template:v.template,obj:d.take(v.template)};this.objects.set(id,entry)}
      const piece=v.kind==='piece';
      if(entry.obj){
        entry.obj.position.set(x,y,z);entry.obj.scale.setScalar(v.r);
        if(piece)pieceRotation(entry.obj,{...v,angle,age:mix(v.age||0,next.age||0,t)});
        else if(v.boss==='pineapple')entry.obj.rotation.set(0,angle,Math.sin(angle)*.18,'ZYX');
        else entry.obj.rotation.set(.22,angle*.8,angle,'XYZ');
      }
      if(!entry.obj||v.hits){
        const [sx,sy]=this.project(x,y,z),r=v.r*d.ppu*this.zoom;
        if(!entry.obj)d.ball2d(c,sx,sy,r,v.color,piece);
        if(v.hits)cracks(c,sx,sy,r,v.hits,angle);
      }
    }
    if(d.renderer)d.renderer.render(d.scene,d.camera);
    c.save();c.globalCompositeOperation='lighter';
    for(const [key,v] of a.drops){
      const next=b.drops.get(key)||v,[x,y]=this.project(mix(v.x,next.x,t),mix(v.y,next.y,t),.2),r=v.r*d.ppu*this.zoom*2;
      c.globalAlpha=Math.min(1,v.life*3);c.drawImage(v.sprite,x-r,y-r,r*2,r*2);
    }
    for(const v of a.actors.values())if(v.marks){
      const pulse=.5+.5*Math.sin(this.elapsed*14);
      for(const m of v.marks){
        const [x1,y1,x2,y2]=markLine(v.x,v.y,v.r,m),[sx,sy]=this.project(x1,y1,.3),[ex,ey]=this.project(x2,y2,.3);
        strokeMark(c,sx,sy,ex,ey,Math.max(1,d.ppu*this.zoom*.022),pulse);
      }
    }
    c.globalCompositeOperation='source-over';
    for(const s of a.trails){
      const width=Math.max(2,d.ppu*this.zoom*.05);
      const paint=offset=>{
        const project=(x,y)=>this.project(x,y+offset,.3);
        drawRibbon(c,s.points,a.now,project,width,s.color);
        if(s.style)accents(c,s.style,s.points,project,width,a.now);
      };
      paint(0);if(s.double)paint(DOUBLE_OFFSET);
    }
    c.restore();return this.elapsed>=this.length;
  }
  close(){
    document.body.classList.remove('timestop');
    for(const {template,obj} of this.objects.values())this.dojo.put(template,obj);
    this.objects.clear();this.dojo.clear();this.dojo.ctx.clearRect(0,0,this.dojo.w,this.dojo.h);
  }
}
