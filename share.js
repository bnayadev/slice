import {track} from './stats.js';
const modes={arcade:'Arcade',classic:'Classic',duel:'Duel'};
const art=new Image(); art.src=new URL('./media/dojo.webp',import.meta.url);
const mark=new Image(); mark.src=new URL('./media/mark.svg',import.meta.url);

export function validCard(value){
  const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=999999999;
  return value&&typeof value.mode==='string'&&Object.hasOwn(modes,value.mode)&&count(value.score)&&count(value.combo);
}
export function makeCard(data){
  if(!validCard(data))throw Error('Invalid score card');
  const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1920;
  const c=canvas.getContext('2d');c.fillStyle='#091318';c.fillRect(0,0,1080,1920);
  if(art.complete&&art.naturalWidth){
    const crop=art.naturalHeight*.94;
    c.drawImage(art,art.naturalWidth*.72-crop/2,0,crop,art.naturalHeight,0,160,1080,1150);
  }
  const shade=c.createLinearGradient(0,170,0,1380);
  for(const [n,color] of [[0,'#091318'],[.19,'#09131800'],[.50,'#09131800'],[.85,'#091318ed'],[1,'#091318']])shade.addColorStop(n,color);
  c.fillStyle=shade;c.fillRect(0,155,1080,1230);
  c.fillStyle='#54efdb';
  if(mark.complete&&mark.naturalWidth)c.drawImage(mark,72,90,80,72);
  c.font='italic 1000 96px Arial';c.fillStyle='#fff';c.fillText('SLICE',171,163);
  c.font='bold 38px monospace';c.fillStyle='#54efdb';c.fillText(modes[data.mode].toUpperCase()+'  /  FINAL SCORE',76,1060);
  c.font='900 250px Arial';c.fillStyle='#fff';c.fillText(String(data.score),62,1310,942);
  c.fillStyle='#33484e';c.fillRect(76,1398,928,2);
  c.font='bold 36px monospace';c.fillStyle='#b0c7cb';c.fillText('BEST COMBO',78,1510);
  c.font='italic 900 134px Arial';c.fillStyle='#54efdb';c.fillText(data.combo+'×',72,1665);
  c.fillStyle='#26383c';c.fillRect(76,1770,928,2);
  c.fillStyle='#fff';c.font='bold 43px monospace';c.fillText('bnayadev.github.io/slice',76,1852);
  return canvas;
}
// Encoding happens on the results screen. The native share call runs directly in the tap handler.
export function shareButton(data, onDemand=false){
  const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='Share';button.disabled=true;
  function ready(blob){
    if(!blob){button.textContent='Card unavailable';return}
    const file=new File([blob],'SLICE-'+data.mode+'-'+data.score+'.png',{type:'image/png'});
    button.disabled=false;
    button.onclick=async()=>{
      track('share','Share pressed');
      button.disabled=true;
      try{
        if(navigator.canShare?.({files:[file]})){
          await navigator.share({files:[file],title:'SLICE · '+modes[data.mode]});return;
        }
      }catch(error){if(error.name==='AbortError')return}
      finally{button.disabled=false}
      const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=file.name;
      document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    };
  }
  if(onDemand){
    button.disabled=false;
    button.onclick=()=>{
      const encoded=makeCard(data).toDataURL('image/png').split(',')[1],bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      ready(new Blob([bytes],{type:'image/png'}));button.onclick();
    };
  }else makeCard(data).toBlob(ready,'image/png');
  return button;
}
