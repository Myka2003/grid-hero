// Pattern coordinates are independent of both the iframe and backing pixels.
export function grid(canvas, layer) {
  const h = layer.size;
  const w = h * (layer.shape === 'rectangle' || layer.shape === 'ascii' ? layer.aspect : 1);
  const dx = Math.max(3, w + layer.gap), dy = Math.max(3, h + layer.gap);
  return {w, h, dx, dy,
    i0: Math.floor((-w - layer.x) / dx), i1: Math.floor((canvas.width + w - layer.x) / dx),
    j0: Math.floor((-h - layer.y) / dy), j1: Math.floor((canvas.height + h - layer.y) / dy)};
}

function hash(x, y, seed) {
  const n = Math.imul(374761393, x) + Math.imul(668265263, y) + Math.imul(144269, seed);
  const m = Math.imul(1274126177, n ^ (n >>> 13));
  return ((m ^ (m >>> 16)) >>> 0) / 2**32;
}

const clamp = n => Math.max(0, Math.min(1, n));
const lerp = (a, b, t) => a + (b - a) * t;
const soften = t => t * t * (3 - 2 * t);
function noise(x, y, s) {
  const i = Math.floor(x), j = Math.floor(y), u = soften(x - i), v = soften(y - j);
  return lerp(lerp(hash(i,j,s), hash(i+1,j,s),u),lerp(hash(i,j+1,s),hash(i+1,j+1,s),u),v);
}

export function field(l, canvas, seed, x, y, i, j, phase, image) {
  if (l.mode === 'random') return hash(i, j, seed + 19);
  if (l.mode === 'image') {
    if (!image) return 0;
    const a = Math.min(image.width - 1, Math.floor(clamp(x / canvas.width) * image.width));
    const b = Math.min(image.height - 1, Math.floor(clamp(y / canvas.height) * image.height));
    return image.luma[b * image.width + a] / 255;
  }
  const u = x / l.scale + phase, v = y / l.scale + phase * .41;
  const n = noise(u, v, seed);
  switch (l.mode) {
    case 'fractal': return .62*n + .26*noise(2*u,2*v,seed+8) + .12*noise(4*u,4*v,seed+12);
    case 'snakes': return clamp(1 - 6*Math.abs(n + .16*noise(2*u,2*v,seed+9) - .56));
    case 'blobs': return clamp(2.3*(n + .25*noise(2*u,2*v,seed+3) - .41));
    case 'drift': return clamp(.55 + .33*Math.sin(3*v+u+5*n) + .35*(n-.5));
    case 'gradient': return clamp(1.18 - 1.55*y/canvas.height + 1.15*(n-.5));
    default: return n;
  }
}

function contains(zone, u, v, seed) {
  if (zone === 'full') return true;
  const warp = .085 * (noise(u * 7, v * 7, seed) - .5);
  u += warp;
  v += warp;
  const ellipse = (cx, cy, a, b) => ((u-cx)/a)**2 + ((v-cy)/b)**2 < 1;
  switch (zone) {
    case 'upper-island': return ellipse(.43,.20,.41,.22);
    case 'lower-island': return ellipse(.51,.71,.39,.19);
    case 'orbit': return ellipse(.51,.48,.42,.34);
    case 'diagonal': return Math.abs(v - (.19+.65*u+.10*Math.sin(8*u))) < .06+.1*Math.sin(3*u)**2;
    case 'crosscurrent': return Math.abs(v - (.64-.28*u+.11*Math.sin(9*u))) < .10;
  }
}

function mark(p, l, x, y, w, h) {
  const a = w / 2, b = h / 2;
  if (l.shape === 'dot') {
    p.moveTo(x + a, y);
    p.arc(x, y, a, 0, 2*Math.PI);
  } else if (l.shape === 'triangle') {
    p.moveTo(x,y-b); p.lineTo(x+a,y+b); p.lineTo(x-a,y+b); p.closePath();
  } else if (l.shape === 'rectangle') {
    if (l.rounding) p.roundRect(x-a,y-b,w,h,Math.min(w,h)*l.rounding/200);
    else p.rect(x-a,y-b,w,h);
  } else {
    // Repeat the same rounded arm four times around the centre.
    const transform = (u,v,k) => {
      const coords = [[u,v],[-v,u],[-u,-v],[v,-u]][k];
      return [x + a*coords[0], y + b*coords[1]];
    };
    p.moveTo(...transform(-.12,-.90,0));
    for (let k=0; k<4; k++) {
      p.quadraticCurveTo(...transform(0,-1.09,k), ...transform(.12,-.90,k));
      p.quadraticCurveTo(...transform(.19,-.20,k), ...transform(.90,-.12,k));
    }
    p.closePath();
  }
}

export function viewport(canvas, width, height) {
  const ratio = canvas.fit === 'cover' ? Math.max : Math.min;
  const zoom = ratio(width / canvas.width, height / canvas.height);
  return {zoom, x:(width - canvas.width * zoom) * canvas.anchorX, y:(height - canvas.height * zoom) * canvas.anchorY};
}

// Bound the total storage across the main canvas and all layer buffers.
export function backingSize(width, height, maxDpr, surfaces) {
  const pixels = Math.min(4_000_000, 12_000_000 / surfaces);
  const scale = Math.min(maxDpr, Math.sqrt(pixels / (width * height)), 4096 / Math.max(width, height));
  return {width:Math.max(1, Math.floor(width * scale)), height:Math.max(1, Math.floor(height * scale))};
}

export function makeSchedule(fps) {
  const interval = 1000 / fps;
  let previous = null, next;
  return {
    reset() { previous = null; },
    step(now) {
      if (previous === null) { previous = now; next = now + interval; return 0; }
      if (now + .001 < next) return null;
      next += (1 + Math.floor((now + .001 - next) / interval)) * interval;
      const seconds = (now - previous) / 1000;
      previous = now;
      return seconds;
    },
  };
}

export function animated(l) {
  return l.visible && l.speed !== 0 && l.opacity > 0 && l.density > 0
    && (l.cut > 0 || l.range > 0) && l.mode !== 'random' && l.mode !== 'image';
}

export function renderLayer(ctx, scene, l, view, phase, pointer, image) {
  const c = scene.canvas;
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  if (!l.density || !l.opacity || (l.mode === 'image' && !image)) return;
  ctx.save();
  ctx.setTransform(view.zoom,0,0,view.zoom,view.x,view.y);
  ctx.beginPath();
  ctx.rect(0,0,c.width,c.height);
  ctx.clip();
  const {w,h,dx,dy,i0,i1,j0,j1} = grid(c,l);
  const s = scene.seed + l.salt;
  const glyph = l.shape === 'ascii' || l.shape === 'binary';
  const chars = glyph ? Array.from(l.shape === 'binary' ? '01' : l.chars) : [];
  const density = l.density/100, cut = l.cut/100;
  const weight = l.width || (l.hollow ? 1 : 0);
  const strength = pointer && l.mouse ? l.mouseStrength / 100 : 0;
  const radius = Math.min(c.width,c.height) * scene.interaction.radius;
  function boost(x,y) {
    if (!strength) return 0;
    const d = Math.hypot(x - pointer.x, y - pointer.y);
    return d >= radius ? 0 : strength * (1 - d / radius)**2;
  }
  ctx.lineWidth = weight || 1;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = l.stroke;
  ctx.fillStyle = l.fill;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const batches = [], texts = [];
  let path = new Path2D(), count = 0, fontSize;
  function paintGlyph(text, x, y, h, w, method) {
    if (fontSize !== h) { fontSize = h; ctx.font = `bold ${h}px monospace`; }
    if (method) ctx[method](text,x,y,w);
    else {
      if (weight) ctx.strokeText(text,x,y,w);
      if (!l.hollow) ctx.fillText(text,x,y,w);
    }
  }
  function add(x,y,i,j,threshold) {
    const f = field(l,c,s,x,y,i,j,phase,image);
    if (f < threshold) return;
    const size = 1 - (1-f)*l.range/100;
    if (h*size < .35) return;
    if (glyph) {
      const args = [chars[Math.floor(hash(i,j,s+34)*chars.length)],x,y,Math.max(1,Math.round(h*size)),w*size];
      if (l.union) texts.push(args);
      else paintGlyph(...args);
      return;
    }
    mark(path,l,x,y,w*size,h*size);
    if (weight && !l.union) {
      ctx.stroke(path);
      if (!l.hollow) ctx.fill(path);
      path = new Path2D();
    } else if (++count % 400 === 0) {
      batches.push(path);
      path = new Path2D();
    }
  }
  // Cull marks that cannot enter the visible portion of a cropped artboard.
  const xa = Math.max(0,-view.x / view.zoom), ya = Math.max(0,-view.y / view.zoom);
  const xb = Math.min(c.width,(ctx.canvas.width-view.x)/view.zoom);
  const yb = Math.min(c.height,(ctx.canvas.height-view.y)/view.zoom);
  const pad = weight + 1;
  const lo = (a,p,offset,step) => Math.floor((a-p-offset)/step);
  const hi = (a,p,offset,step) => Math.floor((a+p-offset)/step);
  for (let j=Math.max(j0,lo(ya,h+pad,l.y,dy)); j<=Math.min(j1,hi(yb,h+pad,l.y,dy)); j++) {
    const y = j*dy + l.y;
    for (let i=Math.max(i0,lo(xa,w+pad,l.x,dx)); i<=Math.min(i1,hi(xb,w+pad,l.x,dx)); i++) {
      const x = i*dx + l.x, b = boost(x,y);
      const inside = contains(l.zone,x/c.width,y/c.height,s);
      if (!inside && !b) continue;
      if (hash(i,j,s+1) >= (density+(1-density)*b) * (inside ? 1 : b)) continue;
      add(x,y,i,j,l.mode === 'image' ? cut : cut*(1-.65*b));
    }
  }
  if (strength && cut < 1 && scene.interaction.extraMarks) {
    const x0=l.x+dx/2, y0=l.y+dy/2, chance=density*density*(1-cut);
    const minX=Math.max(xa,pointer.x-radius), maxX=Math.min(xb,pointer.x+radius);
    const minY=Math.max(ya,pointer.y-radius), maxY=Math.min(yb,pointer.y+radius);
    for(let j=Math.ceil((minY-y0)/dy);j<=(maxY-y0)/dy;j++) {
      for(let i=Math.ceil((minX-x0)/dx);i<=(maxX-x0)/dx;i++) {
        const x=i*dx+x0, y=j*dy+y0;
        if(hash(i,j,s+59)<chance*boost(x,y)) add(x,y,i+6187,j+4051,cut);
      }
    }
  }
  batches.push(path);
  const pass = op => {
    for (const p of batches) ctx[op](p);
    for (const args of texts) paintGlyph(...args, op+'Text');
  };
  if (l.union && weight) {
    pass('stroke');
    if (l.hollow) ctx.globalCompositeOperation = 'destination-out';
    pass('fill');
  } else if (!l.hollow) pass('fill');
  ctx.restore();
}
