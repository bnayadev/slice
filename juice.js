import * as T from 'three';

export function watermelonChunk(){
  const outer=[],inner=[],rind=[];
  function point(a,b,r=1){return [r*Math.sin(b)*Math.cos(a)-.54,r*Math.cos(b)-.44,r*Math.sin(b)*Math.sin(a)-.26]}
  function tri(out,a,b,c){out.push(...a,...b,...c)}
  function quad(out,a,b,c,d){tri(out,a,b,c);tri(out,a,c,d)}
  const origin=point(0,0,0),span=Math.PI/3;
  for(let i=0;i<8;i++){
    const a=i*span/8,b=(i+1)*span/8;
    for(let j=0;j<8;j++){
      const t=j*Math.PI/16,u=(j+1)*Math.PI/16;
      quad(outer,point(a,t),point(a,u),point(b,u),point(b,t));
    }
    const cap=Math.PI/2;
    tri(inner,origin,point(a,cap,.93),point(b,cap,.93));
    quad(rind,point(a,cap,.93),point(b,cap,.93),point(b,cap),point(a,cap));
    for(const phi of [0,span]){
      const t=i*Math.PI/16,u=(i+1)*Math.PI/16;
      tri(inner,origin,point(phi,t,.93),point(phi,u,.93));
      quad(rind,point(phi,t,.93),point(phi,u,.93),point(phi,u),point(phi,t));
    }
  }
  const geo=new T.BufferGeometry(),pos=[],colors=[];
  for(const [array,tint] of [[outer,'#54802e'],[inner,'#fc3655'],[rind,'#e4eba2']]){
    const color=new T.Color(tint);
    for(let i=0;i<array.length;i+=3){pos.push(...array.slice(i,i+3));colors.push(color.r,color.g,color.b)}
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.computeVertexNormals();
  return new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.43}));
}

const fissures=[
  [[-.86,-.28],[-.57,-.19],[-.46,-.25],[-.32,-.06],[-.11,.01],[.03,.17]],
  [[.8,-.42],[.58,-.37],[.42,-.19],[.39,-.07],[.2,.02],[.03,.17],[-.14,.29]],
  [[-.33,.85],[-.28,.63],[-.18,.54],[-.21,.42],[-.14,.29],[.03,.17]],
  [[-.11,-.89],[-.1,-.65],[.02,-.54],[-.05,-.37],[.08,-.24],[-.11,.01]]
];
export function cracks(c,x,y,r,hits,angle){
  if(!hits)return;
  c.save();c.translate(x,y);c.scale(r,r);c.rotate(.13*Math.sin(angle));c.lineJoin='round';c.lineCap='round';
  for(const [w,color] of [[.038,'#24351e'],[.016,'#ff9c80'],[.008,'#ff4f60']]){
    c.lineWidth=w;c.strokeStyle=color;c.beginPath();
    for(const line of fissures.slice(0,hits)){
      line.forEach(([px,py],i)=>i?c.lineTo(px,py):c.moveTo(px,py));
      const [bx,by]=line[2];c.moveTo(bx,by);c.lineTo(bx+.04,by+.1);c.lineTo(bx+.13,by+.16);
    }
    c.stroke();
  }
  c.restore();
}

export class Lens {
  constructor(){this.drops=Array.from({length:48},()=>({life:0}));this.next=0}
  clear(){for(const d of this.drops)d.life=0}
  splash(color,count){
    const side=Math.random()<.5?-1:1;
    for(let i=0;i<count;i++){
      const d=this.drops[this.next++%this.drops.length],edge=i%3===0?-side:side;
      Object.assign(d,{x:.5+edge*(.12+Math.random()*.42),y:.06+Math.random()*.74,
        r:.006+Math.random()**2*.032,life:2.8+Math.random()*1.4,age:0,speed:.012+Math.random()*.045,color});
    }
  }
  // `tint` replaces every drop's colour (time stop paints the lens frost-blue).
  draw(c,w,h,dt,tint=null){
    c.save();
    for(const d of this.drops){
      if(d.life<=0)continue;
      d.life-=dt;d.age+=dt;
      if(d.age>.3)d.y+=d.speed*dt*Math.min(1.2,d.age);
      const x=d.x*w,y=d.y*h,r=d.r*Math.min(w,h),tail=Math.min(r*2.6,d.age*d.speed*h*.5);
      c.globalAlpha=Math.min(.78,Math.max(0,d.life)*.68);c.fillStyle=tint||d.color;c.beginPath();
      c.moveTo(x,y-r-tail);c.bezierCurveTo(x+r*.25,y-r,x+r,y-r*.5,x+r,y);
      c.bezierCurveTo(x+r,y+r*1.45,x-r,y+r*1.25,x-r*.86,y);c.quadraticCurveTo(x-r*.65,y-r*.64,x,y-r-tail);c.fill();
      // Liquid on glass: a darker meniscus edge, light refracted into the bottom, a sharp glint.
      const a=c.globalAlpha;c.globalAlpha=a*.45;c.strokeStyle='#1a0d08';c.lineWidth=Math.max(1,r*.12);c.stroke();
      c.globalAlpha=a*.3;c.fillStyle='#fff6e6';c.beginPath();c.ellipse(x+r*.18,y+r*.62,r*.42,r*.2,0,0,Math.PI*2);c.fill();
      c.globalAlpha=a*.9;c.fillStyle='#fffaf0';c.beginPath();c.ellipse(x-r*.35,y-r*.18,r*.13,r*.29,.43,0,Math.PI*2);c.fill();
    }
    c.restore();
  }
}
