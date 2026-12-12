const {test} = require('node:test');
const assert = require('node:assert/strict');
const {recipe,render,kinds,isRecipe,version} = require('./engine.js');

test('the default tile is 64×128', () => {
  for (const [seed,kind] of kinds.entries()) {
    assert.deepEqual(recipe(seed),recipe(seed,64,128,kind));
  }
});

test('recipes survive JSON serialization and replay from instructions alone', () => {
  for (const [index,kind] of kinds.entries()) {
    const seed = 12000 + index;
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
