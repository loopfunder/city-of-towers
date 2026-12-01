// The survey counts visible-scale geometry. Dimensions here are full spans in
// the solid's own axes, independent of its turn in plan.
import { canonicalPrimitive } from './fingerprint.mjs';

function spans({shape, size: [a,b,c]}) {
  if (shape === 'sphere') return [2*a,2*a,2*a];
  if (shape === 'cone') return [2*a,b,2*a];
  if (shape === 'cylinder') return [2*Math.max(a,b),c,2*Math.max(a,b)];
  return [a,b,c];
}

// Conservative containment: enclose the part in its local bounding box,
// project that box into the enclosing masonry and require strict interior.
function insideBox(part, box) {
  if (box.shape !== 'box') return false;
  const [w,h,d] = spans(part);
  const [x,y,z] = part.position;
  const [bx,by,bz] = box.position;
  if (y <= by || y+h >= by+box.size[1]) return false;
  const turn = (box.rotation_y ?? 0)*Math.PI/180;
  const relative = (part.rotation_y ?? 0)*Math.PI/180-turn;
  const cos = Math.abs(Math.cos(relative)), sin = Math.abs(Math.sin(relative));
  const dx = (x-bx)*Math.cos(turn)-(z-bz)*Math.sin(turn);
  const dz = (x-bx)*Math.sin(turn)+(z-bz)*Math.cos(turn);
  return 2*Math.abs(dx)+w*cos+d*sin < box.size[0] && 2*Math.abs(dz)+w*sin+d*cos < box.size[2];
}

function dimensions(p) {
  const [a,b,c] = p.size;
  return p.shape === 'box' ? [Math.min(a,c),b,Math.max(a,c)] : p.size;
}
function median(values) {
  const sorted = values.sort((a,b)=>a-b);
  return sorted.length ? sorted[Math.floor((sorted.length-1)/2)] : 0;
}

export function survey(primitives) {
  const unique = [...new Map(primitives.map(p=>[canonicalPrimitive(p),p])).values()];
  const substantial = unique.filter(p=>{
    const sizes = spans(p).sort((a,b)=>b-a);
    return sizes[0]>=1 && sizes[1]>=0.5 && !unique.some(box=>insideBox(p,box));
  });
  const forms = new Set(), levels = new Set(), sites = new Set();
  const profiles = substantial.map(p=>{
    const [x,y,z] = p.position;
    const dims = dimensions(p);
    forms.add(p.shape+'|'+dims.map(Math.round).join(','));
    levels.add(Math.round(y/2));
    sites.add([Math.round(x/2),Math.round(z/2)].join(','));
    // This plan signature survives translation, arbitrary turns and reflection.
    const radius = median(substantial.map(({position:[px,,pz]})=>Math.hypot(px-x,pz-z)));
    return {shape:p.shape, dims, y, radius};
  });
  return {
    measures:{ parts:substantial.length, forms:forms.size, levels:levels.size, sites:sites.size },
    profiles,
    scale:median(profiles.map(p=>Math.max(...p.dims))) || 1,
    keys:new Set(substantial.map(canonicalPrimitive)),
  };
}

// Maximum one-to-one correspondence within dimensional tolerances. Matching
// operates on at most 64 vertices per side. An augmenting path reroutes an
// earlier match so the result cannot depend on submission order.
function correspond(a,b,scale) {
  const similar = (x,y) => Math.abs(x*scale-y) <= 0.55+0.12*Math.max(x*scale,y);
  const edges = a.map(p=>b.flatMap((q,i)=>
    p.shape===q.shape && similar(p.y,q.y) && similar(p.radius,q.radius) &&
    p.dims.every((n,k)=>similar(n,q.dims[k])) ? [i] : []));
  const owner = Array(b.length).fill(-1);
  function match(i,seen) {
    for (const j of edges[i]) {
      if (seen.has(j)) continue;
      seen.add(j);
      if (owner[j]===-1 || match(owner[j],seen)) {
        owner[j]=i;
        return true;
      }
    }
    return false;
  }
  return a.reduce((n,_,i)=>n+Number(match(i,new Set())),0);
}

export function structuralDistance(a,b) {
  const count = Math.max(a.profiles.length,b.profiles.length);
  if (!count) return 0;
  // Work in the larger median scale so a pair has the same tolerance in
  // either order. Raw comparison also catches edits to the median part.
  if (a.scale>b.scale) [a,b]=[b,a];
  const common = [...a.keys].filter(key=>b.keys.has(key)).length;
  let matched = Math.max(common,correspond(a.profiles,b.profiles,1));
  if (a.scale!==b.scale) matched = Math.max(matched,correspond(a.profiles,b.profiles,b.scale/a.scale));
  return 100*(count-matched)/count;
}
