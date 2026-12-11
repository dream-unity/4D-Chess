import { indexOf } from './engine.js';

// One piece of furniture holds four removable trays. Each tray exposes all
// four levels of one slice, as a shallow two-by-two terrace.
const AXES = 'XYZW';
const BOARD_PITCH = 4.60;
const GROUP_X = 10.00, GROUP_Z = 10.70;
const TRAY_X = 4.76, TRAY_Z = 5.13;
const FIRST_DECK_Y = -.10, DECK_RISE = .34, TRAY_TOP = -.36;
const TABLE_X = 10.18, TABLE_Z = 10.89, TABLE_BOTTOM = -.99;

const limit = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const axisValue = (axis, value) => axis === 0 ? 'ABCD'[value] : String(value + 1);

// Read the near row from left to right, then the far row. Keeping the same
// table geometry on a phone makes a learned position survive a resize.
function place(value, flipped, pitchX, pitchZ) {
  const i = flipped ? 3 - value : value;
  return [((i % 2) - .5) * pitchX, (.5 - Math.floor(i / 2)) * pitchZ];
}

// The engine coordinate remains absolute when the table is flipped. Only the
// two local offsets change. The same mapping serves both table and slice views.
export function deckSquare(axes,level,slice,a,b,flipped) {
  const position=[0,0,0,0];
  position[axes[0]]=a; position[axes[1]]=b;
  position[axes[2]]=level; position[axes[3]]=slice;
  return {square:indexOf(position),x:flipped?1.5-a:a-1.5,z:flipped?b-1.5:1.5-b};
}

export function tableGeometry(width, height, axes, flipped = false) {
  const groups = [], decks = [], step = [0,DECK_RISE,0];
  const upperAxis = axes[3];
  for (let slice=0; slice<4; slice++) {
    const [x,z] = place(slice,flipped,GROUP_X,GROUP_Z);
    const group = {
      slice, center:[x,TRAY_TOP,z], decks:[],
      label:AXES[upperAxis]+axisValue(upperAxis,slice)
    };
    for (let level=0; level<4; level++) {
      const [dx,dz] = place(level,flipped,BOARD_PITCH,BOARD_PITCH);
      const deck = {slice,level,center:[x+dx,FIRST_DECK_Y+level*DECK_RISE,z+dz]};
      group.decks.push(deck);
      decks.push(deck);
    }
    groups.push(group);
  }
  const bounds = {x:TABLE_X,z:TABLE_Z,minY:TABLE_BOTTOM,maxY:FIRST_DECK_Y+3*DECK_RISE+1.15};
  const corners = [];
  for (const x of [-TABLE_X,TABLE_X]) for (const z of [-TABLE_Z,TABLE_Z]) {
    for (const y of [bounds.minY,bounds.maxY]) corners.push([x,y,z]);
  }
  return {decks,groups,step,upperAxis,bounds,corners,fitCenters:corners};
}

function color(dark,light,t) {
  return 'rgb('+dark.map((n,i)=>Math.round(n+(light[i]-n)*t)).join(',')+')';
}

function polygon(ctx, points, fill, stroke, width=.7) {
  ctx.beginPath();
  points.forEach(([x,y],i)=>i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
  ctx.closePath();
  if (fill) { ctx.fillStyle=fill;ctx.fill(); }
  if (stroke) { ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke(); }
}

function stroke(ctx,points,color,width=.8) {
  ctx.beginPath();
  points.forEach(([x,y],i)=>i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
}

function outline(cx,cz,rx,rz,bevel,y) {
  return [[-rx+bevel,-rz],[rx-bevel,-rz],[rx,-rz+bevel],[rx,rz-bevel],
    [rx-bevel,rz],[-rx+bevel,rz],[-rx,rz-bevel],[-rx,-rz+bevel]]
    .map(([x,z])=>[cx+x,y,cz+z]);
}

const MATERIAL = {
  walnut:[[49,33,28],[118,79,52]], brass:[[73,57,36],[195,161,102]],
  lacquer:[[16,36,39],[53,80,76]], edge:[[38,43,39],[107,103,81]]
};

function sideFaces(ctx,project,camera,low,high,material) {
  const faces = [];
  for (let i=0; i<high.length; i++) {
    const k=(i+1)%high.length;
    const dx=high[k][0]-high[i][0], dz=high[k][2]-high[i][2];
    const length=Math.hypot(dx,dz), nx=dz/length, nz=-dx/length;
    if (nx*(camera.eye[0]-high[i][0])+nz*(camera.eye[2]-high[i][2]) < 0) continue;
    const light=.27+.66*Math.max(0,nx*(-.54)+nz*.73);
    const points=[low[i],low[k],high[k],high[i]].map(project);
    faces.push({points,depth:points.reduce((s,v)=>s+v[2],0)/4,fill:color(...MATERIAL[material],light)});
  }
  faces.sort((a,b)=>a.depth-b.depth);
  for (const {points,fill} of faces) polygon(ctx,points,fill,fill,.38);
}

// Draw solid mouldings with mitred corners. Light is fixed in world space,
// so the bevels darken and brighten as the board turns in the hand.
function moulding(ctx,project,camera,cx,cz,layers,top) {
  const rings=layers.map(([x,z,b,y])=>outline(cx,cz,x,z,b,y));
  for (let i=1; i<layers.length; i++) sideFaces(ctx,project,camera,rings[i-1],rings[i],layers[i][4]);
  polygon(ctx,rings.at(-1).map(project),top);
}

function shadow(ctx,project,cx,cz,rx,rz,y,spread) {
  for (const [s,a] of [[1,.04],[.72,.055],[.44,.09],[.2,.15]]) {
    const ring=outline(cx+.08,cz+.06,rx+s*spread,rz+s*spread,.4,y);
    polygon(ctx,ring.map(project),'rgba(2,12,14,'+a+')');
  }
}

function cornerInlays(ctx,project,x,z,rx,rz,y,length,scale) {
  for (const sx of [-1,1]) for (const sz of [-1,1]) {
    const corner=[x+sx*rx,y,z+sz*rz];
    const a=[corner[0]-sx*length,y,corner[2]], b=[corner[0],y,corner[2]-sz*length];
    stroke(ctx,[a,corner,b].map(project),'rgba(204,178,119,.74)',limit(scale*.031,.55,1.05));
    const center=[corner[0]-sx*.13,y+.002,corner[2]-sz*.13];
    const fastener=Array.from({length:8},(_,i)=>{
      const t=i*Math.PI/4;
      return project([center[0]+.054*Math.cos(t),center[1],center[2]+.054*Math.sin(t)]);
    });
    polygon(ctx,fastener,'#c4a66b');
    if (scale>18) stroke(ctx,[[-.028,-.021],[.028,.021]].map(([u,v])=>
      project([center[0]+u,center[1]+.001,center[2]+v])),'#5c5039',.6);
  }
}

// Single-line engraving follows the same strokes at any device resolution.
// The two-character plates only use the four axes and their coordinate values.
const ENGRAVING = {
  X:[[[0,0],[1,1]],[[1,0],[0,1]]],
  Y:[[[0,0],[.5,.51],[1,0]],[[.5,.51],[.5,1]]],
  Z:[[[0,0],[1,0],[0,1],[1,1]]],
  W:[[[0,0],[.17,1],[.49,.45],[.80,1],[1,0]]],
  A:[[[0,1],[.50,0],[1,1]],[[.21,.64],[.79,.64]]],
  B:[[[0,1],[0,0],[.69,0],[.94,.14],[.94,.36],[.70,.5],[0,.5]],
    [[.70,.50],[1,.65],[1,.84],[.74,1],[0,1]]],
  C:[[[1,.15],[.75,0],[.24,0],[0,.22],[0,.78],[.24,1],[.75,1],[1,.85]]],
  D:[[[0,0],[.55,0],[.85,.16],[1,.36],[1,.64],[.85,.84],[.55,1],[0,1],[0,0]]],
  1:[[[.12,.25],[.57,0],[.57,1]],[[.17,1],[.97,1]]],
  2:[[[.03,.19],[.26,0],[.73,0],[.97,.18],[.97,.34],[0,1],[1,1]]],
  3:[[[.05,.10],[.24,0],[.76,0],[.99,.17],[.94,.36],[.66,.50],[.31,.50]],
    [[.66,.5],[.97,.63],[1,.82],[.78,1],[.23,1],[0,.87]]],
  4:[[[.76,1],[.76,0],[0,.7],[1,.7]]]
};

function engrave(ctx,label,center,size) {
  const width=size*.63, gap=size*.33;
  const start=center[0]-(label.length*width+(label.length-1)*gap)/2;
  [...label].forEach((letter,i)=>{
    const x=start+i*(width+gap);
    for (const path of ENGRAVING[letter]) {
      stroke(ctx,path.map(([u,v])=>[x+u*width,center[1]+(v-.5)*size]),'#f5dfaa',limit(size*.14,1.12,1.55));
    }
  });
}

function trayPlate(ctx,project,camera,group,scale) {
  const [x,y,z]=group.center;
  const crossesZ=Math.abs(camera.forward[2])>=Math.abs(camera.forward[0]);
  const side=Math.sign(camera.forward[crossesZ ? 2 : 0]) || 1;
  // Keep the brass maker's plate on the camera-facing lip. Its engraved
  // coordinate stays upright at every camera angle.
  const read=(u,v,raise=0)=>crossesZ ? [x+u,y+.026+raise,z+side*(TRAY_Z-.30+v)] :
    [x+side*(TRAY_X-.23+v),y+.026+raise,z+u];
  const label=project(read(0,0,.017));
  const plate=[[-1.04,-.17],[-.96,-.25],[.96,-.25],[1.04,-.17],[1.04,.17],[.96,.25],[-.96,.25],[-1.04,.17]];
  const corners=plate.map(([u,v])=>project(read(u,v)));
  const size=limit(scale*.35,9,13);
  // The plate stays on the rail as the camera turns. Give its face a minimum
  // optical height so the engraved characters survive a phone-sized fit.
  const extent=axis=>Math.max(...corners.map(p=>p[axis]))-Math.min(...corners.map(p=>p[axis]));
  const widen=Math.max(1,(2.25*size+4)/Math.max(1,extent(0)));
  const deepen=Math.max(1,(size+4)/Math.max(1,extent(1)));
  const face=(sx,sy)=>corners.map(([u,v])=>[label[0]+(u-label[0])*widen*sx,label[1]+(v-label[1])*deepen*sy]);
  polygon(ctx,face(1,1),'#a48d60','#ccb782',.75);
  polygon(ctx,face(.95,.84),'#193232');
  engrave(ctx,group.label,label,size);
}

function tray(ctx,project,camera,group,scale) {
  const [x,,z]=group.center;
  shadow(ctx,project,x,z,TRAY_X,TRAY_Z,-.568,.2);
  moulding(ctx,project,camera,x,z,[
    [TRAY_X-.08,TRAY_Z-.08,.23,-.55],
    [TRAY_X,TRAY_Z,.26,-.505,'walnut'],
    [TRAY_X,TRAY_Z,.26,-.477,'brass'],
    [TRAY_X,TRAY_Z,.26,TRAY_TOP-.045,'lacquer'],
    [TRAY_X-.045,TRAY_Z-.045,.23,TRAY_TOP,'edge']
  ],'#264342');
  polygon(ctx,outline(x,z,TRAY_X-.15,TRAY_Z-.15,.18,TRAY_TOP+.002).map(project),null,'#637169',.7);
  for (const deck of group.decks) {
    const [dx,dy,dz]=deck.center, top=dy-.19;
    // An additional walnut spacer raises each successive level. A dark
    // joint between spacers makes their thickness legible at a grazing angle.
    const layers=[[2.035,2.035,.15,TRAY_TOP+.003],[2.015,2.015,.13,FIRST_DECK_Y-.205,'edge']];
    for (let i=0; i<deck.level; i++) {
      const ledge=FIRST_DECK_Y-.205+(i+1)*DECK_RISE;
      layers.push([1.993,1.993,.11,ledge-.042,'walnut'],[2.015,2.015,.13,ledge,'lacquer']);
    }
    layers.push([2.015,2.015,.13,top,'brass']);
    moulding(ctx,project,camera,dx,dz,layers,'#354a45');
  }
  cornerInlays(ctx,project,x,z,TRAY_X-.22,TRAY_Z-.23,TRAY_TOP+.003,.40,scale);
  trayPlate(ctx,project,camera,group,scale);
}

export function drawTableFoundation(ctx,project,geometry,camera,scale) {
  ctx.save();
  ctx.lineCap='round';ctx.lineJoin='round';
  shadow(ctx,project,0,0,TABLE_X,TABLE_Z,TABLE_BOTTOM-.035,.68);
  // The four trays share a single framed walnut base. A narrow brass stringer
  // sits between the walnut and the dark lacquer playing surface.
  moulding(ctx,project,camera,0,0,[
    [TABLE_X-.26,TABLE_Z-.26,.48,TABLE_BOTTOM],
    [TABLE_X-.05,TABLE_Z-.05,.51,-.91,'walnut'],
    [TABLE_X,TABLE_Z,.53,-.86,'walnut'],
    [TABLE_X,TABLE_Z,.53,-.72,'walnut'],
    [TABLE_X,TABLE_Z,.53,-.695,'brass'],
    [TABLE_X,TABLE_Z,.53,-.645,'lacquer'],
    [TABLE_X-.10,TABLE_Z-.10,.46,-.575,'edge']
  ],'#223533');
  polygon(ctx,outline(0,0,TABLE_X-.19,TABLE_Z-.19,.38,-.573).map(project),null,'#756d51',.8);
  cornerInlays(ctx,project,0,0,TABLE_X-.24,TABLE_Z-.24,-.571,.77,scale);
  const depth=({center:[x,y,z]})=>x*camera.forward[0]+y*camera.forward[1]+z*camera.forward[2];
  for (const group of geometry.groups.slice().sort((a,b)=>depth(a)-depth(b))) {
    tray(ctx,project,camera,group,scale);
  }
  ctx.restore();
}
