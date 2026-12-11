import { coords, indexOf } from './engine.js';
import { pieceMesh } from './spatial-pieces.js';
import { tableGeometry, drawTableFoundation, deckSquare } from './table-layout.js';

const TAU = Math.PI * 2;
const INITIAL_YAW = 0.50;
const INITIAL_PITCH = 0.56;
const TABLE_YAW = .10;
const TABLE_PITCH = .97;
const AXES = 'XYZW';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const add = (a,b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const sub = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const normalize = v => { const length=Math.hypot(...v)||1; return v.map(n=>n/length); };
const axisValue = (axis,value) => axis === 0 ? 'ABCD'[value] : value+1;
const rgb = values => 'rgb('+values.map(v=>Math.round(clamp(v,0,255))).join(',')+')';
const mix = (a,b,t) => a.map((v,i)=>v+(b[i]-v)*t);
const KEY_LIGHT = normalize([-.58,.89,.68]);
const RIM_LIGHT = normalize([.78,.48,-.76]);

// Perspective, lighting and picks all use a single world coordinate system.
// Each deck is translated intact, like an exploded technical model.
function makeCamera(yaw,pitch,distance=25) {
  const sy=Math.sin(yaw), cy=Math.cos(yaw), sp=Math.sin(pitch), cp=Math.cos(pitch);
  const forward=[cp*sy,sp,cp*cy], right=[cy,0,-sy], up=[-sp*sy,cp,-sp*cy];
  const eye=forward.map(x=>x*distance);
  return {eye,forward,right,up,distance,project(point) {
    const depth=dot(point,forward);
    const perspective=distance/(distance-depth);
    return [perspective*dot(point,right),-perspective*dot(point,up),depth];
  }};
}

function inside(x,y,points) {
  let result=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++) {
    const [xi,yi]=points[i], [xj,yj]=points[j];
    if((yi>y)!==(yj>y) && x<(xj-xi)*(y-yi)/(yj-yi)+xi) result=!result;
  }
  return result;
}

function shape(ctx,points,fill,stroke,width=1) {
  if(points.length<3)return;
  ctx.beginPath();
  ctx.moveTo(points[0][0],points[0][1]);
  for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]);
  ctx.closePath();
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke();}
}
function line(ctx,points,color,width=1) {
  ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);
  for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]);
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
}
function roundLabel(ctx,x,y,text,w,h) {
  ctx.fillStyle='rgba(13,32,34,.94)';
  ctx.beginPath();ctx.roundRect(x-w/2,y-h/2,w,h,3);ctx.fill();
  ctx.strokeStyle='rgba(193,162,104,.60)';ctx.lineWidth=.8;ctx.stroke();
  ctx.fillStyle='#f0d8ab';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText(text,x,y+.6);
}
function squarePoints(x,z,r=.5,y=0) {
  return [[x-r,y,z-r],[x+r,y,z-r],[x+r,y,z+r],[x-r,y,z+r]];
}
function bevelPoints(r,y) {
  const t=.095;
  return [[-r+t,y,-r],[r-t,y,-r],[r,y,-r+t],[r,y,r-t],[r-t,y,r],[-r+t,y,r],[-r,y,r-t],[-r,y,-r+t]];
}
function circlePoints(x,z,r,height,steps=32) {
  return Array.from({length:steps},(_,i)=>[x+Math.cos(i*TAU/steps)*r,height,z+Math.sin(i*TAU/steps)*r]);
}

// Directional face normals belong to the sculpt, so compute them only once.
// Shared mesh vertices are projected once per instance per frame.
const preparedMeshes=new Map();
function preparedMesh(type) {
  if(preparedMeshes.has(type))return preparedMeshes.get(type);
  const vertices=[],lookup=new Map();
  const vertexIndex=v=>{
    const key=v.join(',');
    if(!lookup.has(key)){lookup.set(key,vertices.length);vertices.push(v);}
    return lookup.get(key);
  };
  const faces=pieceMesh(type).map(face=>{
    const points=face.points;
    let normal=[0,0,0];
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length];
      normal[0]+=(a[1]-b[1])*(a[2]+b[2]);
      normal[1]+=(a[2]-b[2])*(a[0]+b[0]);
      normal[2]+=(a[0]-b[0])*(a[1]+b[1]);
    }
    const center=points.reduce((v,p)=>add(v,p),[0,0,0]).map(n=>n/points.length);
    return {indices:points.map(vertexIndex),normal:normalize(normal),center,material:face.material};
  });
  const mesh={vertices,faces};
  preparedMeshes.set(type,mesh);
  return mesh;
}

const PIECE_COLORS = {
  ivory:{body:[[105,109,93],[255,244,205]],trim:[[117,85,43],[249,213,139]],dark:[[68,66,58],[151,131,96]]},
  obsidian:{body:[[15,23,38],[118,144,165]],trim:[[100,72,41],[243,204,133]],dark:[[10,16,27],[60,75,94]]},
};

function drawPiece(ctx,world,piece,project,camera,picks,square) {
  const isDark=piece<0;
  const mesh=preparedMesh(Math.abs(piece)), palette=isDark?PIECE_COLORS.obsidian:PIECE_COLORS.ivory;
  // Rotate the opposing army; the knight's sculpt has a meaningful facing.
  const sign=isDark?-1:1;
  const orient=v=>[v[0]*sign,v[1],v[2]*sign];
  const projected=mesh.vertices.map(v=>project(add(world,orient(v))));
  const faces=[];
  for(const face of mesh.faces) {
    const normal=orient(face.normal), center=add(world,orient(face.center)), toEye=sub(camera.eye,center);
    if(dot(normal,toEye)<=0)continue;
    const key=Math.max(0,dot(normal,KEY_LIGHT));
    const rim=Math.max(0,dot(normal,RIM_LIGHT));
    const facing=normalize(toEye);
    const half=normalize(add(KEY_LIGHT,facing));
    const specular=Math.pow(Math.max(0,dot(normal,half)),isDark?12:19);
    const tones=palette[face.material]||palette.body;
    const light=clamp(.13+.64*key+.17*rim+.11*Math.max(0,normal[1]),0,1);
    const glancing=isDark?Math.pow(1-Math.max(0,dot(normal,facing)),2.5)*(.46+.54*rim):0;
    const color=mix(tones[0],tones[1],light).map((v,i)=>v+specular*[50,48,37][i]+glancing*[58,60,65][i]);
    faces.push({points:face.indices.map(i=>projected[i]),depth:dot(center,camera.forward),color:rgb(color)});
  }
  faces.sort((a,b)=>a.depth-b.depth);
  // A narrow same-color stroke seals the anti-aliased seams between faces.
  for(const face of faces)shape(ctx,face.points,face.color,face.color,.45);
  if(faces.length){
    const bounds=[Infinity,Infinity,-Infinity,-Infinity];
    for(const p of projected){bounds[0]=Math.min(bounds[0],p[0]);bounds[1]=Math.min(bounds[1],p[1]);bounds[2]=Math.max(bounds[2],p[0]);bounds[3]=Math.max(bounds[3],p[1]);}
    picks.push({square,bounds,faces:faces.map(f=>f.points)});
  }
}

function backdrop(ctx,width,height) {
  const glow=ctx.createRadialGradient(width*.37,height*.42,0,width*.44,height*.49,Math.max(width*.64,height*.8));
  glow.addColorStop(0,'rgba(92,128,116,.19)');
  glow.addColorStop(.6,'rgba(43,77,76,.09)');
  glow.addColorStop(1,'rgba(6,17,20,.12)');
  ctx.fillStyle=glow;ctx.fillRect(0,0,width,height);
}


function drawGround(ctx,project,centers,scale) {
  const ground=centers[0][1]-.52;
  const center=[0, ground, 0], map=points=>points.map(v=>project(add(center,v)));
  const span=centers.length>1?6.25:4.4;
  // A quiet instrument dial gives the moving model a stationary ground reference.
  for(const radius of [span-.13,span]){
    const ring=map(circlePoints(0,0,radius,0,112));
    shape(ctx,ring,null,'rgba(168,174,142,.15)',.8);
  }
  for(let tick=0;tick<72;tick++){
    const large=tick%6===0,ang=TAU*tick/72,x=Math.cos(ang),z=Math.sin(ang);
    const to=span+(large?.16:.059);
    line(ctx,map([[span*x,0,span*z],[to*x,0,to*z]]),'rgba(170,169,133,'+(large?.24:.14)+')',.75);
  }
  // Soft contact shadows sit below the full construction, avoiding a floating cutout.
  for(const [i,deck] of centers.entries()){
    const p=project([deck[0]+.16,ground,deck[2]+.09]);
    const height=Math.max(.22,deck[1]-ground);
    const radius=(2.55+.13*height)*scale;
    ctx.save();
    ctx.translate(p[0],p[1]);ctx.scale(1,.36);
    const shade=ctx.createRadialGradient(0,0,0,0,0,radius);
    shade.addColorStop(0,'rgba(3,12,15,'+(i?.12:.38)+')');shade.addColorStop(1,'rgba(3,12,15,0)');
    ctx.fillStyle=shade;ctx.fillRect(-radius,-radius,radius*2,radius*2);ctx.restore();
  }
}

function fitProjection(camera,centers,width,height,zoom,panX,panY,tableBounds) {
  let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity;
  const fit=[];
  if(tableBounds){
    for(const x of [-tableBounds.x,tableBounds.x])for(const y of [tableBounds.minY,tableBounds.maxY])for(const z of [-tableBounds.z,tableBounds.z])fit.push([x,y,z]);
  }else{
    for(const center of centers)for(const x of [-2.26,2.26])for(const y of [-.25,1.18])for(const z of [-2.26,2.26])fit.push(add(center,[x,y,z]));
  }
  for(const vertex of fit){
    const [u,v]=camera.project(vertex);
    xmin=Math.min(xmin,u);xmax=Math.max(xmax,u);ymin=Math.min(ymin,v);ymax=Math.max(ymax,v);
  }
  const padX=tableBounds?clamp(width*.018,4,16):clamp(width*.055,17,42);
  const padY=tableBounds?clamp(height*.028,6,18):clamp(height*.08,21,40);
  const scale=Math.min((width-2*padX)/(xmax-xmin),(height-2*padY)/(ymax-ymin))*zoom;
  const cx=(xmin+xmax)/2,cy=(ymin+ymax)/2;
  return {
    scale,
    point(world){const [x,y,depth]=camera.project(world);return [(x-cx)*scale+width/2+panX,(y-cy)*scale+height/2+panY,depth];},
    // Unproject onto a camera-parallel plane at the depth of the current tile.
    atDepth(x,y,depth){
      const factor=1-depth/camera.distance;
      const u=((x-width/2-panX)/scale+cx)*factor,v=-((y-height/2-panY)/scale+cy)*factor;
      return camera.forward.map((value,i)=>value*depth+camera.right[i]*u+camera.up[i]*v);
    }
  };
}

function drawSlab(ctx,project,center,camera,picks) {
  const world=points=>points.map(p=>add(center,p));
  const local=points=>world(points).map(project);
  // Flared, clipped edges and a brass seam give each playable deck thickness.
  const levels=[[-.21,2.105],[-.155,2.18],[-.105,2.18],[-.091,2.183],[-.035,2.18],[0,2.14]];
  const colors=[[[20,36,39],[61,82,76]],[[51,55,45],[140,119,72]],[[113,86,42],[223,192,125]],[[25,42,43],[84,102,88]],[[67,64,45],[161,144,98]]];
  const sections=[];
  for(let l=1;l<levels.length;l++){
    const [y0,r0]=levels[l-1],[y1,r1]=levels[l];
    const lower=bevelPoints(r0,y0), upper=bevelPoints(r1,y1);
    for(let i=0;i<8;i++){
      const j=(i+1)%8,edge=sub(upper[j],upper[i]),normal=normalize([edge[2],0,-edge[0]]);
      const pts=[lower[i],lower[j],upper[j],upper[i]];
      if(dot(normal,sub(camera.eye,add(center,upper[i])))<-.05)continue;
      const lit=.15+.77*Math.max(0,dot(normal,KEY_LIGHT));
      const fill=rgb(mix(colors[l-1][0],colors[l-1][1],lit));
      const points=local(pts);
      sections.push({points,fill,depth:points.reduce((sum,p)=>sum+p[2],0)/4});
    }
  }
  sections.sort((a,b)=>a.depth-b.depth);
  for(const s of sections){shape(ctx,s.points,s.fill,s.fill,.6);picks.push({square:null,points:s.points});}
  const top=local(bevelPoints(2.14,0));
  shape(ctx,top,'#344d49','#aa996d',.75);
  picks.push({square:null,points:top});
  shape(ctx,local(bevelPoints(2.055,.002)),null,'#897e57',.63);
  for(const x of [-2.073,2.073])for(const z of [-2.073,2.073]){
    shape(ctx,local(circlePoints(x,z,.024,.005,10)),'#d3bf88');
  }
}

// Bake mineral grain once, then map it onto the rotating deck in world space.
const slateTextures = new Map();
function slateTexture(level) {
  if(slateTextures.has(level))return slateTextures.get(level);
  const size=192,texture=document.createElement('canvas');
  texture.width=texture.height=size;
  const context=texture.getContext('2d'),image=context.createImageData(size,size);
  function hash(x,y) {
    let v=Math.imul(x+779*level+11,1597334677)^Math.imul(y+31,3812015801);
    v=Math.imul(v^(v>>>13),2246822519);return ((v^(v>>>15))>>>0)/4294967296;
  }
  function noise(x,y) {
    const i=Math.floor(x),j=Math.floor(y);
    let u=x-i,v=y-j;u=u*u*(3-2*u);v=v*v*(3-2*v);
    const a=hash(i,j),b=hash(i+1,j),c=hash(i,j+1),d=hash(i+1,j+1);
    return (1-v)*(a+(b-a)*u)+v*(c+(d-c)*u);
  }
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const grain=hash(x,y),cloud=noise(x*.039,y*.041),bend=noise(x*.082,y*.074);
    const phase=x*.081+y*.053+cloud*4.1+bend*.72+level;
    const seam=Math.max(0,1-13*Math.abs(Math.sin(phase)));
    const value=(cloud-.5)*.16+(grain-.5)*.09+seam*.16;
    const offset=(y*size+x)*4;
    const light=value>0;
    image.data[offset]=light?219:14;image.data[offset+1]=light?219:35;
    image.data[offset+2]=light?189:40;image.data[offset+3]=Math.round(Math.abs(value)*255);
  }
  context.putImageData(image,0,0);slateTextures.set(level,texture);return texture;
}
function drawGrain(ctx,local,level) {
  const texture=slateTexture(level),half=texture.width/2;
  // A 2×2 subdivision closely follows the perspective over the short surface.
  for(let j=0;j<2;j++)for(let i=0;i<2;i++){
    const x=-2+i*2,z=-2+j*2;
    const [p,q,r,t]=local([[x,.008,z],[x+2,.008,z],[x+2,.008,z+2],[x,.008,z+2]]);
    const u=i*half,v=j*half;
    for(const [o,b,c,sign] of [[p,q,t,1],[r,t,q,-1]]){
      ctx.save();ctx.beginPath();ctx.moveTo(o[0],o[1]);ctx.lineTo(b[0],b[1]);ctx.lineTo(c[0],c[1]);ctx.closePath();ctx.clip();
      const ux=(b[0]-o[0])/(sign*half),uy=(b[1]-o[1])/(sign*half);
      const vx=(c[0]-o[0])/(sign*half),vy=(c[1]-o[1])/(sign*half);
      const u0=sign===1?u:u+half,v0=sign===1?v:v+half;
      ctx.transform(ux,uy,vx,vy,o[0]-ux*u0-vx*v0,o[1]-uy*u0-vy*v0);
      ctx.drawImage(texture,0,0);ctx.restore();
    }
  }
}
function drawTile(ctx,tile,local,model,hovered) {
  const {square,x,z,parity,level}=tile;
  const pts=local(squarePoints(x,z,.499,.006));
  // Tinted slate and celadon read as a checker pattern even in a deep stack.
  const stone=parity?[[39,72,74],[61,92,89]]:[[106,135,120],[133,154,129]];
  const falloff=.45-.14*x+.095*z+.035*level;
  const color=rgb(mix(stone[0],stone[1],falloff));
  shape(ctx,pts,color,'rgba(25,49,48,.70)',.7);
  const selected=square===model.selected, checked=square===model.checkSquare;
  const last=model.lastMove&&(model.lastMove.to===square||model.lastMove.from===square);
  const legal=model.hints&&model.destinations.has(square);
  if(last)shape(ctx,local(squarePoints(x,z,.465,.009)),'rgba(84,198,181,.21)','#94c9b9',.9);
  if(selected||checked) {
    const edge=checked?'#ffa583':'#ffe4a2';
    shape(ctx,local(squarePoints(x,z,.445,.012)),checked?'rgba(217,88,58,.55)':'rgba(227,182,96,.45)',edge,1.9);
    shape(ctx,local(squarePoints(x,z,.37,.014)),null,edge,1);
  }
  if(legal) {
    if(model.board[square]){
      const ring=local(circlePoints(x,z,.405,.015));shape(ctx,ring,'rgba(244,182,80,.12)','#ffe6aa',2.2);
    }else{
      shape(ctx,local(circlePoints(x,z,.133,.016)),'#efcf8f','#3d4a3a',.8);
      shape(ctx,local(circlePoints(x,z,.195,.016)),null,'#d8be89',1);
    }
  }
  if(square===hovered||model.keyboardFocus&&model.focusedSquare===square){
    shape(ctx,local(squarePoints(x,z,.466,.02)),'rgba(248,244,219,.10)','#fcf4d7',1.65);
  }
  return pts;
}

function tileShadow(ctx,local,x,z) {
  // Opposite the key light, the shadow is skewed onto the deck plane.
  for(const [offset,r,alpha] of [[.085,.35,.09],[.06,.31,.14],[.025,.277,.23],[0,.244,.28]]){
    const points=circlePoints(x+offset,z-offset,r,.025,22);
    shape(ctx,local(points),'rgba(8,25,24,'+alpha+')');
  }
}

function drawEdgeCoordinates(ctx,local,model,camera,scale) {
  if(!model.coordinates || scale<22)return;
  const [a,b]=model.axes, flipped=model.flipped;
  const front=camera.forward[2]>=0?1:-1, side=camera.forward[0]>=0?-1:1;
  ctx.font='600 '+clamp(scale*.136,7,11)+'px ui-monospace, monospace';
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle='#f1e2b9';
  function label(point,value) {
    const [x,y]=local([point])[0];
    ctx.fillText(String(value),x,y);
  }
  for(let i=0;i<4;i++){
    label([i-1.5,.012,front*2.085],axisValue(a,flipped?3-i:i));
    label([side*2.085,.012,i-1.5],axisValue(b,flipped?i:3-i));
  }
}

function drawLevelBadge(ctx,local,level,model,scale,width) {
  const corners=local(bevelPoints(2.14,-.07));
  const anchor=corners.reduce((left,p)=>p[0]<left[0]?p:left);
  const fontSize=clamp(scale*.15,8,11), h=fontSize+8,w=fontSize*2.75;
  const x=clamp(anchor[0]-w*.55,2+w/2,width-2-w/2),y=anchor[1]-h*.60;
  line(ctx,[[x+w*.4,y+h*.32],[anchor[0]+2,anchor[1]]],'rgba(207,183,129,.66)',.8);
  ctx.font='600 '+fontSize+'px ui-monospace, monospace';
  roundLabel(ctx,x,y,AXES[model.axes[2]]+axisValue(model.axes[2],level),w,h);
}

function engravePiece(ctx,local,piece,x,z,scale) {
  if(Math.abs(piece)===1||scale>=47)return;
  // Keep the identifier inside its own cell. At full-table scale this makes
  // a rook and a knight distinguishable even on a narrow phone screen.
  const corners=local(squarePoints(x,z,.285,.05));
  const [cx,cy]=corners.reduce((best,p)=>p[0]*.74+p[1]>best[0]*.74+best[1]?p:best);
  const radius=clamp(scale*.185,3.85,5.5),white=piece>0;
  ctx.save();
  ctx.globalAlpha=clamp((47-scale)/8,0,1);
  ctx.beginPath();ctx.arc(cx,cy,radius,0,TAU);
  ctx.fillStyle=white?'#ebdbb8':'#18232c';ctx.fill();
  ctx.lineWidth=.70;ctx.strokeStyle=white?'#635b45':'#d3b985';ctx.stroke();
  ctx.fillStyle=white?'#293739':'#fff1cb';ctx.font='bold '+radius*1.70+'px monospace';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(' PNBRQK'[Math.abs(piece)],cx,cy+.5);
  ctx.restore();
}

function drawTableLevel(ctx,local,level,model,scale,camera) {
  // Set the label against the rim between boards, away from the playable cells.
  const sign=camera.forward[2]>=0?1:-1;
  const [x,y]=local([[0,-.12,sign*2.20]])[0],font=clamp(scale*.27,6.5,10);
  ctx.font='600 '+font+'px monospace';
  roundLabel(ctx,x,y,AXES[model.axes[2]]+axisValue(model.axes[2],level),font*2.08,font+1.2);
}

function showTrajectory(ctx,model,destination,worlds,project,scale) {
  const preview=model.selected!=null&&model.hints&&destination!=null&&model.destinations.has(destination);
  const previous=model.tabletop&&model.selected==null?model.lastMove:null;
  if(!preview&&!previous)return;
  const from=previous?previous.from:model.selected,to=previous?previous.to:destination;
  const start=worlds.get(from),end=worlds.get(to);
  const mark=world=>project(add(world,[0,.075,0]));
  const knight=Math.abs(previous?previous.piece:model.board[from])===2;
  const color=previous?'rgba(122,215,203,.80)':'rgba(255,222,151,.94)';
  const endColor=previous?'#9fddd2':'#fff0c2';
  const stops=[start];
  if(start&&end){
    if(knight&&model.tabletop) {
      const a=mark(start),b=mark(end);
      const peak=start.map((v,i)=>(v+end[i])/2);
      peak[1]+=Math.min(3.3,Math.hypot(...sub(end,start))*.40+1);
      const c=project(peak);
      ctx.save();ctx.setLineDash([2,4]);ctx.lineWidth=1.5;ctx.strokeStyle=color;
      ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.quadraticCurveTo(c[0],c[1],b[0],b[1]);ctx.stroke();ctx.restore();
    }else if(!knight){
      const a=coords(from),b=coords(to),delta=b.map((v,i)=>v-a[i]);
      const distance=Math.max(...delta.map(Math.abs));
      if(model.tabletop){
        for(let step=1;step<distance;step++){
          const square=indexOf(...a.map((v,i)=>v+step*delta[i]/distance));
          if(worlds.has(square))stops.push(worlds.get(square));
        }
      }
      // Waypoints follow actual 4D ray squares even where the exploded table has a gap.
      ctx.setLineDash([4,4]);line(ctx,[...stops,end].map(mark),color,clamp(scale*.065,1.35,2.4));ctx.setLineDash([]);
    }
  }
  for(const world of [...stops,end].filter(Boolean)){
    const [x,y]=mark(world);ctx.beginPath();ctx.arc(x,y,clamp(scale*.11,2,4),0,TAU);
    ctx.strokeStyle=endColor;ctx.lineWidth=1.4;ctx.stroke();
  }
}

function drawCompass(ctx,camera,model,compact) {
  const span=compact?20:26,cx=compact?35:45,cy=compact?35:42;
  const sign=model.flipped?-1:1;
  // The third logical axis is the deck normal; the exploded spacing is a view offset.
  const vectors=[[sign,0,0],[0,0,-sign],[0,1,0]];
  const colors=['#dbbd85','#9cc2b4','#86aebd'];
  const center=[cx,cy];
  ctx.font='600 '+(compact?9:10)+'px monospace';ctx.textAlign='center';ctx.textBaseline='middle';
  for(const [i,v] of vectors.entries()){
    const x=span*dot(v,camera.right),y=-span*dot(v,camera.up),m=Math.hypot(x,y)||1;
    const end=[cx+x,cy+y], label=[end[0]+6*x/m,end[1]+6*y/m];
    line(ctx,[center,end],colors[i],1.3);
    ctx.beginPath();ctx.arc(end[0],end[1],1.5,0,TAU);ctx.fillStyle=colors[i];ctx.fill();
    ctx.fillText(AXES[model.axes[i]],label[0],label[1]);
  }
  ctx.beginPath();ctx.arc(cx,cy,2.3,0,TAU);ctx.fillStyle='#d6dfd0';ctx.fill();
}

// These controls live inside the captured pointer's surface so a carried piece
// can traverse both outer axes with either a fingertip or a mouse.
function grabZones(width,height,model) {
  const zones=[],tw=clamp((width-96)/5,28,44),g=4,h=31;
  const base=(width-4*tw-3*g)/2, deckAxis=model.axes[2], sliceAxis=model.axes[3];
  for(let i=0;i<4;i++){
    zones.push({id:'level'+i,kind:'level',value:i,x:base+i*(tw+g),y:7,w:tw,h,text:AXES[deckAxis]+axisValue(deckAxis,i)});
  }
  for(const dir of [-1,1]){
    const next=model.slice+dir;if(next<0||next>3)continue;
    const w=clamp(width*.075,33,53),rh=clamp(height*.34,82,150);
    zones.push({id:'slice'+dir,kind:'slice',value:dir,x:dir<0?0:width-w,y:(height-rh)/2,w,h:rh,text:AXES[sliceAxis]+axisValue(sliceAxis,next)});
  }
  return zones;
}
function drawGrabZones(ctx,zones,activeId,model) {
  for(const zone of zones){
    const {x,y,w,h,id,kind,text}=zone,active=id===activeId,selected=kind==='level'&&zone.value===model.layer;
    ctx.fillStyle=active?'#bd9d61':selected?'#344d48':'rgba(12,31,33,.93)';
    ctx.beginPath();ctx.roundRect(x+.6,y+.6,w-1.2,h-1.2,kind==='slice'?6:4);ctx.fill();
    ctx.lineWidth=active?1.7:.9;ctx.strokeStyle=active?'#ffe8ab':'#73877a';ctx.stroke();
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=active?'#172725':'#e7d9b8';
    ctx.font='600 11px monospace';ctx.fillText(text,x+w/2,y+h/2+(kind==='slice'?9:0));
    if(kind==='slice'){
      const center=[x+w/2,y+h/2-9],dir=zone.value;
      line(ctx,[[center[0]-dir*3,center[1]-4],[center[0]+dir*2,center[1]],[center[0]-dir*3,center[1]+4]],ctx.fillStyle,1.8);
    }
  }
}

export function createSpatialScene(canvas,{onPick,onHover,onOrbit,onGrab,onDrop,onCancelGrab,onDragSlice,onDragLevel,onTableAim}={}) {
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('A drawing surface is unavailable.');
  let yaw=INITIAL_YAW,pitch=INITIAL_PITCH,magnification=1,model=null,frame=null,hovered=null,picks=[];
  let width=0,height=0,pinchDistance=0,gesture=false,panX=0,panY=0;
  let tableCache=null,lastTableFrame=null,pickBuckets=new Map();
  let grabbed=null,activeZone=null,zoneTimer=null,dirtyGeometry=true,settling=null;
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const pointers=new Map(), events=new AbortController();
  canvas.style.touchAction='none';
  const listen=(type,fn,options={})=>canvas.addEventListener(type,fn,{...options,signal:events.signal});

  function draw() {
    frame=null;
    if(!model)return;
    const bounds=canvas.getBoundingClientRect();
    width=bounds.width;height=bounds.height;
    if(width<2||height<2)return;
    const dpr=Math.min(window.devicePixelRatio||1,2);
    const pixelWidth=Math.round(width*dpr),pixelHeight=Math.round(height*dpr);
    if(canvas.width!==pixelWidth||canvas.height!==pixelHeight){canvas.width=pixelWidth;canvas.height=pixelHeight;}
    ctx.setTransform(pixelWidth/width,0,0,pixelHeight/height,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.lineJoin='round';ctx.lineCap='round';
    const compact=clamp((width/height-.94)/.74,0,1);
    const step=[.62+1.75*compact,1.96,-.60];
    const table=model.tabletop?tableGeometry(width,height,model.axes,model.flipped):null;
    const levels=model.layer==null?[0,1,2,3]:[model.layer];
    const camera=makeCamera(yaw,pitch,table?86:25);
    const decks=table?table.decks.slice().sort((a,b)=>dot(a.center,camera.forward)-dot(b.center,camera.forward)):levels.map(level=>({
      slice:model.slice,level,center:step.map(n=>(model.layer==null?level-1.5:0)*n)
    }));
    const centers=decks.map(deck=>deck.center);
    const layout=fitProjection(camera,centers,width,height,magnification,panX,panY,table?.bounds);
    const {point:project,atDepth,scale}=layout;
    const settleFraction=settling&&settling.board===model.board?clamp(1-(performance.now()-settling.at)/150,0,1):0;
    if(!settleFraction)settling=null;
    const cached=table&&!dirtyGeometry&&!settling&&tableCache?.model===model&&
      tableCache.width===pixelWidth&&tableCache.height===pixelHeight;
    const validSquares=cached?tableCache.squares:new Map();
    const axes=model.axes;
    if(cached){
      ctx.drawImage(tableCache.image,0,0,width,height);
    }else{
      backdrop(ctx,width,height);
      picks=[];
      if(table)drawTableFoundation(ctx,project,table,camera,scale);
      else drawGround(ctx,project,centers,scale);
      for(let k=0;k<decks.length;k++){
        const {level,slice,center}=decks[k];
        const local=points=>points.map(p=>project(add(center,p)));
        // Corresponding rear corners trace the deck direction without adding squares.
        if(!table&&k>0){
          const previous=centers[k-1],edgeX=camera.forward[0]>=0?-2.08:2.08,edgeZ=camera.forward[2]>=0?-2.08:2.08;
          const ends=[project(add(previous,[edgeX,.015,edgeZ])),project(add(center,[edgeX,-.20,edgeZ]))];
          ctx.setLineDash([2,4]);line(ctx,ends,'rgba(184,162,110,.46)',1);ctx.setLineDash([]);
        }
        drawSlab(ctx,project,center,camera,picks);
        const pieces=[];
        for(let b=0;b<4;b++)for(let a=0;a<4;a++){
          const {square,x,z}=deckSquare(axes,level,slice,a,b,model.flipped);
          const parity=(a+b+level+slice)&1;
          const points=drawTile(ctx,{square,x,z,parity,level},local,model,table?null:hovered);
          picks.push({square,points});
          const world=add(center,[x,.029,z]);
          validSquares.set(square,world);
          if(model.board[square]&&square!==grabbed?.from)pieces.push({square,x,z,world,depth:dot(world,camera.forward)});
        }
        drawGrain(ctx,local,level);
        drawEdgeCoordinates(ctx,local,model,camera,scale);
        for(const p of pieces)tileShadow(ctx,local,p.x,p.z);
        pieces.sort((a,b)=>a.depth-b.depth);
        for(const p of pieces){
          const lift=settling?.square===p.square ? .22*settleFraction*settleFraction:0;
          drawPiece(ctx,lift?add(p.world,[0,lift,0]):p.world,model.board[p.square],project,camera,picks,p.square);
        }
        if(table&&model.coordinates){
          for(const p of pieces)engravePiece(ctx,local,model.board[p.square],p.x,p.z,scale);
        }
        if(table)drawTableLevel(ctx,local,level,model,scale,camera);
        else drawLevelBadge(ctx,local,level,model,scale,width);
      }
      indexPicks();
      if(table&&!settling){
        const image=tableCache?.image||document.createElement('canvas');
        if(image.width!==pixelWidth)image.width=pixelWidth;
        if(image.height!==pixelHeight)image.height=pixelHeight;
        const buffer=image.getContext('2d');
        buffer.globalCompositeOperation='copy';buffer.drawImage(canvas,0,0);
        tableCache={image,model,width:pixelWidth,height:pixelHeight,squares:validSquares};
      }else tableCache=null;
    }
    lastTableFrame=table?{worlds:validSquares,project,scale}:null;
    if(table&&hovered!=null&&validSquares.has(hovered)){
      const world=validSquares.get(hovered);
      const points=squarePoints(0,0,.456,.015).map(point=>project(add(world,point)));
      shape(ctx,points,null,'#f5eed6',1.4);
    }
    showTrajectory(ctx,model,hovered??(model.keyboardFocus?model.focusedSquare:null),validSquares,project,scale);
    drawCompass(ctx,camera,model,width<500);
    if(grabbed){
      const {x,y,from,piece}=grabbed;
      const zones=table?null:grabZones(width,height,model);
      if(x>=0&&y>=0&&x<width&&y<height){
        const hit=zoneAt(x,y)?null:pick(x,y);
        const tile=validSquares.get(hit);
        // Keep the held sculpt at the destination's depth; in empty space it
        // follows the pointer on the last deck it passed, never a flat sprite.
        const deck=tile?coords(hit)[axes[2]]:grabbed.deck;
        grabbed.deck=deck;
        const center=table?(validSquares.get(from)||centers[0]):(centers[levels.indexOf(deck)]||centers[0]);
        const depth=dot(tile||center,camera.forward);
        const foot=atDepth(x,y,depth);
        if(tile){
          const shadow=add(tile,[0,.025,0]);
          shape(ctx,circlePoints(0,0,.31,0,28).map(p=>project(add(shadow,p))),'rgba(6,21,21,.38)');
        }
        const lifted=add(foot,[0,.42,0]);
        drawPiece(ctx,lifted,piece,project,camera,[],from);
      }
      if(zones)drawGrabZones(ctx,zones,activeZone,model);
      if(table)onTableAim?.(x>=0&&y>=0&&x<width&&y<height?{x,y}:null);
    }
    dirtyGeometry=false;
    if(settleFraction>0)invalidate();
  }
  function invalidate() { if(frame===null)frame=requestAnimationFrame(draw); }
  function indexPicks(){
    pickBuckets=new Map();
    for(const item of picks){
      const bounds=item.bounds||item.points.reduce((b,p)=>[Math.min(b[0],p[0]),Math.min(b[1],p[1]),Math.max(b[2],p[0]),Math.max(b[3],p[1])],[Infinity,Infinity,-Infinity,-Infinity]);
      const x0=Math.floor(Math.max(0,bounds[0])/40),x1=Math.floor(Math.min(width,bounds[2])/40);
      const y0=Math.floor(Math.max(0,bounds[1])/40),y1=Math.floor(Math.min(height,bounds[3])/40);
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const key=x+4096*y;
        if(!pickBuckets.has(key))pickBuckets.set(key,[]);
        pickBuckets.get(key).push(item);
      }
    }
  }
  function pick(x,y) {
    // Resolve the frontmost painted tile or visible sculpt, including slab occlusion.
    const bucket=pickBuckets.get(Math.floor(x/40)+4096*Math.floor(y/40))||[];
    for(let i=bucket.length-1;i>=0;i--){
      const item=bucket[i];
      if(item.faces){
        const [x0,y0,x1,y1]=item.bounds;
        if(x>=x0&&x<=x1&&y>=y0&&y<=y1&&item.faces.some(poly=>inside(x,y,poly)))return item.square;
      }else if(inside(x,y,item.points))return item.square;
    }
    return null;
  }
  function setHover(square) {
    if(hovered===square)return;
    hovered=square;
    canvas.style.cursor=gesture?'grabbing':square===null?'grab':'pointer';
    onHover?.(square);invalidate();
  }
  function at(event) {
    const box=canvas.getBoundingClientRect();
    return [event.clientX-box.left,event.clientY-box.top];
  }
  function clearHover(){setHover(null);}
  function zoneAt(x,y) {
    if(model?.tabletop)return null;
    return grabZones(width,height,model).find(z=>x>=z.x&&y>=z.y&&x<z.x+z.w&&y<z.y+z.h);
  }
  function clearZone(){
    clearTimeout(zoneTimer);zoneTimer=null;activeZone=null;
  }
  function trackZone(x,y){
    const zone=zoneAt(x,y),id=zone?.id??null;
    if(activeZone===id)return;
    clearZone();activeZone=id;
    if(!zone)return;
    // Require leaving and re-entering to advance a second time.
    zoneTimer=setTimeout(()=>{
      if(!grabbed||activeZone!==id)return;
      if(zone.kind==='slice')onDragSlice?.(zone.value);
      else onDragLevel?.(zone.value);
      invalidate();
    },460);
  }
  function finishGrab(){
    const held=grabbed;grabbed=null;if(model.tabletop)onTableAim?.(null);dirtyGeometry=true;clearZone();clearHover();invalidate();return held;
  }
  function cancelGrab(){
    if(!grabbed)return false;
    finishGrab();gesture=true;onCancelGrab?.();
    return true;
  }
  function freshPick(x,y){
    if(dirtyGeometry){if(frame!==null)cancelAnimationFrame(frame);draw();}
    return x>=0&&y>=0&&x<width&&y<height?pick(x,y):null;
  }
  function rotate(angle) {
    if(!Number.isFinite(angle))return;
    yaw=(yaw+angle)%TAU;dirtyGeometry=true;clearHover();invalidate();onOrbit?.();
  }
  function pan(dx,dy) {
    if(!Number.isFinite(dx)||!Number.isFinite(dy))return;
    panX+=dx;panY+=dy;dirtyGeometry=true;clearHover();invalidate();
  }
  function zoom(factor,anchorX=width/2,anchorY=height/2) {
    if(!Number.isFinite(factor)||factor<=0)return;
    const next=clamp(magnification*factor,.70,model?.tabletop?8:3.5);
    const ratio=next/magnification;
    pan((anchorX-width/2-panX)*(1-ratio),(anchorY-height/2-panY)*(1-ratio));
    magnification=next;
  }
  function resetCamera(){
    yaw=model?.tabletop?TABLE_YAW:INITIAL_YAW;pitch=model?.tabletop?TABLE_PITCH:INITIAL_PITCH;
    magnification=1;panX=0;panY=0;dirtyGeometry=true;clearHover();invalidate();
  }
  function focusSquare(square){
    if(!model?.tabletop)return;
    if(dirtyGeometry){if(frame!==null)cancelAnimationFrame(frame);draw();}
    const world=lastTableFrame?.worlds.get(square);
    if(!world)return;
    const [x,y]=lastTableFrame.project(world);
    zoom(Math.max(1,2.3/magnification),x,y);
    pan(width/2-x,height/2-y);
  }
  function distance() {
    const [a,b]=[...pointers.values()];
    return Math.hypot(a.x-b.x,a.y-b.y);
  }
  listen('contextmenu',event=>event.preventDefault());
  listen('pointerdown',event=>{
    if(event.button!==0&&event.button!==2)return;
    const [x,y]=at(event);
    canvas.focus({preventScroll:true});
    const source=freshPick(x,y);
    const panning=event.button===2||event.shiftKey;
    pointers.set(event.pointerId,{x,y,startX:x,startY:y,source,panning,attempted:panning,suppressed:false});
    canvas.setPointerCapture(event.pointerId);
    if(pointers.size===2){cancelGrab();pointers.forEach(pointer=>pointer.attempted=true);pinchDistance=distance();gesture=true;clearHover();}
  });
  listen('pointermove',event=>{
    const [x,y]=at(event),p=pointers.get(event.pointerId);
    if(!p){if(event.pointerType!=='touch')setHover(pick(x,y));return;}
    const dx=x-p.x,dy=y-p.y;p.x=x;p.y=y;
    if(pointers.size>=2){
      const current=distance();
      const [a,b]=[...pointers.values()],cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
      // One touch sample moves half the centroid; then pinch around that new point.
      pan(dx/2,dy/2);
      if(current>1&&pinchDistance>1)zoom(current/pinchDistance,cx,cy);
      pinchDistance=current;return;
    }
    if(p.suppressed)return;
    if(Math.hypot(x-p.startX,y-p.startY)>5)gesture=true;
    if(gesture&&p.panning){pan(dx,dy);canvas.style.cursor='grabbing';return;}
    if(gesture&&!p.attempted){
      p.attempted=true;
      const from=p.source,piece=from==null?0:model.board[from];
      if(piece&&onGrab?.(from)===true){
        grabbed={from,piece,x,y,deck:coords(from)[model.axes[2]]};dirtyGeometry=true;settling=null;
        clearHover();invalidate();
      }
    }
    if(grabbed){
      grabbed.x=x;grabbed.y=y;
      const hit=freshPick(x,y);
      if(!model.tabletop)trackZone(x,y);setHover(activeZone?null:hit);
      canvas.style.cursor='grabbing';invalidate();return;
    }
    if(gesture){
      yaw=(yaw-dx*.009)%TAU;pitch=clamp(pitch+dy*.006,model.tabletop?.36:.28,model.tabletop?1.45:1.12);dirtyGeometry=true;
      clearHover();canvas.style.cursor='grabbing';invalidate();onOrbit?.();
    }
  });
  function finishPointer(event,select) {
    if(!pointers.has(event.pointerId))return;
    const [x,y]=at(event),p=pointers.get(event.pointerId);
    const click=select&&!p.panning&&!gesture&&Math.hypot(x-p.startX,y-p.startY)<=5;
    pointers.delete(event.pointerId);
    if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
    if(pointers.size===0){gesture=false;pinchDistance=0;}
    canvas.style.cursor=hovered==null?'grab':'pointer';
    if(grabbed){
      const hoveringExpiredRail=activeZone?.startsWith('slice')&&!zoneAt(x,y)&&Math.abs(p.x-x)+Math.abs(p.y-y)<1;
      const destination=select&&!hoveringExpiredRail&&!zoneAt(x,y)?freshPick(x,y):null;
      const held=finishGrab();
      if(select)onDrop?.(held.from,destination);
      else onCancelGrab?.();
      const landing=model.board[held.from]===held.piece?held.from:destination;
      if(!reducedMotion.matches&&landing!=null&&model.board[landing]){
        settling={square:landing,board:model.board,at:performance.now()};invalidate();
      }
    }else if(click&&!p.suppressed){
      const square=freshPick(x,y);
      if(square!==null){if(event.pointerType==='touch')clearHover();onPick?.(square);}
    }
    if(event.pointerType==='touch'||!select)clearHover();
  }
  listen('pointerup',event=>finishPointer(event,true));
  listen('pointercancel',event=>finishPointer(event,false));
  listen('lostpointercapture',event=>{if(pointers.has(event.pointerId))finishPointer(event,false);});
  listen('pointerleave',()=>{if(!pointers.size)clearHover();});
  listen('wheel',event=>{
    event.preventDefault();
    if(!grabbed)zoom(Math.exp(-event.deltaY*(event.deltaMode===1?.042:.0025)),...at(event));
  },{passive:false});
  listen('keydown',event=>{
    if(grabbed&&event.key==='Escape'){
      event.preventDefault();event.stopImmediatePropagation();
      pointers.forEach(pointer=>pointer.suppressed=true);cancelGrab();
    }
  },{capture:true});
  window.addEventListener('blur',()=>{
    pointers.forEach(pointer=>pointer.suppressed=true);cancelGrab();
  },{signal:events.signal});
  const resize=new ResizeObserver(()=>{dirtyGeometry=true;invalidate();});
  resize.observe(canvas);
  canvas.style.cursor='grab';
  return {
    update(next){
      const newViewMode=Boolean(model?.tabletop)!==Boolean(next.tabletop);
      const navigationChanged=model&&(!next.tabletop&&(model.slice!==next.slice || model.layer!==next.layer) ||
        model.flipped!==next.flipped || model.axes.join()!==next.axes.join());
      const changedPosition=model&&(newViewMode || model.board!==next.board || model.axes.join()!==next.axes.join() || model.flipped!==next.flipped);
      model=next;if(newViewMode)resetCamera();
      if(navigationChanged||changedPosition)dirtyGeometry=true;
      if(grabbed&&changedPosition){pointers.forEach(pointer=>pointer.suppressed=true);cancelGrab();}
      if(navigationChanged||changedPosition)clearHover();invalidate();
    },
    rotate,zoom,pan,focusSquare,cancelGrab,reset:resetCamera,
    destroy(){clearZone();resize.disconnect();events.abort();if(frame!==null)cancelAnimationFrame(frame);}
  };
}
