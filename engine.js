// A recipe is a JSON program. The rasterizer only needs the program, never a DOM.
const TexForge = (() => {
  'use strict';

  const { abs, min, max, floor, round, sqrt, sin, cos, atan2, hypot, PI } = Math;
  const version = 2;
  const mod = (v, n) => ((v % n) + n) % n;
  const clamp = v => min(1, max(0, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);

  function hash(n) {
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return (n ^ (n >>> 16)) >>> 0;
  }

  function random(seed) {
    return () => hash(seed = (seed + 0x9e3779b9) >>> 0) / 4294967296;
  }

  // Each ramp goes from deep occlusion through midtones to worn highlights.
  // Earth and oxides share brown-black shadows. Only bare metal and the
  // smallest light sources can reach the top of the brightness range.
  const ramps = {
    brick:  '0c0908 201511 39241d 59372b 7c5040 986c56 b89577',
    clay:   '0a0806 1f1712 3b2c21 594132 735842 94765a b79b7b',
    basalt: '070706 151411 242321 393733 545149 756e62 9a9080',
    tomb:   '0a0806 1c1814 342d25 4a4034 6d604e 978670 b3a38c',
    slate:  '060607 121214 232428 37393c 505357 737677 979992',
    moss:   '090906 14160d 222718 323820 515432 747246 999269',
    bronze: '0b0907 1f1710 3a291c 5d432c 876744 b39163 dfca9b',
    rust:   '0b0806 221610 3b2217 5d3320 7d4e31 a6744d c49b6b',
    iron:   '040404 10100f 21201d 373733 5c5a52 8c897e d1ccba',
    alloy:  '050505 101112 1e2122 373b3b 646969 9c9f9b e2e1d4',
    olive:  '060604 14150f 24261b 393a2a 59573e 817b58 b1a880',
    bone:   '080604 231911 473724 6d593f 968364 b9ac8e e1d6bc',
    blood:  '090404 1e0907 370e09 56190f 792b1b 9b5032 b97859',
    flesh:  '0c0604 23100d 431d15 64291d 873f2b ab694b ce9b73',
    gold:   '0f0c06 291d0d 493514 77541e a88035 c69e51 d9c083',
    fire:   '110704 331008 68200c 9f3411 d85816 f09836 ffdb83',
    red:    '0f0503 2e0804 5b0c05 8f1708 c02a0b e4521d ffaa55',
    toxic:  '050904 111b0b 203616 345522 547b2a 88b63b cfee76',
    ice:    '040608 0a121b 14283c 224266 37679e 5e9dd7 c5e7ff',
    aqua:   '040808 0a1414 172b2b 24494b 367271 64ac9e c5ecd1',
    void:   '070608 14131a 292532 423b51 645879 92829d c8bed2',
    pearl:  '090906 201e17 413e31 696454 9a917d d3c8ab fff6d8',
    oak:    '0b0704 20160c 3c2815 5c3e23 805e38 a48358 c7aa7c',
    walnut: '090603 1a1009 311b0e 502c17 703f21 8f6039 b3885b',
    cedar:  '0a0503 1e0e08 39190f 572415 7b3920 9d5730 c48655',
    pine:   '090805 211a12 3f3120 5e4b32 886d4b b1996f dcc99c',
    wine:   '0b0606 200c0b 391311 561e1b 772f27 984c38 b57c5a',
    forest: '050907 0d1914 182c21 2b4131 435941 647558 91a17b',
    linen:  '0c0907 2a231c 493e30 695d48 8e7f62 b3a588 d5c7ad',
    shale:  '060606 171513 282725 403d38 5a564e 79766d a4a096',
    umber:  '0b0806 1e1610 36271c 533b2a 72523b 997252 ba956e',
  };
  function makePalette(colors) {
    const palette = {};
    for (const [name, hex] of Object.entries(colors)) {
      const stops = hex.split(' ').map(s => s.match(/../g).map(v => parseInt(v, 16)));
      palette[name] = Array.from({length: 19}, (_, k) => {
        const i = min(5, floor(k / 3));
        return stops[i].map((v, j) => round(mix(v, stops[i + 1][j], k / 3 - i)));
      });
    }
    return palette;
  }
  const palette = makePalette(ramps);

  function field(width, height, cols, rows, rng) {
    const grid = Float32Array.from({length: rows * cols}, () => rng() - .5);
    const data = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      const v = y * rows / height, a = floor(v) * cols, b = (a + cols) % grid.length;
      const fy = smooth(v % 1);
      for (let x = 0; x < width; x++) {
        const u = x * cols / width, i = floor(u), j = (i + 1) % cols, fx = smooth(u % 1);
        data[y * width + x] = mix(mix(grid[a+i], grid[a+j], fx), mix(grid[b+i], grid[b+j], fx), fy);
      }
    }
    return data;
  }

  // Depth of a frontal bone relief. Positive heights project from the wall.
  // The back of the jaw sits behind the cheekbones and the teeth.
  function skullDepth(x,y) {
    const dome = (u,v,w,h) => sqrt(max(0,1-((x-u)/w)**2-((y-v)/h)**2));
    const vault = 29*dome(0,-20,36,31);
    const temple = 17*dome(0,-6,33,25);
    const cheek = 21*dome(24,10-.36*(x-24),11,8);
    const face = 24*dome(0,10,23,24);
    const jaw = 13*dome(24-.28*(y-25),25,5.5,17);
    const chin = 21*dome(0,39-.016*x*x,23,12);
    const z = max(vault,temple,cheek,face,jaw,chin);
    if (!z) return 0;
    const ridge = dome(14,-13,16,5);
    const bridge = dome(0,0,5.5,14);
    const hollow = dome(18,19,7,10);
    return z + 3*ridge*ridge + 7*bridge*bridge - 6*hollow*hollow;
  }

  function boneLight(x,y,side,z) {
    // Estimate normals in design units so the light direction survives resizing.
    const dx = side*(skullDepth(x+1,y)-skullDepth(x-1,y))*.5;
    const dy = (skullDepth(x,y+1)-skullDepth(x,y-1))*.5;
    const diffuse = (.72+.41*dx+.57*dy)/hypot(1,dx,dy);
    return (.2+.64*max(0,diffuse))*clamp(.18+z/21);
  }

  function toothLight(position,arch,missing) {
    const gap = abs(mod(position,1)-.5);
    const join = 30+.62*sin(position*4);
    const depth = abs(arch-join)/(arch<join ? 7 : 5);
    if (missing===floor(position) && arch<join) return .06;
    if (depth<.1 || gap>.45) return .11;
    const enamel = 1-4*gap*gap;
    return .38+.42*enamel-.16*depth-.018*position**2;
  }

  function raster(width, height) {
    // Use the short axis as a 128-unit ruler. Round endpoints, not spans,
    // so that adjacent parts always share the same pixel boundary.
    const scale = min(width, height) / 128, W = width / scale, H = height / scale;
    const pixels = new Uint8ClampedArray(width * height * 4);
    const cx = W / 2, cy = H / 2;
    let grain, pits, cloud, dirt, wet, streak, rng;
    let i, g, q, n, d, t, wear;
    // Values such as 68.5 may come from either side of a joint on odd sizes.
    const snap = coord => round(coord * scale + 1e-8);
    function box(x, y, w, h, paint) {
      const right = snap(x + w), bottom = snap(y + h);
      for (let py = snap(y); py < bottom; py++) {
        const row = mod(py, height) * width;
        const v = (py + .5) / scale - y;
        for (let px = snap(x); px < right; px++) {
          i = row + mod(px, width);
          g = grain[i]; q = pits[i]; n = cloud[i]; d = dirt[i]; t = streak[i];
          // Large damp patches and vertical runoff break up the fine grit.
          const stain = max(0,wet[i]*.8-d*.45-t*.56-.12);
          wear = .18*g+.18*q+.24*n+.14*d+.08*t-.41*stain;
          paint((px + .5) / scale - x, v);
        }
      }
    }
    function ink(mat, light, rough = 1) {
      const c = palette[mat][round(18 * clamp(light + rough * wear))];
      const j = 4 * i;
      pixels[j] = c[0]; pixels[j+1] = c[1]; pixels[j+2] = c[2]; pixels[j+3] = 255;
    }
    function shade(a) {
      const j = 4 * i;
      pixels[j] *= a; pixels[j+1] *= a; pixels[j+2] *= a;
    }
    function glow(mat, amount) {
      if (amount <= .01) return;
      const c = palette[mat][7], j = i * 4;
      for (let k = 0; k < 3; k++) pixels[j+k] += c[k] * amount;
    }
    function bolt(x, y, mat = 'iron', r = 2.3) {
      box(x-r-1, y-r-1, r*2+2, r*2+2, (u,v) => {
        const a = u-r-1, b = v-r-1, dist = hypot(a,b);
        if (dist < r + .8) ink(mat, dist > r ? .04 : a+b < -r*.5 ? .89 : a+b > r*.6 ? .15 : .49, .5);
      });
    }
    function plate(x, y, w, h, mat, val = .5, bevel = 2, bolts = false) {
      box(x, y, w, h, (a,b) => {
        const up = min(a,b), down = min(w-a,h-b), edge = min(up,down);
        let l = val + .07*t + .06*n;
        if (edge < .85) l = .04;
        else if (edge < bevel+.8) l += (up < down ? .26 : -.26) + .15*g;
        else if (edge < bevel+2) l -= .08;
        const rust = edge > 1 && d + .4*q + .3*t + .15*g > .41;
        if (edge > bevel+1) {
          l -= .16*clamp(1-edge/8);
          if (t+.45*q+.26*d>.45 && g<.1) l -= .14;
        }
        ink(rust ? 'rust' : mat, l - (rust ? .13 : 0), .72);
      });
      if (bolts) {
        for (const a of w > 17 ? [6,w-6] : [w/2])
          for (const b of h > 17 ? [6,h-6] : [h/2]) bolt(x+a,y+b,mat);
      }
    }

    function masonry({mat, rows, cols, moss, stagger, offset}) {
      const h = H/rows, w = W/cols;
      for (let row = 0; row < rows; row++) {
        const shift = (row % 2 ? stagger : 0) * w + offset;
        let last = 0;
        for (let col = 0; col < cols; col++) {
          const next = col === cols-1 ? W : (col+1)*w + (rng()-.5)*w*.26;
          const bw = next-last, tone = .42 + rng()*.23, chip = rng()*1.6;
          const split = rng() < .26 ? rng()*bw : -100;
          box(shift + last, h*row, bw, h, (a,b) => {
            const u = min(a,bw-a), v = min(b,h-b);
            const bevel = min(u,v,(u+v)*.68-chip) + .9*g + 1.6*q + n;
            const crack = abs(a - split - .32*b - 3*n - 1.8*q);
            let l = tone + .12*n + .09*d - .09*b/h;
            if (bevel < .8) l = .09;
            else if (bevel < 2.35) l += min(a,b) < min(bw-a,h-b) ? .24 : -.25;
            else if (bevel < 3.5) l -= .07;
            if (crack < .6 && b < h*.67 + 6*q) l *= .43;
            if (moss && wet[i] + .6*n + .45*q + .25*g + .24*t > .5 - (bevel < 3 ? .15 : 0))
              ink('moss', .45 + l*.28 + .35*g);
            else ink(mat, l, 1.15);
          });
          last = next;
        }
      }
    }

    function panels({mat, rows, cols, inset}) {
      const w = W/cols, h = H/rows;
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
        const x = col*w, y = row*h;
        plate(x,y,w,h,mat,.38+rng()*.19,3,true);
        if (inset) {
          plate(x+8,y+6,w-16,h-12,'iron',.13);
          plate(x+10,y+8,w-20,h-16,mat,.31+rng()*.12,2);
        }
      }
    }

    function rail({y, h, mat, stripe, lamps}) {
      box(0,y-3,W,h+9,(_,b) => shade(b < 3 ? .78 : .33 + .67*clamp((b-h-3)/6)));
      plate(0,y,W,h,mat,.52,2,true);
      if (stripe) box(0,y+3,W,h-6,(a,b) => {
        const black = (a+b) * round(W/22) / W % 1 < .49;
        ink(black ? 'iron' : 'gold', (black ? .16 : .72) - .22*b/h + .16*g);
        if (q + t*.5 + g*.3 > .48) ink('rust',.29);
      });
      if (lamps) {
        const count = round(W/32);
        for (let j=0; j<count; j++) {
          const x = (j+.5)*W/count;
          plate(x-9,y+h/2-4,18,8,'iron',.08,1);
          box(x-13,y+h/2-7,26,14,(a,b) => {
            const dx = abs(a-13), dy = abs(b-7);
            if (dx<6 && dy<2) ink(lamps,.94-.16*dy,.28);
            glow(lamps,.46*clamp(1-hypot(dx*.6,dy)/7));
          });
        }
      }
    }

    function arch({radius:r, mat, energy, bars, ribs, top, base, pointed, center=cx}) {
      const mid = top + r, thickness = 10;
      box(0,0,W,H,(x,y) => {
        const dx = x-center, ax = abs(dx), rise = max(0,mid-y);
        const bend = pointed ? r*.38 : 0;
        const curve = hypot(ax+bend,rise*(pointed ? 1.32 : 1)) - bend;
        const dist = max(curve-r,y-base) + .7*q + .4*g;
        if (dist > thickness) {
          if (dist < thickness+6) shade(.45+.55*(dist-thickness)/6);
          return;
        }
        if (dist >= 0) {
          const seg = rise > 0 ? atan2(rise,ax)*14/PI : (y-mid)/16;
          const joint = abs(mod(seg+.5,1)-.5)*16;
          let l = .54 + .13*cos(floor(seg)*17) + (rise-dx)*.002;
          if (joint < .7 || dist > 9.4) l = .09;
          else if (dist < 1.8 || dist > 8 || joint < 1.6) l += .2;
          if (dist < 3) l -= .14;
          ink(mat,l);
          glow(energy,.43*clamp(1-dist/6));
          return;
        }
        // The light behind the grille is noisy, with a hotter lower edge.
        const f = clamp((y-top)/(base-top));
        const heat = .1+.52*f*f+.22*n+.34*d+.12*t+.08*q;
        ink(energy, heat - .39*clamp(1+dist/8),.36);
        const step = r*2/(bars+1);
        const u = mod(dx+r+step/2,step)-step/2;
        const dv = (base-mid+r)/(ribs+1);
        const b = mod(y-base+dv/2,dv)-dv/2;
        if (abs(u)<2.2 || abs(b)<2.1 || dist > -3) {
          const z = abs(u)<2.2 ? u : b;
          ink('iron',dist > -3 ? .08 : z < -1 ? .47 : z > 1 ? .05 : .14,.55);
          if (abs(u)<2.2 && abs(b)<2.1) ink('bronze',u+b < -1 ? .58 : .18);
          else if (abs(z)>1.25) glow(energy,.42*f);
        }
      });
      plate(center-r-15,base,2*r+30,9,mat,.54,2);
      for (const side of [-1,1]) plate(center+side*(r+5)-7,mid-3,14,6,mat,.57,1);
      plate(center-6,top-11,12,15,mat,.63,2);
    }

    function chain({x,mat,phase,links}) {
      const span = H/links;
      box(x-9,0,18,H,(a,y) => {
        const dx = a-9, dy = abs(mod(y+phase,span)-span/2);
        const oval = hypot(dx,max(0,dy-span*.18));
        if (oval<8) shade(.4);
        if (oval>2.1 && oval<5.6)
          ink(mat,.47+.3*sin((oval-2)*1.6)-.2*dx/6,.75);
        if (dy>span*.24 && abs(dx)<2.3) ink(mat,.45-.22*dx,.74);
      });
    }

    function seal({energy,points,phase,radius}) {
      // Distance to the strokes of a star polygon and its concentric rings.
      const step = 2*PI/points;
      const vertices = Array.from({length:points},(_,j) =>
        [cos(j*step+phase)*radius,sin(j*step+phase)*radius]);
      box(cx-59,cy-59,118,118,(a,b) => {
        const x = a-59, y = b-59, r = hypot(x,y);
        const arc = atan2(y,x);
        let dist = min(abs(r-radius-2),abs(r-radius-10)+.9);
        if (cos(arc*points*4)>.7) dist = min(dist,abs(r-radius-6)+.7);
        for (let j=0;j<points;j++) {
          const [u,v] = vertices[j], [s,t] = vertices[(j+2)%points];
          const k = clamp(((x-u)*(s-u)+(y-v)*(t-v))/((s-u)**2+(t-v)**2));
          dist = min(dist,hypot(x-mix(u,s,k),y-mix(v,t,k)));
        }
        dist += .5*q+.4*g;
        if (dist<1.9) ink(energy,.65-.23*dist+.25*t,.65);
        else if (dist<3.2) shade(.22);
        glow(energy,.44*clamp(1-dist/6));
      });
    }

    function mesh({mat,count}) {
      const spacing = W/count, rows = round(H/spacing);
      box(0,0,W,H,(x,y) => {
        const dx = mod(x+spacing/2,spacing)-spacing/2;
        const dy = mod(y+H/rows/2,H/rows)-H/rows/2;
        const z = abs(dx)<2 ? dx : dy;
        if (abs(z)<2) ink(mat,z<-1 ? .68 : z>1 ? .08 : .31,.8);
        else shade(.45+.55*clamp((min(abs(dx),abs(dy))-2)/3));
      });
    }

    function vent({x,y,w,h,mat,slots,energy}) {
      plate(x,y,w,h,mat,.42,3,true);
      plate(x+5,y+5,w-10,h-10,'iron',.06,1);
      box(x+8,y+8,w-16,h-16,(a,b) => {
        const u = b * slots/(h-16) % 1;
        const edge = min(a,w-16-a);
        if (u < .63) ink(mat,(u < .16 ? .73 : .49-.43*u)*clamp(edge/5+.4),.7);
        else if (energy && u > .82) ink(energy,.12+.48*clamp(edge/10)+.28*n,.5);
      });
    }

    function consolePanel({y,mat,energy}) {
      plate(cx-43,y,86,34,mat,.48,3,true);
      plate(cx-35,y+5,70,24,'iron',.08,1);
      // Backlit level meters and a bank of small indicator lamps.
      for (let row=0;row<3;row++) {
        const top = y+9+row*6, level = 2+floor(rng()*6);
        for (let col=0;col<7;col++) {
          box(cx-30+6*col,top,4,4,(_,v) => {
            if (col<level) ink(energy,.96-.1*v,.36);
            else ink('alloy',.3-.05*v,.52);
          });
        }
        for (let col=0;col<2;col++) {
          const lit = rng()>.5;
          box(cx+16+8*col,top,5,4,(_,v) => ink(lit ? 'red' : 'iron',lit ? 1-.11*v : .38-.05*v,.4));
        }
      }
    }

    function monitor({y,mat,energy,mode}) {
      const w=104, h=78, left=cx-w/2;
      plate(left,y,w,h,mat,.5,4,true);
      plate(left+6,y+6,w-12,h-12,'iron',.2,2);
      const angle = rng()*2*PI;
      const contacts = Array.from({length:5},()=>[rng()*32-16,rng()*32-16]);
      const lines = Array.from({length:10},()=>rng()*.8+.2);
      box(left+11,y+11,82,56,(a,b) => {
        const x=a-41, v=b-28, r=hypot(x,v);
        const edge = min(41-abs(x),28-abs(v),62-abs(x)-abs(v));
        if (edge<0) return;
        const grid = mod(x+1,10)<2 || mod(v+1,10)<2;
        let light = grid ? .27 : .15;
        if (mode==='radar') {
          if (r<25) {
            light += .31*clamp(1-mod(atan2(v,x)-angle,2*PI)/1.7);
            if (abs(r-23)<1.3 || abs(r-12)<1 || min(abs(x),abs(v))<1.2) light=.65;
            for (const [u,w] of contacts) if (hypot(x-u,v-w)<2.1) light=1;
          } else if (abs(x)>28 && abs(x)<36 && b%6<3) light=.36+.26*cos(x+b);
        } else if (mode==='scope') {
          const trace = 12*sin(x*.18+angle)+4*sin(x*.48);
          light += .85*clamp(1-abs(v-trace)/5);
          if (abs(v)>21 && a%8<4) light=.65;
        } else {
          const row=floor(b/6);
          const column=floor(a/4);
          const glyph=hash(row*91+column)%7;
          light = a<lines[row]*76 && b%6<3.4 && glyph>1 ? .56+glyph*.056 : .13;
          if (row===8 && column===18) light=1;
        }
        const scan = floor(b/2)%2 ? .88 : 1;
        ink(energy,light*scan*clamp(.38+edge/8)+.12*clamp(1-b/18),.23);
      });
    }

    function fixture({mat,energy,bulbs,cages,horizontal}) {
      const w = horizontal ? H : W, h = horizontal ? W : H;
      const span = 18*bulbs+24, length = min(h-34,186);
      const x0 = (w-span)/2, y0 = (h-length)/2;
      const orient = (x,y,dx,dy) => horizontal ? [y,x,dy,dx] : [x,y,dx,dy];
      plate(...orient(x0-6,y0-5,span+12,length+10),mat,.6,4,true);
      plate(...orient(x0,y0,span,length),'iron',.26,3);
      box(...orient(x0+6,y0+8,span-12,length-16),(a,b) => {
        const u = horizontal ? b : a, v = horizontal ? a : b;
        const along = length-16, end=min(v,along-v);
        const bar = mod(v+3,along/cages);
        const glass = abs(mod(u-6,18)-9);
        const rim = min(u,span-12-u);
        if (bar<6) {
          ink(mat,bar<2 ? .76 : bar<4 ? .41 : .07,.55);
        } else if (rim>6 && glass<6.5) {
          const light = 1.05-.032*glass-.45*clamp(1-end/10);
          ink(energy,light,.24);
        } else {
          ink('iron',.28,.6);
          glow(energy,.92*clamp(rim/7));
        }
      });
    }

    function bulkhead({mat,rows,braces}) {
      const h=H/rows;
      for (let row=0;row<rows;row++) {
        const top=h*row;
        plate(0,top,W,h,mat,.53,3,true);
        box(8,top+8,W-16,h-16,(a,b) => {
          const u=min(a,W-16-a), v=min(b,h-16-b);
          const edge=min(u,v,(u+v-13)*.71);
          if (edge<0) return;
          const face = (a+b<(W+h-32)/2 ? 1 : -1);
          const diagonal=abs(u*(h-16)/(W-16)-v)*.7;
          let light=.36+.14*t;
          if (edge<2) light=.08;
          else if (edge<7) light=.43-face*.22;
          else if (edge<9) light=.12;
          else if (braces && diagonal<9) {
            light = diagonal<5 ? .53 : diagonal<7 ? .74 : .08;
          } else if (!braces && mod(b,12)<4) light=b%12<2 ? .16 : .58;
          ink(mat,light,.81);
        });
        for (const x of [9,W-9]) for (const offset of [22,h-22]) bolt(x,top+offset,mat);
        if (braces) plate(cx-16,top+h/2-10,32,20,'iron',.55,3,true);
      }
    }

    function pipe({x,r,mat,energy,collars,phase}) {
      const span = H/collars;
      box(x-r-5,0,r*2+12,H,(a,y) => {
        const u = (a-r-5)/r, edge = abs(u);
        const band = abs(mod(y+phase+span/2,span)-span/2);
        if (edge>1 && (band>5 || edge>1+2/r)) {
          shade(.32+.68*clamp((edge-1)*r/6)); return;
        }
        const v = sqrt(max(0,1-u*u));
        const spec = .45*clamp(1-abs(u+.39)*4) + .15*clamp(1-abs(u-.77)*9);
        let l = .08+.43*v-.14*u+spec+.12*n-.08*clamp(1-abs(u-.3)*3);
        if (band<5) {
          if (band<3.7) l += band<2 ? -.11 : .22;
          else l = .06;
          ink(mat,l,.66);
        } else if (energy) {
          // Recessed glass in a steel jacket, with a narrow reflected light.
          if (edge>.64 || band<8) ink(mat,l-(band<6 ? .3 : .02),.6);
          else {
            const sheen = clamp(1-abs(u+.32)*8);
            const fluid = .53+.25*n+.27*d+.25*t+.16*q-.34*edge;
            ink(energy,fluid+.29*sheen-.37*clamp(1-(band-8)/8),.42);
            if (sheen>.43) glow(energy,sheen*.43);
          }
        } else ink(mat,l-.32*clamp(1-(band-5)/4),.7);
      });
    }

    function rotor({mat,energy,blades,phase,core}) {
      box(cx-55,cy-55,110,110,(a,b) => {
        const x = a-55, y = b-55, r = hypot(x,y);
        const rad = atan2(y,x)+PI, l = .5-.24*cos(rad-PI*1.25);
        const arc = rad/(2*PI);
        if (r > 51) { shade(.35+.65*(r-51)/4); return; }
        if (r > 38 || r < core) {
          const z = r > 38 ? r-38 : r-core+13;
          const rim = z<1 || z>12 ? .06 : z<3 || z>10 ? 1-l : l;
          ink(mat,rim,.66);
          if (z>4 && z<8 && r>38 && (arc*12)%1>.34) ink(energy,z>5 && z<7 ? .91 : .53,.4);
          if (r<core-8) {
            ink(energy,1.08-.8*r/(core-8)+.24*n,.4);
            glow(energy,.3);
          }
        } else {
          const v = mod(arc*blades+r*.033+phase,1);
          if (v<.24) ink(energy,.19+.6*(1-r/42)+.15*d);
          else ink(mat, (.82-.69*v) * (.81+.31*sin(rad)) + (v<.32 ? .25 : 0),.7);
          glow(energy,.6*clamp(1-(r-core)/10));
        }
      });
      for (let j=0;j<12;j++) bolt(cx+44.5*cos(j*PI/6),cy+44.5*sin(j*PI/6),mat);
    }

    function skull({breadth,orbit,damage,turn}) {
      const size = min(1.28,H/120);
      const w = 46*size, h = 59*size;
      const broken = damage>.58 ? floor(rng()*8)-4 : null;
      const crack = (rng()-.5)*40, slope = rng()-.5;
      const spacing = .16+.045*rng();
      box(cx-w,cy-h,w*2,h*2,(a,b) => {
        const u = (a-w)/(size*breadth), v = (b-h)/size;
        const horizontal = u + turn*1.6 + .55*n + .36*q;
        const side = Math.sign(horizontal), x = abs(horizontal);
        const y = v + turn*u*.09 + .44*n + .35*q;
        const z = skullDepth(x,y);
        if (!z) {
          const shadow = skullDepth(abs(u-3),v-5);
          shade(1-.8*clamp(shadow/9));
          return;
        }

        let light = boneLight(x,y,side,z);

        // Rounded orbital cavities. The upper shelf casts a shadow across the
        // interior while the bottom rim catches a little reflected light.
        const eyeX = (x-16)/11.2, eyeY = (y+2-.8*eyeX)/9.6;
        const socket = hypot(eyeX*(1+.13*eyeY),eyeY)-orbit+.044*q+.065*n;
        if (socket<0) {
          light = .04+.2*clamp(eyeY)*clamp(1+socket*2);
        } else if (socket<.38) {
          const edge = clamp(1-socket/.38);
          light = mix(light,.56+.2*eyeY-.12*side*eyeX,edge);
          light *= .46+.54*clamp(socket*8);
        }

        // Paired nasal openings taper towards the bridge.
        if (y>2 && y<21) {
          const nose = hypot((x-2.1)/(3.3+.15*(y-10)),(y-11)/8);
          if (nose<1.23) light = nose<1 && (x>.7 || y<13) ? .045 : .54-.13*side;
        }

        // The dental arcade curves away from the viewer at the molars.
        const arch = y+.006*x*x-.7*n;
        if (x<18 && arch>23 && arch<35) {
          const position = horizontal*(spacing+.003*x);
          light = toothLight(position,arch,broken);
        }
        // Hairline fracture, joint stains and small pores in weathered bone.
        const split = u-crack-(y+35)*slope-4*n-2*q;
        if (y<-52+32*damage && abs(split)<.69) light *= .48;
        ink('bone',light-.09*damage+.07*d,.56);
      });
    }

    // Periodic Voronoi cells. Keeping the site IDs lets each rock have its own
    // colour and slope, including those that cross the tile boundary.
    function tessellate(cols,rows,warpX,warpY,paint) {
      const sites = Array.from({length: cols*rows}, () => [.15+.7*rng(),.15+.7*rng()]);
      box(0,0,W,H,(a,b) => {
        const x = a*cols/W + warpX();
        const y = b*rows/H + warpY();
        let first = 9, second = 9, id, dx, dy;
        for (let v=floor(y)-1;v<=floor(y)+1;v++) for (let u=floor(x)-1;u<=floor(x)+1;u++) {
          const index = mod(v,rows)*cols+mod(u,cols);
          const p = sites[index];
          const sx=x-u-p[0], sy=y-v-p[1], dist=sx*sx+sy*sy;
          if (dist<first) {
            second=first; first=dist; id=index; dx=sx; dy=sy;
          }
          else if (dist<second) second=dist;
        }
        paint(sqrt(second)-sqrt(first),id,dx,dy);
      });
    }

    function cells({cols,rows,mat,energy,organic}) {
      const warpX = () => .21*n + .11*q + .4*d;
      const warpY = () => .19*t + .11*n + .23*wet[i];
      tessellate(cols,rows,warpX,warpY,f => {
        if (organic) ink(mat,.12+.53*clamp(f*3)+.15*sin(f*22)+.23*t);
        else if (f<.105+.08*q) ink(energy,.8-3.9*f+.39*n+.27*d,.56);
        else {
          ink(mat,.26+.19*d+.17*n+.13*q);
          glow(energy,.62*clamp(1-(f-.12)*5));
        }
      });
    }

    // Sample the height field on a torus, so the edge normals have the same
    // neighbours they would have on an infinitely repeated wall.
    function lightRelief(heights,paint) {
      const stride = max(1,round(scale*1.5));
      box(0,0,W,H,() => {
        const col=i%width, row=floor(i/width);
        const at = (x,y) => heights[mod(row+y,height)*width+mod(col+x,width)];
        const strength = scale/(2*stride);
        const dx = (at(stride,0)-at(-stride,0))*strength;
        const dy = (at(0,stride)-at(0,-stride))*strength;
        const diffuse = (.65+.45*dx+.72*dy)/hypot(1,dx,dy);
        const shadow = clamp((at(-stride,-2*stride)-heights[i])*strength-.55);
        paint(.34*diffuse-.16*shadow);
      });
    }

    function crags({cols,rows,mat,moss,bark}) {
      const heights = new Float32Array(width*height);
      const tones = new Float32Array(width*height);
      const warpX = () => .32*n + .09*q + .54*d + .45*wet[i];
      const warpY = () => .1*q + .26*n - .55*wet[i] + .17*d;
      tessellate(cols,rows,warpX,warpY,(edge,id,x,y) => {
        const slope = sin(43*id)*x + cos(23*id)*y;
        const ridge = clamp(edge*(bark ? 2.6 : 4.2));
        const facet = .5+.5*sin(31*id);
        const detail = bark ? t*2.6+n : n*2.2+d*4+q;
        heights[i] = ridge*(4+4*facet+2*slope)+detail;
        tones[i] = .16+ridge*.17+facet*.14+.09*slope-.15*clamp(1-edge*20);
      });
      lightRelief(heights,light => {
        const covered = moss && wet[i]+.54*n+.37*g+.31*q>.37;
        ink(covered ? 'moss' : mat,tones[i]+light+(covered ? .04 : 0),.7);
      });
    }

    function strata({mat,vein,layers,tilt}) {
      const heights = new Float32Array(width*height);
      const beds = new Float32Array(width*height);
      box(0,0,W,H,(x,y) => {
        const level = y*layers/H + x*tilt/W + wet[i]*1.24 + d*.52 + n*.26 + q*.11;
        const phase = mod(level,1);
        const ledge = min(1,phase*9,(1-phase)*5);
        const fissure = clamp((.1-abs(d+.36*n+.2*q))*10);
        heights[i] = 6*ledge-2.7*fissure + 6*d+2.8*n+q;
        beds[i] = level;
      });
      lightRelief(heights,light => {
        const phase = mod(beds[i],1);
        const band = cos(beds[i]*2*PI)*.08+sin(beds[i]*6*PI)*.035;
        const seam = phase>.12 && phase<.24;
        ink(seam ? vein : mat,.36+light-band+(seam ? .075 : 0),.84);
      });
    }

    // Board-local knots bend the fibres. Use a signed periodic distance along
    // each plank so a knot can straddle the ends of the texture.
    function planks({mat,count,horizontal,nails}) {
      const span = (horizontal ? H : W)/count, length=horizontal ? W : H;
      for (let j=0;j<count;j++) {
        const value=.42+.22*rng(), center=(.28+.44*rng())*span;
        const knot=rng()*length, radius=span*(.12+.1*rng()), rings=1.1+.8*rng();
        const paint = (x,y) => {
          const u = (horizontal ? y : x), v = (horizontal ? x : y);
          const dx = u-center, dy = mod(v-knot+length/2,length)-length/2;
          const r = hypot(dx,dy*.42)/radius;
          const bend = 6*dx/(radius*(1+r*r)) + 2*d + .73*n;
          const phase = (u-bend)*rings+.3*q;
          const grain = .064*sin(phase)+.055*cos(phase*2.1)+.17*cos(phase*.22);
          let l = value + grain*.58 + (horizontal ? q : t)*.27;
          if (r<1.25) l += .17*sin(r*12)-.32*(1-r*.65);
          const edge = min(u,span-u)+.42*q;
          if (edge<.9) l=.045;
          else if (edge<2.6) l += u<span*.5 ? .22 : -.24;
          ink(mat,l,.77);
        };
        if (horizontal) box(0,j*span,length,span,paint);
        else box(j*span,0,span,length,paint);
        if (nails) {
          for (const v of [8,length-8]) {
            const u=(j+.5)*span;
            bolt(horizontal ? v : u,horizontal ? u : v,'iron',1.9);
          }
        }
      }
    }

    function plaster({mat,tone}) {
      box(0,0,W,H,() => {
        const lime = wet[i]+.5*d+.24*n+.13*g;
        const flaked = lime<-.43;
        const lip = abs(lime+.43)<.035;
        ink(flaked ? 'tomb' : mat,tone+.13*d+(lip ? .11 : 0)-(flaked ? .09 : 0),flaked ? 1 : .49);
      });
    }

    function wallpaper({mat,thread,cols,rows,pattern}) {
      box(0,0,W,H,(a,b) => {
        // A mirrored repeat cell, with half-offset flowers at the corners.
        const x = abs(mod(a*cols/W,1)-.5)*2;
        const y = mod(b*rows/H,1)*2-1;
        const dy = abs(y);
        const diamond = abs(x+dy-1);
        let line, fill, trim;
        switch (pattern) {
          case 'lily': {
            const stem = abs(x-.34*sin((y+.7)*PI));
            const leaf = hypot((x-.29+.32*y)*6,(y+.05)*3.6);
            const bud = x*2.1+abs(y+.37);
            fill = leaf<1 || bud<.38 || (x<.065 && dy<.62);
            line = min(stem+(dy>.65 ? 1 : 0),abs(diamond-.09),abs(dy-.29)+x*.16);
            trim = hypot(1-x,1-dy)<.21;
            break;
          }
          case 'ogee': {
            const curve = .5+.43*cos(PI*y);
            line = min(abs(x-curve),abs(x-curve+.18),abs(x+dy-.34));
            trim = hypot(x-.52,dy-.5)<.12;
            fill = hypot(x*2,dy*1.5)<.9 && abs(x-.26*sin(2*PI*dy))<.1;
            break;
          }
          case 'rosette': {
            const r=hypot(x,y), angle=atan2(y,x);
            line = min(abs(r-.48-.12*cos(8*angle)),abs(r-.74),diamond);
            fill = r<.23;
            trim = x+dy>1.82;
            break;
          }
          case 'trellis':
            line = min(diamond,abs(diamond-.21));
            fill = min(x,dy)<.08 && x+dy<.4;
            trim = abs(x-.5)+abs(dy-.5)<.18;
            break;
          case 'stripe':
            line = min(abs(x-.52),abs(x-.73));
            fill = x<.32;
            trim = min(x+dy,2-x-dy)<.22;
            break;
        }
        const faded = wet[i]+.48*n+.31*g<-.46;
        if (!faded && (trim || line<.06)) ink(thread,trim ? .7 : .55,.58);
        else ink(mat,.47+(fill ? .23 : 0)-.11*x+.07*t,.58);
      });
    }

    function timber(mat,value,u) {
      const grain = .044*sin(u*1.3+3*d+n)+.05*cos(.4*u+2*n)+.16*t;
      ink(mat,value+grain,.56);
    }

    function moulding({y,h,mat,inlay}) {
      box(0,y,W,h,(a,b) => {
        const edge = b/h;
        const light = .4+.18*cos(edge*PI*5)-.17*edge;
        if (inlay && abs(b-h*.4)<1.1) ink('bronze',.7,.45);
        else timber(mat,light,b);
      });
    }

    function insetPanel(x,y,w,h,mat,arched) {
      const r = min(w*.5,h*.35);
      box(x,y,w,h,(u,v) => {
        const arch = r-hypot((u-w/2)*2*r/w,max(0,r-v));
        const top = arched && v<r ? arch : v;
        const up = min(u,top), down = min(w-u,h-v);
        const edge = min(up,down);
        if (edge<0) return;
        const bevel = up<down ? 1 : -1;
        let l = .43-.1*v/h;
        if (edge<1.6) l=.08;
        else if (edge<4) l=.53+.23*bevel;
        else if (edge<6) l=.34-.21*bevel;
        else if (edge<8) l=.16;
        else if (edge<11) l=.52+.18*bevel;
        timber(mat,l,u);
      });
    }

    function panelling({y,h,cols,rows,mat,arched}) {
      const w = W/cols;
      // Both grain frequencies complete whole cycles across the continuous rails.
      const period = 20*PI;
      const grainScale = round(W/period)*period/W;
      box(0,y,W,h,(u,v) => timber(mat,.48-.14*v/h,u*grainScale));
      for (let col=0;col<cols;col++) for (let row=0;row<rows;row++) {
        insetPanel(col*w+4,y+row*h/rows+5,w-8,h/rows-10,mat,arched && row===0);
      }
    }

    function door({mat,panes,arched,hinge}) {
      const margin = 14, gap = 12, split = round(H*.58);
      box(0,0,W,H,(x,y) => {
        const edge = min(x,W-x,y,H-y);
        if (edge<margin) {
          const l = edge<2 || edge>11 ? .08 : .46+.2*sin(edge*1.51);
          timber(mat,l,edge);
        } else timber(mat,.52-.11*y/H,x);
      });
      const w = (W-2*margin-gap)/panes;
      for (let j=0;j<panes;j++) {
        const x = margin+gap/2+j*w+3;
        insetPanel(x,margin+7,w-6,split-margin-16,mat,arched);
        insetPanel(x,split+7,w-6,H-split-margin-14,mat,false);
      }
      const lockX = hinge==='left' ? W-margin-8 : margin+8;
      for (const y of [H*.21,H*.76]) {
        const x = hinge==='left' ? margin : W-margin;
        plate(x-4,y-6,8,12,'bronze',.42,1);
      }
      box(lockX-9,split-15,18,32,(u,v) => {
        const x=u-9, y=v-12, r=hypot(x,y);
        if (abs(x)<5 && abs(y-3)<14) ink('bronze',abs(x)>3 ? .64 : .33);
        if (hypot(x,y-10)<2 || (abs(x)<1.2 && y>10 && y<15)) ink('iron',.05);
        if (r<7) ink('bronze',r>5 ? .12 : .98-.093*r-.048*(x+y),.34);
      });
    }

    function eye({energy,slit}) {
      box(cx-57,cy-48,114,96,(a,b) => {
        const x = a-57, y = b-48, r = hypot(x,y);
        const lid = abs(y)+.012*x*x-26+1.7*n+.9*q;
        if (lid>12) return;
        if (lid>0) {
          ink('flesh',.35+.24*sin(lid*.61)-.13*y/30+.24*t);
        } else {
          const ray = atan2(y,x);
          if (r<23) {
            ink(energy,.9-r*.022+.13*sin(58*ray)+.15*sin(37*ray+r*.3),.52);
            if (hypot(x*slit,y)<16) ink('iron',.01,.16);
            if (hypot(x+7,y+9)<3 || hypot(x+3,y+13)<1.4) ink('bone',1,0);
          } else ink('bone',.83-.47*(r-22)/23+.32*t);
          shade(.22+.78*clamp(-lid/8));
        }
      });
    }

    function stencil({num,mat,y}) {
      const digits = ['111101101101111','010110010010111','111001111100111','111001111001111',
        '101101111001001','111100111001111','111100111101111','111001001001001',
        '111101111101111','111101111001111'];
      box(cx-28,y,56,40,(a,b) => {
        const k = floor(b/8)*3 + floor(mod(a,32)/8);
        if (mod(a,32)<24 && digits[a<28 ? floor(num/10) : num%10][k]==='1' &&
            q+.46*g+.54*t < .41 && abs(b-20)>1) ink(mat,.76+.16*t);
      });
    }

    function surface() {
      const noise = (x,y=x) => field(width,height,max(1,round(W/x)),max(1,round(H/y)),rng);
      grain = Float32Array.from({length: width*height}, () => rng()-.5);
      pits = noise(2.4); cloud = noise(8); dirt = noise(23);
      wet = noise(39); streak = noise(3,25);
    }
    const operations = {
      surface, masonry, panels, arch, pipe, vent, rail, rotor, consolePanel, monitor, fixture, bulkhead,
      skull, cells, eye, stencil, seal, mesh, chain,
      crags, strata, planks, plaster, wallpaper, moulding, panelling, door,
    };
    function execute(cmd) {
      rng = random(cmd.seed);
      operations[cmd.op](cmd);
    }
    return {pixels,execute};
  }
  const themes = {
    prison: ['Cinder Keep', 'Ember Vault', 'Iron Crypt'],
    conduit: ['Toxic Flow', 'Sludge Works', 'Acid Line'],
    crypt: ['Soul Ward', 'Hell Idol', 'Demon Seal'],
    turbine: ['Ion Core', 'Flux Reactor', 'Cryo Fan'],
    ruins: ['Moss Ruins', 'Old Rampart', 'Sunken Wall'],
    bunker: ['Blast Door', 'Lockdown', 'Sector Gate'],
    inferno: ['Lava Rift', 'Magma Crust', 'Hellfire'],
    ducts: ['Steam Grid', 'Pipeworks', 'Rust Lines'],
    cathedral: ['Void Chapel', 'Night Vault', 'Dark Abbey'],
    hive: ['Flesh Wall', 'The Watcher', 'Bloodshot'],
    cooling: ['Heat Sink', 'Air Shaft', 'Exhaust'],
    fortress: ['Brickworks', 'Red Bastion', 'Kiln Wall'],
    damask: ['Old Salon', 'Silk Hall', 'Damask'],
    brocade: ['Tapestry', 'Grand Foyer', 'East Wing'],
    plaster: ['Quiet Hall', 'Old Stucco', 'Lime Wash'],
    parlour: ['Oak Study', 'The Library', 'Gallery'],
    manorDoor: ['Manor Door', 'Hall Door', 'West Suite'],
    crags: ['Rock Face', 'Grotto', 'Ravine'],
    strata: ['Fault Line', 'Cliffside', 'Quarry'],
    bark: ['Old Growth', 'Heartwood', 'Deadwood'],
    planks: ['Timber', 'Saw Mill', 'Stockade'],
    terminal: ['Command', 'Data Feed', 'Telemetry'],
    bulkhead: ['Steel Bay', 'Hull Plate', 'Bulkhead'],
    fixture: ['Arc Light', 'Work Lamp', 'Light Bank'],
  };
  const kinds = Object.keys(themes);
  const families = {
    tech: ['terminal','fixture','bulkhead','conduit','turbine','bunker','ducts','cooling'],
    manor: ['damask','manorDoor','plaster','parlour','brocade'],
    nature: ['crags','planks','strata','bark'],
    gothic: ['prison','crypt','inferno','cathedral','ruins','hive','fortress'],
  };

  // Deal one motif from each family in turn. A small family cycles through
  // every motif before drawing a second variation of any of them.
  function makeBatch(seed,{family='all',width,height,shuffle=true}={}) {
    if (family!=='all' && !Object.hasOwn(families,family)) throw new RangeError('Unknown family');
    const rng = random(seed);
    const groups = family==='all' ? Object.values(families) : [families[family]];
    const decks = groups.map(group => {
      const deck = [...group];
      if (shuffle) for (let i=deck.length-1;i>0;i--) {
        const j = floor(rng()*(i+1));
        [deck[i],deck[j]] = [deck[j],deck[i]];
      }
      return deck;
    });
    // Encode the motif in the individual seed so recipe(seed) reproduces it.
    const blocks = floor(2**32/kinds.length);
    return Array.from({length:12},(_,i) => {
      const deck = decks[i%decks.length];
      const kind = deck[floor(i/decks.length)%deck.length];
      const tileSeed = floor(rng()*blocks)*kinds.length+kinds.indexOf(kind);
      return recipe(tileSeed,width,height);
    });
  }

  function recipe(seed, width=64, height=128, kind) {
    if (![width,height].every(n => Number.isInteger(n) && n>=32 && n<=512))
      throw new RangeError('Size must be 32–512 px per side');
    seed >>>= 0;
    const rng = random(seed);
    const pick = list => list[floor(rng()*list.length)];
    const int = (a,b) => floor(a+rng()*(b-a+1));
    kind ??= kinds[seed % kinds.length];
    if (!kinds.includes(kind)) throw new RangeError('Unknown texture kind');
    const scale = min(width,height)/128, w = width/scale, h = height/scale;
    const steps = [];
    const add = (op, args) => steps.push({op, seed: floor(rng()*4294967296), ...args});
    const metal = pick(['iron','alloy','slate','olive']);
    const stone = pick(['basalt','tomb','slate']);
    const energy = pick(['red','fire','toxic','ice','aqua']);
    const wall = (mat, size, moss = false) => {
      const rows = 2*round(h/size/2);
      add('masonry',{mat,rows,cols:round(w/(size*(1.7+rng()*.85))),moss,
        stagger: .38+.24*rng(),offset:int(-18,18)});
    };
    const armor = (mat, cols, rows, inset=true) => add('panels',{mat,cols,rows,inset});
    const rails = (mat, height, stripe=false, lamps=null, gap=0) => {
      for (const y of [gap,h-height-gap]) add('rail',{mat,y,h:height,stripe,lamps});
    };
    const tube = (x,r,mat,energy=null,collars=2,phase=0) => add('pipe',{x,r,mat,energy,collars,phase});
    const sides = (r,mat,light=null) => {
      for (const x of [r+3,w-r-3]) tube(x,r,mat,light,round(h/64),9);
    };
    const grille = (x,y,vw,vh,mat,light=null) =>
      add('vent',{x,y,w:vw,h:vh,mat,slots:max(3,round((vh-16)/int(6,9))),energy:light});
    const chains = () => {
      const inset = int(8,15), links = round(h/int(17,22)), mat = pick(['iron','bronze','alloy']);
      for (const x of [inset,w-inset]) add('chain',{x,mat,links,phase:int(0,20)});
    };
    const sigil = () => add('seal',{energy:pick(['fire','red','void','aqua']),
      points:pick([5,6,7]),phase:pick([PI/2,-PI/2]),radius:int(30,42)});

    add('surface');
    switch (kind) {
      case 'prison':
      case 'cathedral': {
        const chapel = kind==='cathedral';
        wall(chapel ? stone : pick(['brick','brick','clay']),int(11,17),chapel && rng()<.4);
        const mat = chapel ? 'tomb' : pick(['tomb','basalt','clay']);
        const count = chapel && rng()<.6 ? 2 : 1;
        const radius = count===2 ? int(13,17) : int(23,35);
        const window = {radius,mat,energy:chapel ? pick(['void','ice','aqua']) : pick(['fire','fire','red']),
          bars:count===2 ? int(1,2) : int(3,6),ribs:int(1,3),
          top:round(h*int(18,27)/100),base:round(h*int(70,81)/100),pointed:chapel};
        for (let j=0;j<count;j++) add('arch',{...window,center:w*(j+.5)/count});
        if (count===1 && rng()<.34) chains();
        if (chapel || rng()<.33) rails(mat,int(7,12));
        break;
      }
      case 'conduit': {
        armor(metal,round(w/42),round(h/64));
        const count = pick([2,3,3,4]), r = min(14,floor(36/count));
        for (let j=0; j<count; j++) {
          const x = w/2+(j-(count-1)/2)*(2*r+5);
          tube(x,r,metal,'toxic',1,h/2+int(-22,22));
        }
        sides(6,pick(['bronze','iron','olive']));
        rails(metal,int(16,21),rng()<.55,null,int(0,7));
        break;
      }
      case 'crypt': {
        if (rng()<.2) armor(pick(['iron','rust']),1,1);
        else wall(pick(['basalt','basalt','tomb','brick']),int(17,26));
        if (rng()<.6) rails(pick(['bronze','iron','tomb']),9);
        if (rng()<.3) chains();
        add('skull',{breadth:.95+.1*rng(),orbit:.94+.11*rng(),damage:rng(),turn:rng()-.5});
        break;
      }
      case 'turbine': {
        const mat = pick(['alloy','slate','iron']), light = pick(['ice','ice','aqua','void']);
        armor(mat,round(w/64),round(h/64));
        if (rng()<.66) rails('iron',12,false,light);
        else sides(6,mat,light);
        add('rotor',{mat,energy:light,blades:int(8,18),phase:rng(),core:int(14,23)});
        if (h>=220) add('consolePanel',{y:round(h*.25)-36,mat,energy:light});
        break;
      }
      case 'ruins':
        wall(pick(['tomb','basalt','slate']),int(15,25),true);
        if (rng()<.36) sigil();
        break;
      case 'fortress':
        wall(pick(['clay','brick','basalt']),int(10,18),rng()<.35);
        if (rng()<.55) sigil();
        else if (rng()<.7) rails(pick(['bronze','iron','tomb']),int(9,16),false,null,int(0,12));
        if (rng()<.37) chains();
        break;
      case 'bunker': {
        const mat = pick(['olive','iron','rust','slate']);
        armor(mat,2,1);
        sides(7,'iron');
        rails('iron',int(17,23),true,null,int(3,9));
        add('stencil',{num:int(1,99),mat:pick(['bone','gold','alloy']),y:h/2-20});
        break;
      }
      case 'inferno':
      case 'hive': {
        const organic = kind==='hive';
        add('cells',{cols:round(w/int(15,26)),rows:round(h/int(14,26)),
          mat:organic ? pick(['flesh','blood']) : pick(['basalt','iron']),
          energy:pick(['fire','fire','red']),organic});
        if (organic) add('eye',{energy:pick(['fire','toxic','ice']),slit:1+rng()*2.8});
        else if (rng()<.32) {
          add('mesh',{mat:metal,count:round(w/int(14,22))});
          rails(metal,11);
        }
        break;
      }
      case 'ducts': {
        armor('iron',2,round(h/45));
        const count = round(w/int(17,25)), dx=w/count;
        for (let j=0; j<count; j++) tube(dx*(j+.5),dx/2-int(1,4),
          pick(['bronze','alloy',metal,'rust']),null,int(1,3),int(0,64));
        if (rng()<.6) rails(metal,12);
        break;
      }
      case 'cooling': {
        armor(metal,2,2);
        const count = pick([1,2]), r = int(5,10), m = 2*r+7;
        sides(r,metal,rng()<.5 ? energy : null);
        for (let j=0; j<count; j++) grille(m,6+j*h/count,w-2*m,h/count-12,metal,energy);
        break;
      }
      case 'terminal': {
        const phosphor = pick(['ice','toxic','aqua','fire']);
        const y = round((h-120)*.36);
        armor(metal,round(w/42),round(h/58));
        if (h>=198) grille(w/2-48,h-58,96,50,metal);
        add('monitor',{mat:metal,y,energy:phosphor,mode:pick(['radar','scope','text'])});
        add('consolePanel',{y:y+82,mat:metal,energy:phosphor});
        if (y>=22) rails(metal,12,false,rng()<.5 ? 'red' : null);
        break;
      }
      case 'bulkhead':
        add('bulkhead',{mat:metal,rows:round(h/int(80,140)),braces:rng()<.7});
        if (rng()<.52) add('rail',{y:h-18,h:18,mat:'iron',stripe:true});
        break;
      case 'fixture':
        armor(metal,round(w/64),round(h/64));
        add('fixture',{mat:metal,energy:pick(['pearl','pearl','ice','red','fire']),
          bulbs:int(1,3),cages:int(3,6),horizontal:w>h || (w===h && rng()<.5)});
        break;
      case 'damask':
      case 'brocade':
      case 'plaster':
      case 'parlour': {
        const wood=pick(['oak','walnut','cedar']);
        const panelled = kind==='parlour';
        const base = panelled ? 0 : round(h*int(63,76)/100);
        if (kind==='plaster') {
          add('plaster',{mat:pick(['linen','tomb','olive','slate']),tone:.56+rng()*.13});
        } else if (!panelled) {
          const ornate = kind==='damask';
          add('wallpaper',{mat:pick(['wine','forest','slate','olive','void']),
            thread:pick(['bronze','linen','oak']),cols:round(w/int(34,59)),rows:round(h/int(40,64)),
            pattern:pick(ornate ? ['lily','ogee','rosette'] : ['trellis','stripe'])});
        }
        if (kind!=='plaster' || rng()<.25) {
          add('panelling',{y:base,h:h-base,cols:round(w/int(44,73)),
            rows:panelled ? max(2,round(h/int(70,108))) : 1,mat:wood,arched:panelled && rng()<.5});
          if (base) add('moulding',{y:base-6,h:12,mat:wood,inlay:true});
        }
        add('moulding',{y:0,h:10,mat:wood,inlay:kind!=='plaster'});
        add('moulding',{y:h-12,h:12,mat:wood,inlay:false});
        break;
      }
      case 'manorDoor':
        add('door',{mat:pick(['oak','walnut','cedar']),panes:pick([1,2]),arched:rng()<.6,
          hinge:pick(['left','right'])});
        break;
      case 'crags':
      case 'bark': {
        const bark = kind==='bark';
        add('crags',{bark,mat:pick(bark ? ['oak','walnut','umber'] : ['shale','slate','umber']),
          cols:round(w/(bark ? int(10,16) : int(22,37))),rows:round(h/(bark ? int(48,75) : int(20,38))),
          moss:rng()<.48});
        break;
      }
      case 'strata':
        add('strata',{mat:pick(['shale','umber','clay']),vein:pick(['tomb','shale','umber']),
          layers:round(h/int(12,26)),tilt:int(-2,2)});
        break;
      case 'planks': {
        const horizontal = rng()<.44;
        add('planks',{mat:pick(['oak','pine','walnut','cedar']),horizontal,
          count:round((horizontal ? h : w)/int(18,33)),nails:rng()<.6});
        break;
      }
    }
    return {version,seed,width,height,kind,name:pick(themes[kind]),steps};
  }

  function isRecipe(p) {
    if (!p || !kinds.includes(p.kind) || p.version!==version) return false;
    try {
      return JSON.stringify(p)===JSON.stringify(recipe(p.seed,p.width,p.height,p.kind));
    } catch {
      return false;
    }
  }

  function render(program) {
    if (program.version!==version) throw new Error('Unknown recipe version');
    const canvas = raster(program.width,program.height);
    program.steps.forEach(canvas.execute);
    return canvas.pixels;
  }
  return {version,kinds,families,makeBatch,recipe,render,isRecipe};
})();
if (typeof module !== 'undefined') module.exports = TexForge;
