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

    // Periodic Voronoi edges make molten fissures or folds of tissue.
    function cells({cols,rows,mat,energy,organic}) {
      const sites = Array.from({length: cols*rows}, () => [.15+.7*rng(),.15+.7*rng()]);
      box(0,0,W,H,(a,b) => {
        const x = a*cols/W + .21*n + .11*q + .4*d;
        const y = b*rows/H + .19*t + .11*n + .23*wet[i];
        let first = 9, second = 9;
        for (let v=floor(y)-1;v<=floor(y)+1;v++) for (let u=floor(x)-1;u<=floor(x)+1;u++) {
          const p = sites[mod(v,rows)*cols+mod(u,cols)];
          const dist = (x-u-p[0])**2 + (y-v-p[1])**2;
          if (dist<first) {second=first; first=dist;}
          else if (dist<second) second=dist;
        }
        const f = sqrt(second)-sqrt(first);
        if (organic) ink(mat,.12+.53*clamp(f*3)+.15*sin(f*22)+.23*t);
        else if (f<.105+.08*q) ink(energy,.8-3.9*f+.39*n+.27*d,.56);
        else {
          ink(mat,.26+.19*d+.17*n+.13*q);
          glow(energy,.62*clamp(1-(f-.12)*5));
        }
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
      surface, masonry, panels, arch, pipe, vent, rail, rotor, consolePanel,
      skull, cells, eye, stencil, seal, mesh, chain,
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
  };
  const kinds = Object.keys(themes);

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
  return {version,kinds,recipe,render,isRecipe};
})();
if (typeof module !== 'undefined') module.exports = TexForge;
