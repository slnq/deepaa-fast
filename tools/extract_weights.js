// Extract trained weights from the keras-js model_v2.bin for conversion to ONNX.
// Run with plain node (keras-js reads the file from disk in node).
const fs = require('fs');
const path = require('path');
const KerasJS = require('keras-js');

async function main() {
  const model = new KerasJS.Model({
    filepath: path.join(__dirname, '..', 'docs', 'model', 'model_v2.bin'),
    gpu: false,
    filesystem: true,
  });
  await model.ready();
  const out = [];
  model.modelLayersMap.forEach((layer, name) => {
    const entry = { name, class: layer.layerClass || layer.className || null, weights: [] };
    if (layer.weights) {
      Object.entries(layer.weights).forEach(([wname, w]) => {
        const t = w.tensor || w;
        entry.weights.push({
          name: wname,
          shape: t.shape,
          data: Array.from(t.data),
        });
      });
    }
    // also dump useful config bits
    if (layer.attrs) entry.attrs = layer.attrs;
    out.push(entry);
    console.log(name, entry.class, entry.weights.map(w => w.shape.join('x')).join(', '));
  });
  fs.writeFileSync(path.join(__dirname, 'weights.json'), JSON.stringify(out));
  console.log('wrote weights.json');

  // sanity: run one predict on a blank patch and report output size
  const res = await model.predict({ input_1: new Float32Array(64 * 64) });
  const preds = res.predictions;
  console.log('predictions length:', preds.length);
  let s = 0; for (let i = 0; i < preds.length; i++) s += preds[i];
  console.log('prob sum:', s);
}

main().catch(e => { console.error(e); process.exit(1); });
