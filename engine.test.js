const {test} = require('node:test');
const assert = require('node:assert/strict');
const {recipe,render,kinds,families,makeBatch,isRecipe,version} = require('./engine.js');

test('mixed batches draw three distinct motifs per family and replay by seed', () => {
  assert.deepEqual(Object.values(families).flat().sort(),[...kinds].sort());
  const batch = makeBatch(72);
  assert.deepEqual(makeBatch(72),batch);
  assert.equal(new Set(batch.map(p=>p.kind)).size,12);
  for (const group of Object.values(families))
    assert.equal(batch.filter(p=>group.includes(p.kind)).length,3);
  for (const p of batch) assert.deepEqual(recipe(p.seed),p);
});

test('selecting a family covers every motif and respects custom dimensions', () => {
  for (const [family,group] of Object.entries(families)) {
    const batch = makeBatch(39,{family,width:93,height:104});
    assert.equal(new Set(batch.map(p=>p.seed)).size,12);
    assert.deepEqual(new Set(batch.map(p=>p.kind)),new Set(group));
    for (const p of batch) assert.deepEqual(p,recipe(p.seed,93,104));
  }
  assert.throws(()=>makeBatch(0,{family:'unknown'}),RangeError);
});

test('the default tile is 64×128', () => {
  for (const [seed,kind] of kinds.entries()) {
    assert.deepEqual(recipe(seed),recipe(seed,64,128,kind));
  }
});

test('recipes survive JSON serialization and replay from instructions alone', () => {
  for (const [index,kind] of kinds.entries()) {
    const seed = 500*kinds.length + index;
    const program = recipe(seed);
    assert.equal(program.kind,kind);
    const copy = JSON.parse(JSON.stringify(program));
    assert.ok(isRecipe(copy));
    assert.deepEqual(copy,recipe(seed));
    const {version,width,height,steps} = copy;
    assert.deepEqual(render({version,width,height,steps}),render(program));
    assert.notDeepEqual(render(recipe(seed+kinds.length)),render(program));
  }
});

test('all motifs paint every pixel, including half-pixel joints at odd sizes', () => {
  const sizes = [[64,128],[64,64],[128,128],[53,137],[137,53],[32,32],[32,512],[512,32],[97,99]];
  for (const [w,h] of sizes) for (const kind of kinds) {
    const bytes = render(recipe(92516,w,h,kind));
    assert.equal(bytes.length,4*w*h);
    for (let i=3;i<bytes.length;i+=4) {
      if (bytes[i]!==255) assert.fail(kind+' at '+w+'×'+h+' has a hole at pixel '+(i>>2));
    }
  }
});

test('moving shapes across the boundary by one period leaves the pixels intact', () => {
  for (const [w,h] of [[64,64],[64,128],[128,128]]) {
    const p = recipe(12,w,h,'prison');
    const [surface,wall] = p.steps;
    const pipe = {op:'pipe',x:0,r:8,mat:'bronze',energy:'ice',phase:0,collars:3};
    const rail = {op:'rail',y:-6,h:14,mat:'iron',stripe:true};
    const W = 128*w/Math.min(w,h), H = 128*h/Math.min(w,h);
    const a = render({...p,steps:[surface,wall,pipe,rail]});
    const b = render({...p,steps:[surface,{...wall,offset:wall.offset-W},
      {...pipe,x:W,phase:H},{...rail,y:rail.y+H}]});
    assert.deepEqual(a,b);
  }
});

test('invalid sizes, kinds and non-generated imports are rejected', () => {
  for (const value of [31,513,64.5,NaN]) assert.throws(() => recipe(0,128,value),RangeError);
  assert.throws(() => recipe(0,128,128,'unknown'),RangeError);
  const invalid = {...recipe(0),version:version+1};
  assert.throws(() => render(invalid));
  assert.equal(isRecipe(invalid),false);
  assert.equal(isRecipe({...recipe(0),steps:[]}),false);
});
