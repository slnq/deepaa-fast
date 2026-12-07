// Dump keras-js reference outputs for fixed test patches (for ONNX validation).
const fs = require('fs');
const path = require('path');
const KerasJS = require('keras-js');

// deterministic pseudo-random patches
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

async function main() {
  const model = new KerasJS.Model({
    filepath: path.join(__dirname, '..', 'docs', 'model', 'model_v2.bin'),
    gpu: false,
    filesystem: true,
  });
  await model.ready();

  const patches = [];
  // patch 0: all zeros; patch 1: all ones; patch 2..4: random; patch 5: gradient
  patches.push(new Float32Array(4096).fill(0));
  patches.push(new Float32Array(4096).fill(1));
  for (let k = 0; k < 3; k++) {
    const rnd = lcg(1234 + k * 777);
    const p = new Float32Array(4096);
    for (let i = 0; i < 4096; i++) p[i] = rnd();
    patches.push(p);
  }
  const g = new Float32Array(4096);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) g[y * 64 + x] = (x + y) / 126;
  patches.push(g);

  const out = { inputs: [], outputs: [] };
  for (const p of patches) {
    const res = await model.predict({ input_1: p });
    out.inputs.push(Array.from(p));
    out.outputs.push(Array.from(res.predictions));
  }
  fs.writeFileSync(path.join(__dirname, 'ref_io.json'), JSON.stringify(out));
  console.log('wrote ref_io.json with', patches.length, 'patches');
}

main().catch(e => { console.error(e); process.exit(1); });
