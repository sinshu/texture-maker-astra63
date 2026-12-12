(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const grid = $('#grid'), detail = $('#detail'), size = $('#size');
  const storageKey = 'texforge.v' + TexForge.version;
  const hex = p => p.seed.toString(16).toUpperCase().padStart(8,'0');
  const key = p => [p.kind,hex(p),p.width,p.height].join('-');
  const describe = p => 'SEED ' + hex(p);
  const batch = [], saved = new Map(), cache = new WeakMap();
  let library = false, selected = null, repeat = 1, dimensions = size.value;
  let updateId = 0, timer;

  function notice(message) {
    clearTimeout(timer);
    $('#notice').textContent = message;
    timer = setTimeout(() => $('#notice').textContent = '', 3500);
  }
  try {
    for (const p of JSON.parse(localStorage.getItem(storageKey) || '[]'))
      if (TexForge.isRecipe(p)) saved.set(key(p), p);
  } catch {
    notice('このブラウザでは保存済みデータを読み込めません。');
  }

  function original(p) {
    if (!cache.has(p)) {
      const canvas = document.createElement('canvas');
      canvas.width = p.width;
      canvas.height = p.height;
      const data = new ImageData(TexForge.render(p), p.width, p.height);
      canvas.getContext('2d').putImageData(data,0,0);
      cache.set(p,canvas);
    }
    return cache.get(p);
  }

  function preview(canvas,p,count) {
    const src = original(p);
    canvas.width = p.width*count;
    canvas.height = p.height*count;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = ctx.createPattern(src,'repeat');
    ctx.fillRect(0,0,canvas.width,canvas.height);
  }
  function download(p, json=false) {
    function save(blob) {
      const a = document.createElement('a');
      a.download = 'texforge-' + key(p) + (json ? '.json' : '.png');
      a.href = URL.createObjectURL(blob);
      (detail.open ? detail : document.body).append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href),60000);
    }
    if (json) save(new Blob([JSON.stringify(p,null,2)],{type:'application/json'}));
    else original(p).toBlob(save,'image/png');
  }

  function bindSave(button,p) {
    const active = saved.has(key(p));
    button.setAttribute('aria-pressed',active);
    button.title = active ? '保存済みから外す' : '保存する';
    button.setAttribute('aria-label',button.title);
    button.onclick = () => {
      if (active) saved.delete(key(p));
      else saved.set(key(p),p);
      try {
        localStorage.setItem(storageKey,JSON.stringify([...saved.values()]));
      } catch {
        notice('ブラウザに保存できません。必要な命令列は JSON で保存してください。');
      }
      $('#count').textContent = saved.size;
      if (library) refresh();
      else for (const card of grid.children) {
        if (key(card.program)===key(p)) bindSave(card.querySelector('.save'),p);
      }
      if (detail.open) bindSave(detail.querySelector('.save'),p);
    };
  }

  function segments(parent,changed) {
    const group = $('#tile-controls').content.firstElementChild.cloneNode(true);
    const set = n => [...group.children].forEach((button,i) => button.setAttribute('aria-pressed',n===i+1));
    [...group.children].forEach((button,i) => button.onclick = () => {
      set(i+1);
      changed(i+1);
    });
    parent.append(group);
    return set;
  }
  segments($('#preview-controls'), count => {
    repeat = count;
    for (const card of grid.children) preview(card.querySelector('canvas'),card.program,repeat);
  });
  const setDetailRepeat = segments($('.detail-tools'), count => preview($('#large canvas'),selected,count));

  function openDetail(p) {
    selected = p;
    $('#name').textContent = p.name;
    $('#info').textContent = describe(p) + '  /  ' + p.width + ' × ' + p.height + ' px';
    setDetailRepeat(repeat);
    preview($('#large canvas'),p,repeat);
    bindSave(detail.querySelector('.save'),p);
    detail.querySelector('.png').onclick = () => download(p);
    $('#json').onclick = () => download(p,true);
    detail.showModal();
  }

  function cardFor(p) {
    const card = $('#card').content.firstElementChild.cloneNode(true);
    card.program = p;
    card.querySelector('h2').textContent = p.name;
    card.querySelector('small').textContent = describe(p);
    const button = card.querySelector('.image');
    button.setAttribute('aria-label',p.name + ' を拡大');
    button.onclick = () => openDetail(p);
    card.querySelector('.png').onclick = () => download(p);
    bindSave(card.querySelector('.save'),p);
    preview(card.querySelector('canvas'),p,repeat);
    return card;
  }

  async function refresh(append=false) {
    const id = ++updateId;
    const list = library ? [...saved.values()].reverse() : batch;
    const ratio = library ? 1 : list[0].width/list[0].height;
    grid.style.setProperty('--ratio',Math.min(2,Math.max(.5,ratio)));
    grid.classList.toggle('tall',ratio<=.66);
    $('#library').setAttribute('aria-pressed',library);
    $('#generate-controls').hidden = $('#more').hidden = library;
    $('#return').hidden = !library;
    $('#empty').hidden = list.length > 0;
    $('#count').textContent = saved.size;
    grid.setAttribute('aria-label',library ? '保存済み' : '生成したテクスチャ');
    if (!append) grid.replaceChildren();
    let start = performance.now();
    grid.setAttribute('aria-busy','true');
    for (let i=grid.childElementCount;i<list.length;i++) {
      if (performance.now()-start > 36) {
        await new Promise(requestAnimationFrame);
        if (updateId!==id) return;
        start = performance.now();
      }
      grid.append(cardFor(list[i]));
    }
    grid.setAttribute('aria-busy','false');
  }

  function generate(append=false) {
    const [w,h] = dimensions.split('x').map(Number);
    const kinds = [...TexForge.kinds];
    const seeds = crypto.getRandomValues(new Uint32Array(kinds.length));
    // Start with a cross-section of styles. Shuffle subsequent batches.
    if (batch.length) for (let i=kinds.length-1; i>0; i--) {
      const j = Math.floor(Math.random()*(i+1));
      [kinds[i],kinds[j]] = [kinds[j],kinds[i]];
    }
    if (!append) batch.length = 0;
    // Partition the seed space by motif. A displayed seed alone identifies the kind.
    const blocks = Math.floor(2**32/kinds.length);
    kinds.forEach((kind,i) => {
      const seed = (seeds[i]%blocks)*kinds.length + TexForge.kinds.indexOf(kind);
      batch.push(TexForge.recipe(seed,w,h));
    });
    refresh(append);
  }
  function resize(value) {
    dimensions = value;
    const [w,h] = value.split('x').map(Number);
    for (const [i,p] of batch.entries()) batch[i] = TexForge.recipe(p.seed,w,h,p.kind);
    refresh();
  }
  size.onchange = () => {
    if (size.value !== 'custom') return resize(size.value);
    size.value = dimensions;
    [$('#width').value,$('#height').value] = dimensions.split('x');
    $('#custom').showModal();
  };
  $('#custom form').onsubmit = event => {
    event.preventDefault();
    const w = $('#width').valueAsNumber, h = $('#height').valueAsNumber;
    const value = w + 'x' + h;
    if (![...size.options].some(o => o.value===value)) {
      size.querySelector('[data-extra]')?.remove();
      const option = new Option(w+' × '+h,value);
      option.dataset.extra = '';
      size.add(option,size.options.length-1);
    }
    size.value = value;
    $('#custom').close();
    resize(value);
  };
  $('#library').onclick = $('#return').onclick = () => {
    library = !library;
    refresh();
  };
  $('#guide').onclick = () => {
    $('#error').textContent = '';
    $('#help-dialog').showModal();
  };
  $('#load').onclick = () => $('#file').click();
  $('#file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    try {
      if (file.size>65536) throw new Error();
      const p = JSON.parse(await file.text());
      // Only accept programs emitted by a supported version. Do not run arbitrary
      // user-supplied dimensions, loop bounds or drawing commands in the UI.
      if (!TexForge.isRecipe(p)) throw new Error();
      $('#help-dialog').close();
      openDetail(p);
    } catch {
      $('#error').textContent = 'TEXFORGE で書き出した命令列 JSON を選択してください。';
    }
  };
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.querySelector('.close').onclick = () => dialog.close();
    dialog.onclick = e => {
      if (e.target!==dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dialog.close();
    };
  }
  $('#generate').onclick = () => generate();
  $('#more').onclick = () => generate(true);
  document.addEventListener('keydown', e => {
    if (e.key.toLowerCase()==='r' && !library && !e.ctrlKey && !e.metaKey && !e.altKey &&
      !e.repeat && !e.isComposing && !$('dialog[open]') && e.target!==size) generate();
  });
  generate();
})();
