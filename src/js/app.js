// JS Module
import * as ort from 'onnxruntime-web/all'
import Vue from 'vue'
import Clipboard from 'clipboard/dist/clipboard.min.js'

// JSON
import CharListFile from '../char_list.json'

// clipboard.js
new Clipboard('.btn');

const VueTitle = new Vue({
    el: 'title',
    data: {
        progress: 0
    },
    computed: {
        title: function () {
            if (this.progress !== 0) {
                return '[' + this.progress + '%] DeepAA on Web';
            } else {
                return 'DeepAA on Web';
            }
        }
    }
});

// Vue.js
new Vue({
    el: '#app',
    data: {
        modelLoading: true,
        modelInitializing: true,
        modelLoadingProgress: 0,
        modelInitProgress: 0,
        modelRunning: false,
        modelInterrupt: false,
        convertPromise: undefined,
        charListFile: CharListFile,
        inputImage: {
            URL: 'sample-data/test_image.png',
            width: 0,
            height: 0
        },
        grayscaleImage: {
            URL: '',
            width: 0,
            height: 0
        },
        previewLineImage: {
            width: 632,
            patchGuidePosX: 0
        },
        outputAA: {
            maxLineNum: '-',
            currentLineNum: '-',
            totalPercentage: 0,
            linePercentage: 0,
            width: 550,
        },
        resultAA: {
            text: '',
            rows: 8
        },
        highSpeedMode: false
    },
    created: function () {
        this.modelReadyPromise = this.initModel();
    },
    methods: {
        initModel: async function () {
            // ONNX Runtime Web: try WebGPU (GPU) first, fall back to WASM.
            // wasmPaths must be an absolute URL, otherwise the runtime's
            // dynamic import() of the .mjs helpers fails.
            ort.env.wasm.wasmPaths = new URL('ort/', document.baseURI).href;
            const dummy = new ort.Tensor('float32', new Float32Array(64 * 64), [1, 1, 64, 64]);
            try {
                // WebGPU only, so we know for sure whether it is usable:
                // session creation AND a warmup run must both succeed
                // (some kernels fail only at run time).
                this.session = await ort.InferenceSession.create('model/model.onnx', {
                    executionProviders: ['webgpu']
                });
                await this.session.run({ input_1: dummy });
                this.activeProvider = 'webgpu';
                console.log('DeepAA: inference session created (webgpu, warmup ok)');
            } catch (err) {
                console.warn('DeepAA: WebGPU unavailable, falling back to WASM', err);
                this.session = await ort.InferenceSession.create('model/model.onnx', {
                    executionProviders: ['wasm']
                });
                this.activeProvider = 'wasm';
                console.log('DeepAA: inference session created (wasm)');
            }
            this.modelLoadingProgress = 100;
            this.modelLoading = false;
            this.modelInitProgress = 100;
            this.modelInitializing = false;
        },
        onFileChange: function (e) {
            const files = e.target.files || e.dataTransfer.files;
            if (!files.length) {
                return;
            }
            this.createImage(files[0]);
        },
        createImage: function (file) {
            const reader = new FileReader();
            reader.onload = (e) => {
                this.inputImage.URL = e.target.result;
            };
            reader.readAsDataURL(file);
        },
        canvasResize: function (canvas, scale_ratio) {
            return new Promise(resolve => {
                const img = new Image();
                img.onload = () => {
                    const ctx = canvas.getContext("2d");
                    canvas.width *= scale_ratio;
                    canvas.height *= scale_ratio;
                    ctx.scale(scale_ratio, scale_ratio);
                    ctx.drawImage(img, 0, 0);
                    // update grayscaleImage info
                    this.grayscaleImage.width = canvas.width;
                    this.grayscaleImage.height = canvas.height;
                    resolve(canvas.toDataURL());
                };
                img.src = canvas.toDataURL();
            });
        },
        grayscale: function (imageURL) {
            return new Promise(resolve => {
                try {
                    // get image
                    const canvas = document.createElement("canvas");
                    const img = new Image();
                    img.onload = async () => {
                        const ctx = canvas.getContext("2d");
                        canvas.width = img.width;
                        canvas.height = img.height;
                        // draw image to canvas
                        ctx.drawImage(img, 0, 0);
                        // get image data
                        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
                        // update input image info
                        this.inputImage.width = img.width;
                        this.inputImage.height = img.height;
                        // grayscaling
                        for (let y = 0; y < pixels.height; y++) {
                            for (let x = 0; x < pixels.width; x++) {
                                // sampling pixel(RGBA)
                                const pos = (y * pixels.width + x) * 4;
                                // RGB to grayscale color
                                const grayScalePixelColor = parseInt(
                                    0.299 * pixels.data[pos] +
                                    0.587 * pixels.data[pos + 1] +
                                    0.114 * pixels.data[pos + 2], 10);
                                // update pixel data
                                pixels.data[pos] = grayScalePixelColor; // R
                                pixels.data[pos + 1] = grayScalePixelColor; // G
                                pixels.data[pos + 2] = grayScalePixelColor; // B
                                pixels.data[pos + 3] = 255;                 // A
                            }
                        }
                        ctx.putImageData(pixels, 0, 0);
                        // update scale
                        let scale_ratio = this.outputAA.width / img.width;
                        const dataUrl = await this.canvasResize(canvas, scale_ratio);
                        resolve(dataUrl);
                    };
                    img.src = imageURL;
                } catch (err) {
                    console.error('grayscale: ', err.message);
                    this.resultAA = err.message;
                }
            });
        },
        inputImageUpdate: async function () {
            this.grayscaleImage.URL = await this.grayscale(this.inputImage.URL);
        },
        onLoadInputImage: function () {
            this.inputImageUpdate();
        },
        onClickInputImageWidth: function () {
            this.inputImageUpdate();
        },
        canvasAddMargin: function () {
            return new Promise(resolve => {
                const canvas = document.createElement("canvas");
                const img = new Image();
                img.onload = () => {
                    const ctx = canvas.getContext("2d");
                    canvas.width = 24 + img.width + (15 + 24);
                    canvas.height = 24 + img.height + (17 + 24);
                    ctx.fillStyle = "white";
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 24, 24);
                    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
                    resolve(pixels);
                };
                img.src = this.grayscaleImage.URL;
            });
        },
        convertAA: async function () {
            return new Promise(async resolve => {
                this.modelRunning = true;
                // reset status
                this.resultAA.text = '';
                this.outputAA.totalPercentage = 0;
                this.outputAA.linePercentage = 0;

                // get input data
                const pixels = await this.canvasAddMargin();
                const W = pixels.width;
                const H = pixels.height;
                // grayscale image as a plain row-major Float32Array (0.0 ~ 1.0)
                const img = new Float32Array(W * H);
                for (let i = 0; i < W * H; i++) {
                    img[i] = pixels.data[i * 4] / 255;
                }
                // calc AA line count
                const maxLineNum = Math.floor((H - 48) / 18);
                this.outputAA.maxLineNum = maxLineNum;
                this.resultAA.rows = maxLineNum + 1;
                // update line preview canvas size
                this.previewLineImage.width = W;
                // update screen
                await this.setInterval(16);

                const NUM_CLASS = this.charListFile.length;
                const charWidths = this.charListFile.map(entry => entry[1]);
                const SPACE_INDEX = 1;
                const PATCH = 64;
                const numPos = W - PATCH + 1; // patch start positions per line
                const totalPatches = maxLineNum * numPos;
                // batch size over the whole (line x position) index space;
                // override from outside (benchmarks) via this.batchSizeOverride
                const BATCH = this.batchSizeOverride || 1024;

                const perf = { patchBuildMs: 0, inferenceMs: 0, dpMs: 0 };
                const perfT0 = performance.now();

                // ---- 1) streaming batched inference over ALL lines ----
                // one preallocated batch buffer, reused for every chunk;
                // one preallocated log-probability map for the whole image
                const logp = new Float32Array(totalPatches * NUM_CLASS);
                const batch = new Float32Array(BATCH * PATCH * PATCH);
                for (let g0 = 0; g0 < totalPatches; g0 += BATCH) {
                    // interrupt
                    if (this.modelInterrupt) {
                        this.modelRunning = false;
                        this.modelInterrupt = false;
                        resolve();
                        return;
                    }
                    const n = Math.min(BATCH, totalPatches - g0);
                    // fill the batch with patches in global index order
                    let t = performance.now();
                    for (let p = 0; p < n; p++) {
                        const g = g0 + p;
                        const line = Math.floor(g / numPos);
                        const pos = g - line * numPos;
                        const y0 = line * 18;
                        const base = p * PATCH * PATCH;
                        for (let j = 0; j < PATCH; j++) {
                            const rowStart = (y0 + j) * W + pos;
                            batch.set(img.subarray(rowStart, rowStart + PATCH), base + j * PATCH);
                        }
                    }
                    perf.patchBuildMs += performance.now() - t;
                    // run inference (a Tensor view over the reused buffer)
                    t = performance.now();
                    const tensor = new ort.Tensor('float32', batch.subarray(0, n * PATCH * PATCH), [n, 1, PATCH, PATCH]);
                    const results = await this.session.run({ input_1: tensor });
                    const probs = results.predictions.data;
                    perf.inferenceMs += performance.now() - t;
                    // store log-probabilities
                    t = performance.now();
                    for (let p = 0; p < n; p++) {
                        const srcBase = p * NUM_CLASS;
                        const dstBase = (g0 + p) * NUM_CLASS;
                        for (let c = 0; c < NUM_CLASS; c++) {
                            const v = probs[srcBase + c];
                            logp[dstBase + c] = Math.log(v > 1e-10 ? v : 1e-10);
                        }
                    }
                    perf.patchBuildMs += performance.now() - t;
                    this.outputAA.linePercentage = Math.floor((g0 + n) / totalPatches * 100);
                    this.outputAA.totalPercentage = Math.floor((g0 + n) / totalPatches * 50);
                    await this.setInterval(1);
                }

                // ---- 2) DP decode per line (scratch buffers allocated once) ----
                const dpScratch = this.makeDPScratch(W);
                let text = '';
                for (let i = 0; i < maxLineNum; i++) {
                    // line preview
                    const y0 = i * 18;
                    let lineImage = img.slice(y0 * W, (y0 + PATCH) * W);
                    let pLineImage = this.updatePreviewLineImage(lineImage);
                    const t = performance.now();
                    text += this.decodeLineDP(logp.subarray(i * numPos * NUM_CLASS, (i + 1) * numPos * NUM_CLASS),
                                              W, charWidths, SPACE_INDEX, dpScratch) + '\n';
                    perf.dpMs += performance.now() - t;
                    this.outputAA.currentLineNum = i + 1;
                    this.outputAA.totalPercentage = 50 + Math.floor((i + 1) / maxLineNum * 50);
                    await pLineImage;
                }
                this.resultAA.text = text;

                perf.totalMs = performance.now() - perfT0;
                perf.provider = this.activeProvider;
                perf.batchSize = BATCH;
                this.perfStats = perf;
                console.log('DeepAA perf:', JSON.stringify(perf));

                // finish
                this.outputAA.currentLineNum = maxLineNum;
                this.outputAA.linePercentage = 100;
                this.outputAA.totalPercentage = 100;
                this.modelRunning = false;
                resolve();
            });
        },
        makeDPScratch: function (W) {
            const size = (W - 64) + 17; // positions 0 .. maxStart+16
            return {
                size,
                dp: [new Float32Array(size), new Float32Array(size)],
                bpPos: [new Int32Array(size), new Int32Array(size)],
                bpChar: [new Int16Array(size), new Int16Array(size)],
                bpState: [new Int8Array(size), new Int8Array(size)],
            };
        },
        decodeLineDP: function (logp, W, charWidths, spaceIndex, scratch) {
            const NUM_CLASS = charWidths.length;
            const maxStart = W - 64;           // last valid patch start
            const NEG = -Infinity;
            // dp[state][pos]: state 1 = next char must not be a space
            // (start of line, or previous char was a space)
            const dp = scratch.dp;
            const bpPos = scratch.bpPos;
            const bpChar = scratch.bpChar;
            const bpState = scratch.bpState;
            dp[0].fill(NEG);
            dp[1].fill(NEG);
            dp[1][0] = 0;
            for (let s = 0; s <= maxStart; s++) {
                const base = s * NUM_CLASS;
                for (let st = 0; st < 2; st++) {
                    const v = dp[st][s];
                    if (v === NEG) continue;
                    for (let c = 0; c < NUM_CLASS; c++) {
                        if (st === 1 && c === spaceIndex) continue;
                        const ns = s + charWidths[c];
                        const nst = c === spaceIndex ? 1 : 0;
                        const nv = v + logp[base + c];
                        if (nv > dp[nst][ns]) {
                            dp[nst][ns] = nv;
                            bpPos[nst][ns] = s;
                            bpChar[nst][ns] = c;
                            bpState[nst][ns] = st;
                        }
                    }
                }
            }
            // best terminal position: first start beyond the last patch
            let bestS = -1;
            let bestSt = 0;
            let bestV = NEG;
            for (let s = maxStart + 1; s <= maxStart + 16; s++) {
                for (let st = 0; st < 2; st++) {
                    if (dp[st][s] > bestV) {
                        bestV = dp[st][s];
                        bestS = s;
                        bestSt = st;
                    }
                }
            }
            if (bestS < 0) return '';
            const chars = [];
            let s = bestS;
            let st = bestSt;
            while (s > 0) {
                const c = bpChar[st][s];
                if (c < 0) break;
                chars.push(this.charListFile[c][0]);
                const ps = bpPos[st][s];
                st = bpState[st][s];
                s = ps;
            }
            chars.reverse();
            return chars.join('');
        },
        onClickConvertAAStart: async function () {
            try {
                // wait until model is ready
                await this.modelReadyPromise;
                if (!this.session) {
                    throw new Error('model failed to load');
                }
                // check convert task is allready running
                if (this.modelRunning) {
                    this.modelInterrupt = true;
                    console.log('wait until stopped current process');
                    await this.convertPromise;
                }
                // convert start
                this.convertPromise = this.convertAA();
            } catch (err) {
                this.modelRunning = false;
                console.error('onClickConvertAAStart', err.message);
                this.resultAA.text = err.message;
            }
        },
        initLineImagePatchGuideRect: function () {
            const canvas = this.$refs.lineImagePatchGuideCanvas;
            const ctx = canvas.getContext("2d");
            // write blue rectangle (Patch Image Area)
            ctx.beginPath();
            ctx.strokeStyle = 'blue';
            ctx.strokeRect(0, 0, 64, 64);
            ctx.strokeRect(24, 24, 16, 16);
        },
        updatePreviewLineImage: async function (data) {
            // update canvas
            const canvas = this.$refs.lineImageCanvas;
            const ctx = canvas.getContext("2d");
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
            for (let y = 0; y < pixels.height; y++) {
                for (let x = 0; x < pixels.width; x++) {
                    const i = (y * 4) * pixels.width + x * 4;
                    const rgb = data[x + y * pixels.width] * 255;
                    pixels.data[i] = rgb;
                    pixels.data[i + 1] = rgb;
                    pixels.data[i + 2] = rgb;
                    pixels.data[i + 3] = 255;
                }
            }
            ctx.putImageData(pixels, 0, 0);
            // write red rectangle (Convert AA Area)
            ctx.beginPath()
            ctx.strokeStyle = 'red';
            ctx.strokeRect(24, 24, canvas.width - (24 * 2), 16);
        },
        updatePreviewPatchImage: async function (data) {
            const canvas = this.$refs.patchImageCanvas;
            const ctx = canvas.getContext("2d");
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
            for (let y = 0; y < pixels.height; y++) {
                for (let x = 0; x < pixels.width; x++) {
                    const i = (y * 4) * pixels.width + x * 4;
                    const rgb = data[x + y * pixels.width] * 255;
                    pixels.data[i] = rgb;
                    pixels.data[i + 1] = rgb;
                    pixels.data[i + 2] = rgb;
                    pixels.data[i + 3] = 255;
                }
            }
            ctx.putImageData(pixels, 0, 0);
            // write red rectangle (convert AA area)
            ctx.beginPath();
            ctx.strokeStyle = 'red';
            ctx.strokeRect(24, 24, 16, 16);
        },
        setInterval: async function (ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        }
    },
    watch: {
        'outputAA.totalPercentage': function (val, oldVal) {
            VueTitle.progress = val;
        },
        'highSpeedMode': function (val, oldVal) {
            console.debug("hs" + val);
        }
    },
    computed: {
        progressMessage: function () {
            if (this.outputAA.totalPercentage > 100) {
                return 'Complete!';
            } else {
                return this.outputAA.totalPercentage + '%';
            }
        }
    },
    mounted: function () {
        this.initLineImagePatchGuideRect();
    }
});