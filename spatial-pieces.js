// Model units are squares of the board. All pieces stand on y = 0.
// The same vertex objects are shared by neighbouring facets and both armies.
const TAU = Math.PI * 2;
const BODY = 'body', TRIM = 'trim', DARK = 'dark';

function face(points, material = BODY) {
  return {points, material};
}

function ring(radius, height, segments, offset = 0) {
  return Array.from({length:segments}, (_, i) => {
    const angle = offset + TAU * i / segments;
    return [radius * Math.cos(angle), height, radius * Math.sin(angle)];
  });
}

// A profile row describes its radius, height and the material of the shoulder
// below it. A radius of zero closes a tip with triangles.
function lathe(profile, segments = 16) {
  const faces = [];
  const rings = profile.map(([r, y]) => r ? ring(r, y, segments) : [[0, y, 0]]);
  if (rings[0].length > 1) faces.push(face(rings[0], DARK));
  for (let j = 1; j < rings.length; j++) {
    const lower = rings[j-1], upper = rings[j], material = profile[j][2] ?? BODY;
    for (let i = 0; i < segments; i++) {
      const k = (i + 1) % segments;
      if (upper.length === 1) faces.push(face([lower[i], upper[0], lower[k]], material));
      else if (lower.length === 1) faces.push(face([lower[0], upper[i], upper[k]], material));
      else faces.push(face([lower[i], upper[i], upper[k], lower[k]], material));
    }
  }
  if (rings.at(-1).length > 1) faces.push(face(rings.at(-1).slice().reverse()));
  return faces;
}

function foot(r) {
  return [[r * .89, 0], [r, .022], [r, .067], [r * .96, .079, TRIM],
    [r * .82, .11], [r * .82, .132], [r * .88, .145], [r * .84, .165]];
}

function pawn() {
  return lathe([...foot(.229), [.137,.21], [.084,.34], [.081,.392],
    [.129,.414], [.131,.438], [.085,.453], [.073,.48],
    [.116,.501], [.143,.542], [.152,.585], [.14,.634], [.111,.674], [.062,.705], [0,.717]]);
}

// Form a solid from a side silhouette with softened, faceted edges. The
// individual bevels make the muzzle, mane and cross visible at oblique angles.
function relief(outline, depth, center, bevel, material = BODY) {
  let contour = outline.slice();
  const area = contour.reduce((sum, p, i) => {
    const q = contour[(i + 1) % contour.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0);
  if (area < 0) contour.reverse();
  const edge = side => contour.map(([x,y]) => [x, y, side * depth(x,y) * .72]);
  const outer = side => contour.map(([x,y]) => [
    center[0] + (x - center[0]) * bevel,
    center[1] + (y - center[1]) * bevel,
    side * depth(x,y)
  ]);
  const back = outer(-1), rearEdge = edge(-1), frontEdge = edge(1), front = outer(1);
  const faces = [face(back.slice().reverse(), material), face(front, material)];
  const rows = [back, rearEdge, frontEdge, front];
  for (let j = 1; j < rows.length; j++) {
    const lo = rows[j - 1], hi = rows[j];
    for (let i = 0; i < lo.length; i++) {
      const k = (i + 1) % lo.length;
      faces.push(face([lo[i], lo[k], hi[k], hi[i]], material));
    }
  }
  return faces;
}

function diamond(cx, cy, cz, rx, ry, rz, material) {
  const belt = [[cx+rx,cy,cz],[cx,cy,cz+rz],[cx-rx,cy,cz],[cx,cy,cz-rz]];
  const top = [cx,cy+ry,cz], bottom = [cx,cy-ry,cz];
  return belt.flatMap((v,i) => {
    const w = belt[(i + 1) % 4];
    return [face([v,top,w],material), face([w,bottom,v],material)];
  });
}

function knight() {
  const faces = lathe([...foot(.272), [.175,.205], [.169,.223],
    [.217,.246], [.219,.267,TRIM], [.192,.29]]);
  // A bent crest rises from the haunch, with the muzzle clear of the chest.
  const head = [[-.158,.278],[.164,.278],[.184,.368],[.184,.517],[.161,.665],
    [.117,.778],[.067,.848],[-.017,.872],[-.069,.847],[-.097,.813],
    [-.186,.773],[-.260,.735],[-.276,.693],[-.245,.658],[-.195,.657],
    [-.162,.677],[-.104,.676],[-.075,.701],[-.044,.659],[-.054,.611],
    [-.092,.541],[-.130,.449],[-.159,.365]];
  // A raised cheekbone and a separate run of muscle down the neck shape
  // the side facets. The bridge of the nose tapers toward the muzzle.
  const breadth = [.125,.125,.114,.105,.096,.091,.071,.076,.076,.078,.064,.064,
    .061,.061,.061,.067,.075,.083,.081,.088,.106,.118,.126];
  const ridges = [[0,.311,.137],[.013,.426,.147],[.037,.552,.139],[.040,.676,.119],
    [.012,.815,.105],[-.041,.755,.128],[-.139,.735,.097],[-.231,.697,.070]];
  const ridgeAt = [0,0,1,2,3,4,4,4,5,6,6,7,7,7,6,6,5,5,3,2,1,1,0];
  const sides = [];
  for (const side of [-1,1]) {
    const rim = head.map(([x,y],i) => [x,y,side*breadth[i]*.60]);
    const cheek = head.map(([x,y],i) => [x*.955,.59+(y-.59)*.955,side*breadth[i]*.85]);
    const ridge = ridges.map(([x,y,z])=>[x,y,side*z]);
    const patch = points => face(side>0 ? points : points.reverse());
    for (let i=0; i<head.length; i++) {
      const k=(i+1)%head.length, before=ridgeAt[(i+head.length-1)%head.length], here=ridgeAt[i];
      faces.push(patch([rim[i],rim[k],cheek[k],cheek[i]]));
      faces.push(patch([cheek[i],cheek[k],ridge[here]]));
      if (here!==before) faces.push(patch([cheek[i],ridge[here],ridge[before]]));
    }
    faces.push(patch([ridge[3],ridge[4],ridge[5]]));
    sides.push(rim);
  }
  for (let i=0; i<head.length; i++) {
    const k=(i+1)%head.length;
    faces.push(face([sides[0][i],sides[0][k],sides[1][k],sides[1][i]]));
  }
  for (const side of [-1,1]) {
    // Ears, nostrils and eyes are three-dimensional and read from both sides.
    faces.push(...diamond(.003,.867,side*.060,.048,.096,.023,BODY));
    faces.push(...diamond(-.098,.790,side*.083,.021,.015,.017,DARK));
    faces.push(...diamond(-.241,.711,side*.060,.014,.009,.011,DARK));
  }
  // Short chiselled notches on the rear of the mane silhouette.
  const mane = [[.047,.847,.030],[.104,.798,.035],[.144,.737,.035],[.169,.668,.032],[.182,.591,.025]];
  for (const [x,y,r] of mane) faces.push(...diamond(x,y,0,r,.054,.069,BODY));
  return faces;
}

function clipPolygon(polygon, distance, cuts) {
  const result = [];
  let a = polygon.at(-1), da = distance(a);
  for (const b of polygon) {
    const db = distance(b);
    if ((da < 0) !== (db < 0)) {
      const t = da / (da - db);
      const p = a.map((v,i) => v + t * (b[i] - v));
      result.push(p);
      cuts.push(p);
    }
    if (db >= 0) result.push(b);
    a = b;
    da = db;
  }
  return result;
}

function uniquePoints(points) {
  return [...new Map(points.map(p => [p.map(n => n.toFixed(7)).join(','), p])).values()];
}

function bishop() {
  const faces = lathe([...foot(.255), [.153,.218], [.101,.35], [.088,.477],
    [.107,.51], [.157,.537], [.163,.557,TRIM], [.143,.579], [.101,.59],
    [.13,.618], [.16,.657], [.17,.688]]);
  // Cut a diagonal slot all the way through the mitre. Cap both exposed
  // interior surfaces so the cut remains visible when the camera orbits.
  const slope = .76;
  const crown = [[.17,.688],[.167,.725],[.148,.765],[.111,.819],[.065,.866],[.027,.913]];
  const rings = crown.map(([r,y]) => ring(r,y,16));
  for (let j = 1; j < rings.length; j++) {
    const lo = rings[j-1], hi = rings[j];
    for (const side of [-1,1]) {
      const cuts = [], distance = ([x,y]) => side * (x - slope * (y - .688)) - .014;
      for (let i = 0; i < lo.length; i++) {
        const k = (i+1) % lo.length;
        const points = clipPolygon([lo[i],hi[i],hi[k],lo[k]], distance, cuts);
        if (points.length >= 3) faces.push(face(points));
      }
      const border = uniquePoints(cuts);
      if (border.length >= 3) {
        const mean = axis => border.reduce((sum,p) => sum + p[axis],0) / border.length;
        const y = mean(1), z = mean(2);
        border.sort((p,q) => Math.atan2(p[2]-z,p[1]-y) - Math.atan2(q[2]-z,q[1]-y));
        if (side > 0) border.reverse();
        faces.push(face(border, DARK));
      }
    }
  }
  faces.push(...lathe([[.027,.912],[.041,.928],[.035,.952],[0,.973]], 12));
  return faces;
}

function rook() {
  const faces = lathe([...foot(.274), [.177,.204], [.150,.244], [.146,.515],
    [.161,.54], [.192,.561], [.206,.588,TRIM], [.222,.605], [.229,.674]]);
  // Six individual merlons surround a depressed platform.
  const polar = (r,y,t) => [r*Math.cos(t),y,r*Math.sin(t)];
  for (let i=0; i<6; i++) {
    const start = TAU*i/6 + .12, end = start + .64;
    const wedge = (outer,inner,y) => [polar(outer,y,start),polar(outer,y,(start+end)/2),
      polar(outer,y,end),polar(inner,y,end),polar(inner,y,(start+end)/2),polar(inner,y,start)];
    const lower = wedge(.228,.153,.673), upper = wedge(.239,.158,.812);
    faces.push(face(upper.slice().reverse()));
    for (let j=0; j<lower.length; j++) {
      const k=(j+1)%lower.length;
      faces.push(face([lower[j],upper[j],upper[k],lower[k]]));
    }
  }
  return faces;
}

function queen() {
  const faces = lathe([...foot(.274), [.169,.212], [.119,.336], [.098,.511],
    [.114,.557], [.167,.582], [.172,.604,TRIM], [.142,.628], [.111,.644],
    [.127,.678], [.177,.714], [.181,.737,TRIM], [.166,.751]]);
  // An open coronet with seven points. The inner wall stays visible from above.
  const n = 14, base = ring(.163,.748,n), innerBase = ring(.126,.748,n);
  const outer = [], inner = [];
  for (let i=0; i<n; i++) {
    const peak = i%2===0, angle = TAU*i/n, y = peak ? .918 : .814;
    const r = peak ? .232 : .180, unit = [Math.cos(angle),Math.sin(angle)];
    outer.push([r*unit[0],y,r*unit[1]]);
    inner.push([(r-.026)*unit[0],y,(r-.026)*unit[1]]);
    if (peak) faces.push(...diamond(r*unit[0],y,r*unit[1],.023,.029,.023,TRIM));
  }
  for (let i=0; i<n; i++) {
    const k=(i+1)%n;
    faces.push(face([base[i],outer[i],outer[k],base[k]]));
    faces.push(face([inner[k],inner[i],innerBase[i],innerBase[k]]));
    faces.push(face([outer[i],inner[i],inner[k],outer[k]],TRIM));
  }
  faces.push(...lathe([[.108,.748],[.099,.773],[.067,.811],[.041,.843],[.047,.867],[0,.911]], 12));
  return faces;
}

function king() {
  const faces = lathe([...foot(.286), [.176,.216], [.12,.351], [.107,.523],
    [.130,.57], [.178,.594], [.182,.619,TRIM], [.156,.643], [.119,.656],
    [.136,.69], [.176,.728], [.171,.765], [.135,.803], [.083,.823],
    [.076,.846,TRIM], [.071,.867]]);
  const cross = [[-.034,.86],[.034,.86],[.034,.957],[.113,.953],[.113,1.019],
    [.034,1.015],[.040,1.103],[-.040,1.103],[-.034,1.015],[-.113,1.019],
    [-.113,.953],[-.034,.957]];
  faces.push(...relief(cross, () => .035, [0,.982], .94));
  return faces;
}

const builders = [null,pawn,knight,bishop,rook,queen,king];
const meshes = new Map();

/** Outward-facing facets for a piece, centred on a one-unit square. */
export function pieceMesh(piece) {
  const type = Math.abs(piece);
  if (!builders[type]) return [];
  if (!meshes.has(type)) {
    const vertices = new Map();
    const faces = builders[type]();
    for (const facet of faces) {
      facet.points = facet.points.map(point => {
        const key = point.map(n => n.toFixed(7)).join(',');
        if (!vertices.has(key)) vertices.set(key,point);
        return vertices.get(key);
      });
    }
    meshes.set(type,faces);
  }
  return meshes.get(type);
}
