const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const home={yaw:.68,pitch:.59,zoom:1};
const axisPoint=(i,t)=>i===0?[t,1,-1]:i===1?[1,t,-1]:[-1,1,t];
const grid=[.77,.8,.71],ink=[.18,.32,.24];
const digits=new Intl.NumberFormat('en-IN',{maximumSignificantDigits:4});
const compact=new Intl.NumberFormat('en',{notation:'compact',maximumSignificantDigits:3});
const exact=new Intl.NumberFormat('en-IN',{maximumSignificantDigits:12});
const tick=n=>Math.abs(n)>=1e6?compact.format(n):digits.format(n);
const sheet=new URL('./chart.css',import.meta.url).href;
function color(value,ctx){
  ctx.fillStyle='#477d66';if(typeof value==='string'&&value.length<65&&CSS.supports('color',value))ctx.fillStyle=value;
  const c=ctx.fillStyle;
  if(/^#[a-f\d]{6}$/i.test(c))return [1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255);
  if(/^rgba?\(/i.test(c))return c.match(/[\d.]+/g).slice(0,3).map(n=>Math.min(255,+n)/255);
  return [.28,.49,.4];
}
function dataset(points,ctx){
  const input=points.filter(p=>p&&[p.x,p.y,p.z].every(Number.isFinite));
  const ranges=['x','y','z'].map(k=>{
    let lo=Infinity,hi=-Infinity;for(const p of input){lo=Math.min(lo,p[k]);hi=Math.max(hi,p[k]);}
    if(!input.length){lo=0;hi=1;}else if(lo===hi){if(lo>0)lo=0;else hi=lo===0?1:0;}
    const scale=Math.max(Math.abs(lo),Math.abs(hi),Number.MIN_VALUE),a=lo/scale,b=hi/scale;
    return {norm:v=>2*((v/scale-a)/(b-a))-1,raw:t=>(a*(1-t)+b*t)*scale};
  });
  const dots=input.map(p=>({p,label:String(p.label??p.id??'Point'),pos:[p.x,p.y,p.z].map((v,i)=>ranges[i].norm(v)),c:color(p.color,ctx)}));
  const lines=[];
  for(const dot of dots){const [x,y,z]=dot.pos;lines.push({a:[x,y,-1],b:[x,y,z],c:[.66,.75,.69]});}
  for(const t of [-1,-.5,0,.5,1]){
    lines.push({a:[t,-1,-1],b:[t,1,-1],c:grid},{a:[-1,t,-1],b:[1,t,-1],c:grid});
  }
  for(let i=0;i<3;i++)lines.push({a:axisPoint(i,-1),b:axisPoint(i,1),c:ink});
  return {ranges,dots,lines};
}
function webgl(canvas,data){
  let gl;try{gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true});}catch{return null;}if(!gl)return null;
  const shaders=[],buffers=[];let program;
  const dispose=()=>{buffers.forEach(b=>gl.deleteBuffer(b));shaders.forEach(s=>gl.deleteShader(s));if(program)gl.deleteProgram(program);};
  function shader(type,src){const s=gl.createShader(type);shaders.push(s);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('Shader');return s;}
  try{
    program=gl.createProgram();
    gl.attachShader(program,shader(gl.VERTEX_SHADER,`attribute vec3 pos;attribute vec3 col;varying vec3 tint;uniform mat3 basis;uniform vec2 scale;uniform float size;void main(){vec3 p=basis*pos;gl_Position=vec4(p.xy*scale,-p.z*.24,1.);gl_PointSize=size*(1.+p.z*.075);tint=col;}`));
    gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`precision mediump float;varying vec3 tint;uniform bool marker;void main(){if(marker){float r=length(gl_PointCoord-vec2(.5));if(r>.5)discard;gl_FragColor=vec4(mix(tint,vec3(.98,.97,.91),smoothstep(.36,.48,r)),1.);}else{gl_FragColor=vec4(tint,1.);}}`));
    gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Link');
    const p=gl.getAttribLocation(program,'pos'),c=gl.getAttribLocation(program,'col');
    const [basis,scale,size,marker]=['basis','scale','size','marker'].map(k=>gl.getUniformLocation(program,k));
    function buffer(arr){const b=gl.createBuffer();buffers.push(b);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(arr),gl.STATIC_DRAW);return {b,n:arr.length/6};}
    const lines=buffer(data.lines.flatMap(l=>[...l.a,...l.c,...l.b,...l.c])),dots=buffer(data.dots.flatMap(d=>[...d.pos,...d.c]));
    function drawBuffer(object,mode){gl.bindBuffer(gl.ARRAY_BUFFER,object.b);gl.vertexAttribPointer(p,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(c,3,gl.FLOAT,false,24,12);gl.drawArrays(mode,0,object.n);}
    return {dispose(){dispose();gl.getExtension('WEBGL_lose_context')?.loseContext();},draw(cam){
      gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.useProgram(program);gl.enableVertexAttribArray(p);gl.enableVertexAttribArray(c);
      gl.uniformMatrix3fv(basis,false,cam.basis);gl.uniform2f(scale,2*cam.unit/cam.w,2*cam.unit/cam.h);gl.uniform1f(size,13*cam.dpr);
      gl.disable(gl.DEPTH_TEST);gl.uniform1i(marker,0);drawBuffer(lines,gl.LINES);
      gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.uniform1i(marker,1);drawBuffer(dots,gl.POINTS);
    }};
  }catch{dispose();return null;}
}
function camera(w,h,view,dpr){
  const c=Math.cos(view.yaw),s=Math.sin(view.yaw),cp=Math.cos(view.pitch),sp=Math.sin(view.pitch),unit=Math.max(2,Math.min((w-84)/3.1,(h-92)/3.15))*view.zoom;
  return {w,h,dpr,unit,basis:new Float32Array([c,-s*sp,s*cp,-s,-c*sp,c*cp,0,cp,sp]),
    project([x,y,z]){const q=s*x+c*y;return{x:w/2+unit*(c*x-s*y),y:h/2-unit*(cp*z-sp*q),z:q*cp+sp*z};}};
}
function drawFallback(ctx,data,cam,projected){
  for(const l of data.lines){const a=cam.project(l.a),b=cam.project(l.b);ctx.strokeStyle=l.c===ink?'#375440':'#c6ceba';ctx.lineWidth=l.c===ink?1.3:1;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
  const order=projected.map((_,i)=>i).sort((a,b)=>projected[a].z-projected[b].z);
  for(const i of order){const p=projected[i];ctx.fillStyle='rgb('+data.dots[i].c.map(n=>Math.round(n*255)).join(',')+')';ctx.strokeStyle='#faf8eb';ctx.lineWidth=1.3;ctx.beginPath();ctx.arc(p.x,p.y,5.7*(1+p.z*.075),0,Math.PI*2);ctx.fill();ctx.stroke();}
}
function axesLabels(ctx,cam,ranges,axes){
  const occupied=[];
  function label(text,x,y,bold){
    ctx.font=(bold?'600 11':'10')+'px system-ui,sans-serif';
    const limit=Math.max(42,Math.min(150,cam.w*.35));
    while(text.length>2&&ctx.measureText(text).width>limit)text=text.slice(0,-2)+'…';
    const half=ctx.measureText(text).width/2;
    x=clamp(x,half+3,cam.w-half-3);y=clamp(y,8,cam.h-8);
    if(!bold&&occupied.some(b=>Math.abs(x-b.x)<half+b.half+4&&Math.abs(y-b.y)<14))return;
    occupied.push({x,y,half});
    ctx.lineWidth=3;ctx.strokeStyle='#f8f6eb';ctx.strokeText(text,x,y);ctx.fillStyle=bold?'#183e30':'#57705a';ctx.fillText(text,x,y);
  }
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  axes.forEach((name,i)=>{
    const a=cam.project(axisPoint(i,-1)),b=cam.project(axisPoint(i,1)),vx=b.x-a.x,vy=b.y-a.y,len=Math.hypot(vx,vy);
    if(len<5)return;
    const mx=(a.x+b.x)/2,my=(a.y+b.y)/2;let nx=-vy/len,ny=vx/len;
    if((mx-cam.w/2)*nx+(my-cam.h/2)*ny<0){nx=-nx;ny=-ny;}
    for(const t of(cam.w<440?[-1,1]:[-1,0,1])){
      const p=cam.project(axisPoint(i,t));ctx.strokeStyle='#667961';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+nx*4,p.y+ny*4);ctx.stroke();
      const shift=i===1&&t===1?7:0;label(tick(ranges[i].raw((t+1)/2)),p.x+nx*(13+shift),p.y+ny*(12+shift),false);
    }
    const d=i===2?Math.min(82,cam.w*.17):43;label(name,mx+nx*d,my+ny*d,true);
  });
}
/** Mount an interactive 3D scatterplot; onSelect receives the original point. Call the returned cleanup on unmount. */
export function mountChart(container,{points=[],axes=['X','Y','Z'],onSelect=()=>{}}={}){
  const doc=container.ownerDocument;
  if(!Array.from(doc.querySelectorAll('link[rel="stylesheet"]')).some(l=>l.href===sheet)){
    const link=doc.createElement('link');link.rel='stylesheet';link.href=sheet;doc.head.append(link);
  }
  const el=(tag,cls)=>{const n=doc.createElement(tag);if(cls)n.className=cls;return n;};
  const root=el('section','folio-scatter'),plot=el('div','fs-plot'),base=el('canvas'),overlay=el('canvas','fs-overlay');
  const controls=el('div','fs-controls'),footer=el('div','fs-footer'),hint=el('span'),count=el('span');
  const tip=el('div','fs-tip'),title=el('strong'),detail=el('span'),sr=el('span','fs-sr');
  axes=[0,1,2].map(i=>String(axes?.[i]||['X','Y','Z'][i]));
  root.setAttribute('aria-label','Interactive 3D scatter plot');base.setAttribute('aria-hidden','true');overlay.tabIndex=0;
  overlay.setAttribute('role','application');overlay.setAttribute('aria-label','3D scatter plot. '+axes.join(', ')+'. Left and right arrow keys select points, up and down tilt. Plus and minus zoom. Home resets.');
  sr.setAttribute('aria-live','polite');tip.hidden=true;tip.append(title,detail);footer.append(hint,count);plot.append(base,overlay,controls,tip);root.append(plot,footer,sr);container.append(root);
  const ctx=overlay.getContext('2d');if(!ctx){hint.textContent='Chart rendering is unavailable in this browser.';return ()=>root.remove();}
  const data=dataset(Array.isArray(points)?points:[],ctx),view={...home},controller=new AbortController();
  const on=(target,type,fn,opts={})=>target.addEventListener(type,fn,{...opts,signal:controller.signal});
  let gpu=webgl(base,data),frame=0,dead=false,selected=-1,hover=-1,projected=[],w=0,h=0,dpr=1;
  const schedule=()=>{if(!dead&&!frame)frame=requestAnimationFrame(render);};
  hint.textContent=data.dots.length?'Drag to orbit · Scroll to zoom':'No points with three numeric values.';
  count.textContent=data.dots.length+' '+(data.dots.length===1?'point':'points');
  function resize(){const r=plot.getBoundingClientRect();w=Math.max(1,r.width);h=Math.max(1,r.height);dpr=clamp(globalThis.devicePixelRatio||1,1,2);
    for(const canvas of [base,overlay]){const x=Math.round(w*dpr),y=Math.round(h*dpr);if(canvas.width!==x||canvas.height!==y){canvas.width=x;canvas.height=y;}}
    schedule();}
  const button=(label,caption,fn)=>{const b=el('button');b.type='button';b.title=label;b.setAttribute('aria-label',label);b.textContent=caption;on(b,'click',fn);controls.append(b);return b;};
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let tween=null;
  function glide(yaw,pitch,zoom){
    tween=reduced.matches?null:{start:performance.now(),from:{...view},to:{yaw,pitch,zoom}};
    if(!tween)Object.assign(view,{yaw,pitch,zoom});schedule();
  }
  button('Rotate chart by 45 degrees','Rotate',()=>glide(view.yaw+Math.PI/4,view.pitch,view.zoom));
  function zoom(f){tween=null;view.zoom=clamp(view.zoom*f,.55,2.5);schedule();}
  function reset(){hover=-1;glide(view.yaw+Math.atan2(Math.sin(home.yaw-view.yaw),Math.cos(home.yaw-view.yaw)),home.pitch,home.zoom);}
  const minus=button('Zoom out','−',()=>zoom(1/1.18)),plus=button('Zoom in','+',()=>zoom(1.18));button('Reset chart view','Reset',reset);
  function describe(i){const p=data.dots[i].p;return axes.map((name,j)=>name+' '+exact.format([p.x,p.y,p.z][j])).join(' · ');}
  function choose(i){if(i<0||i>=data.dots.length)return;selected=i;hover=-1;sr.textContent=data.dots[i].label+'. '+describe(i);schedule();onSelect(data.dots[i].p);}
  function render(){frame=0;if(dead||!w||!h)return;
    if(tween){
      const t=clamp((performance.now()-tween.start)/420,0,1),ease=1-(1-t)**3;
      for(const key of ['yaw','pitch','zoom'])view[key]=tween.from[key]+(tween.to[key]-tween.from[key])*ease;
      if(t<1)schedule();else tween=null;
    }
    const cam=camera(w,h,view,dpr);projected=data.dots.map(d=>cam.project(d.pos));ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    if(gpu)gpu.draw(cam);else drawFallback(ctx,data,cam,projected);
    axesLabels(ctx,cam,data.ranges,axes);
    const i=hover>=0?hover:selected,p=projected[i];
    if(p&&p.x>=0&&p.x<=w&&p.y>=0&&p.y<=h){ctx.strokeStyle='#24513c';ctx.lineWidth=1.7;ctx.beginPath();ctx.arc(p.x,p.y,9,0,2*Math.PI);ctx.stroke();
      title.textContent=data.dots[i].label;detail.textContent=describe(i);tip.hidden=false;const r=tip.getBoundingClientRect();
      tip.style.left=clamp(p.x+12,5,Math.max(5,w-r.width-5))+'px';tip.style.top=clamp(p.y-r.height-7,5,Math.max(5,h-r.height-5))+'px';
    }else tip.hidden=true;
    minus.disabled=view.zoom<=.551;plus.disabled=view.zoom>=2.499;
  }
  on(base,'webglcontextlost',e=>{e.preventDefault();gpu=null;base.hidden=true;schedule();});
  on(base,'webglcontextrestored',()=>{gpu=webgl(base,data);base.hidden=!gpu;schedule();});
  function local(e){const box=overlay.getBoundingClientRect();return{x:e.clientX-box.left,y:e.clientY-box.top};}
  function hit(p,r){let index=-1,dist=r*r,depth=-Infinity;projected.forEach((v,i)=>{const d=(v.x-p.x)**2+(v.y-p.y)**2;if(d<dist-.05||(Math.abs(d-dist)<=.05&&v.z>depth)){dist=d;depth=v.z;index=i;}});return index;}
  const pointers=new Map();let start,last,drag=false,pinched=false,previousDistance=0;
  const separation=()=>{const [a,b]=pointers.values();return a&&b?Math.hypot(a.x-b.x,a.y-b.y):0;};
  on(overlay,'pointerdown',e=>{if(e.button>0)return;tween=null;overlay.focus({preventScroll:true});const p=local(e);pointers.set(e.pointerId,p);overlay.setPointerCapture(e.pointerId);hover=-1;
    if(pointers.size===1){drag=false;pinched=false;start=last=p;}else{pinched=true;previousDistance=separation();}});
  on(overlay,'pointermove',e=>{const p=local(e);
    if(!pointers.has(e.pointerId)){if(e.pointerType!=='touch'){const i=hit(p,14);if(i!==hover){hover=i;schedule();}}return;}
    pointers.set(e.pointerId,p);
    if(pointers.size>=2){const d=separation();if(d&&previousDistance)zoom(d/previousDistance);previousDistance=d;return;}
    if(Math.hypot(p.x-start.x,p.y-start.y)>4)drag=true;
    if(drag){view.yaw+=(p.x-last.x)*.008;view.pitch=clamp(view.pitch-(p.y-last.y)*.008,.28,1.05);schedule();}last=p;
  });
  function release(e,cancelled){if(!pointers.has(e.pointerId))return;const p=local(e);
    if(!cancelled&&!pinched&&!drag&&Math.hypot(p.x-start.x,p.y-start.y)<7){const i=hit(p,e.pointerType==='touch'?20:14);if(i>=0)choose(i);else{selected=-1;hover=-1;schedule();}}
    pointers.delete(e.pointerId);if(pointers.size===1){last=start=[...pointers.values()][0];drag=true;}
    if(overlay.hasPointerCapture(e.pointerId))overlay.releasePointerCapture(e.pointerId);
  }
  on(overlay,'pointerup',e=>release(e,false));on(overlay,'pointercancel',e=>release(e,true));on(overlay,'lostpointercapture',e=>release(e,true));
  on(overlay,'pointerleave',()=>{if(!pointers.size){hover=-1;schedule();}});
  on(overlay,'wheel',e=>{e.preventDefault();const mult=e.deltaMode===1?16:e.deltaMode===2?h:1;zoom(Math.exp(-clamp(e.deltaY*mult,-160,160)*.0017));},{passive:false});
  on(overlay,'keydown',e=>{const n=data.dots.length;
    switch(e.key){
      case 'ArrowLeft':if(n)choose(selected<0?n-1:(selected+n-1)%n);break;
      case 'ArrowRight':if(n)choose((selected+1)%n);break;
      case 'ArrowUp':view.pitch=clamp(view.pitch+.12,.28,1.05);schedule();break;
      case 'ArrowDown':view.pitch=clamp(view.pitch-.12,.28,1.05);schedule();break;
      case ' ':case 'Enter':if(n)choose(selected<0?0:selected);break;
      case '+':case '=':zoom(1.18);break;case '-':zoom(1/1.18);break;
      case 'Home':reset();break;case 'Escape':selected=-1;hover=-1;schedule();break;default:return;
    }e.preventDefault();
  });
  const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(resize):null;ro?.observe(plot);on(globalThis,'resize',resize);resize();
  return ()=>{dead=true;controller.abort();ro?.disconnect();cancelAnimationFrame(frame);pointers.clear();gpu?.dispose();root.remove();};
}
