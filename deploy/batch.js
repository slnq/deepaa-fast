/* Batch PNG -> TXT bridge for the prebuilt static bundle. */
(function () {
    'use strict';

    const appRoot = document.getElementById('app');
    const vm = appRoot && appRoot.__vue__;
    if (!vm) {
        console.error('DeepAA batch: Vue application was not found.');
        return;
    }

    const panel = document.createElement('div');
    panel.className = 'col-xs-12';
    panel.innerHTML = `
        <div class="panel panel-primary">
            <div class="panel-heading">Batch PNG → TXT</div>
            <div class="panel-body">
                <div class="row">
                    <div class="col-sm-4">
                        <p><button type="button" class="btn btn-default" id="deepaa-batch-input">PNGフォルダを選択</button></p>
                        <p><span id="deepaa-batch-input-name">未選択</span> <span class="text-muted" id="deepaa-batch-count">(0 PNG)</span></p>
                    </div>
                    <div class="col-sm-4">
                        <p><button type="button" class="btn btn-default" id="deepaa-batch-output">TXT出力フォルダを選択</button></p>
                        <p id="deepaa-batch-output-name">未選択</p>
                    </div>
                    <div class="col-sm-4">
                        <p>
                            <label for="deepaa-batch-width">全画像共通 Output Width:</label>
                            <input id="deepaa-batch-width" type="number" min="1" max="9999" step="1"
                                   class="form-control" style="max-width:140px;display:inline-block">
                        </p>
                        <label class="checkbox-inline">
                            <input id="deepaa-batch-skip" type="checkbox" checked> 既存TXTをスキップ
                        </label>
                    </div>
                </div>
                <div class="row" style="margin-top:12px">
                    <div class="col-sm-2">
                        <button type="button" class="btn btn-primary" id="deepaa-batch-start">一括変換開始</button>
                        <button type="button" class="btn btn-warning" id="deepaa-batch-stop" disabled>中止</button>
                    </div>
                    <div class="col-sm-10">
                        <div class="progress" style="margin-bottom:5px">
                            <div id="deepaa-batch-progress" class="progress-bar" role="progressbar" style="width:0">0%</div>
                        </div>
                        <p class="text-muted" id="deepaa-batch-status">PNGフォルダとTXT出力フォルダを選択してください。</p>
                    </div>
                </div>
                <div id="deepaa-batch-errors" class="alert alert-warning" style="display:none;margin-top:10px;margin-bottom:0"></div>
                <p class="help-block" style="margin-top:10px;margin-bottom:0">
                    PNGはファイル名の自然順（1, 2, 10）で処理し、同じ名前のTXTを出力します。
                    入力フォルダと出力フォルダは別々に選択してください。フォルダへの書き込みにはChromeまたはEdgeが必要です。
                </p>
            </div>
        </div>`;

    const nav = appRoot.querySelector('nav');
    nav.parentNode.insertBefore(panel, nav.nextSibling);

    const $ = (id) => document.getElementById(id);
    const inputButton = $('deepaa-batch-input');
    const outputButton = $('deepaa-batch-output');
    const startButton = $('deepaa-batch-start');
    const stopButton = $('deepaa-batch-stop');
    const widthInput = $('deepaa-batch-width');
    const status = $('deepaa-batch-status');
    const progress = $('deepaa-batch-progress');
    const errorsBox = $('deepaa-batch-errors');

    widthInput.value = Number(vm.outputAA.width) || 550;

    let inputDirectory = null;
    let outputDirectory = null;
    let pngFiles = [];
    let running = false;
    let stopRequested = false;

    function setStatus(message) {
        status.textContent = message;
    }

    function setProgress(value) {
        const percent = Math.max(0, Math.min(100, value));
        progress.style.width = percent + '%';
        progress.textContent = percent + '%';
    }

    function setControls(disabled) {
        inputButton.disabled = disabled;
        outputButton.disabled = disabled;
        widthInput.disabled = disabled;
        const originalWidth = appRoot.querySelector('#outputAASize');
        if (originalWidth) originalWidth.disabled = disabled;
        appRoot.querySelectorAll('input[type=\"file\"], input[type=\"checkbox\"]').forEach((input) => { input.disabled = disabled; });
        $('deepaa-batch-skip').disabled = disabled;
        startButton.disabled = disabled;
        stopButton.disabled = !disabled;

        // Do not allow the single-image converter to start in parallel.
        if (disabled) {
            Array.from(appRoot.querySelectorAll('button')).forEach((button) => {
                if (![inputButton, outputButton, startButton, stopButton].includes(button)) {
                    button.disabled = true;
                }
            });
        } else {
            Array.from(appRoot.querySelectorAll('button')).forEach((button) => {
                if (button !== stopButton) button.disabled = false;
            });
        }
    }

    function showErrors(errors) {
        if (!errors.length) {
            errorsBox.style.display = 'none';
            errorsBox.textContent = '';
            return;
        }
        errorsBox.style.display = 'block';
        errorsBox.replaceChildren();
        const heading = document.createElement('strong');
        heading.textContent = '変換できなかったファイル:';
        const list = document.createElement('ul');
        list.style.marginBottom = '0';
        errors.forEach((message) => {
            const li = document.createElement('li');
            li.textContent = message;
            list.appendChild(li);
        });
        errorsBox.append(heading, list);
    }

    inputButton.addEventListener('click', async () => {
        if (!window.showDirectoryPicker) {
            setStatus('このブラウザはフォルダ選択に対応していません。ChromeまたはEdgeを使用してください。');
            return;
        }
        try {
            const directory = await window.showDirectoryPicker({ mode: 'read' });
            const files = [];
            for await (const [name, handle] of directory.entries()) {
                if (handle.kind === 'file' && /\.png$/i.test(name)) {
                    files.push({ name, handle });
                }
            }
            const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
            files.sort((a, b) => collator.compare(a.name, b.name));
            inputDirectory = directory;
            pngFiles = files;
            $('deepaa-batch-input-name').textContent = directory.name;
            $('deepaa-batch-count').textContent = `(${files.length} PNG)`;
            setProgress(0);
            showErrors([]);
            setStatus(files.length ? `${files.length} 件のPNGを検出しました。` : '選択したフォルダ直下にPNGがありません。');
        } catch (error) {
            if (error.name !== 'AbortError') setStatus('入力フォルダを開けませんでした: ' + error.message);
        }
    });

    outputButton.addEventListener('click', async () => {
        if (!window.showDirectoryPicker) {
            setStatus('このブラウザはフォルダ選択に対応していません。ChromeまたはEdgeを使用してください。');
            return;
        }
        try {
            outputDirectory = await window.showDirectoryPicker({ mode: 'readwrite' });
            $('deepaa-batch-output-name').textContent = outputDirectory.name;
            setStatus('出力先を設定しました。');
        } catch (error) {
            if (error.name !== 'AbortError') setStatus('出力フォルダを開けませんでした: ' + error.message);
        }
    });

    startButton.addEventListener('click', async () => {
        if (running) return;
        if (!inputDirectory || !pngFiles.length) {
            setStatus('先にPNGフォルダを選択してください。');
            return;
        }
        if (!outputDirectory) {
            setStatus('先にTXT出力フォルダを選択してください。');
            return;
        }
        const width = Number.parseInt(widthInput.value, 10);
        if (!Number.isFinite(width) || width < 1 || width > 9999) {
            setStatus('Output Widthには1～9999の整数を指定してください。');
            return;
        }
        if (vm.modelRunning) {
            setStatus('単画像の変換が実行中です。完了してから開始してください。');
            return;
        }

        running = true;
        stopRequested = false;
        let written = 0;
        let skipped = 0;
        const errors = [];
        const files = pngFiles.slice();
        const total = files.length;
        setProgress(0);
        showErrors([]);
        setControls(true);

        try {
            setStatus('モデルの準備を確認しています...');
            await vm.modelReadyPromise;
            if (!vm.session) throw new Error('モデルを読み込めませんでした。');
            vm.outputAA.width = width;

            for (let i = 0; i < total; i++) {
                if (stopRequested) break;
                const item = files[i];
                const txtName = item.name.replace(/\.png$/i, '.txt');
                setStatus(`[${i + 1}/${total}] ${item.name} を処理中...`);

                try {
                    if ($('deepaa-batch-skip').checked) {
                        try {
                            await outputDirectory.getFileHandle(txtName, { create: false });
                            skipped++;
                            setProgress((i + 1) / total * 100);
                            setStatus(`[${i + 1}/${total}] ${txtName} は既に存在するためスキップしました。`);
                            continue;
                        } catch (error) {
                            if (error.name !== 'NotFoundError') throw error;
                        }
                    }

                    const file = await item.handle.getFile();
                    const objectUrl = URL.createObjectURL(file);
                    let grayscaleUrl;
                    try {
                        grayscaleUrl = await vm.grayscale(objectUrl);
                    } finally {
                        URL.revokeObjectURL(objectUrl);
                    }
                    vm.grayscaleImage.URL = grayscaleUrl;
                    await new Promise((resolve) => setTimeout(resolve, 0));
                    await vm.convertAA();
                    const text = vm.resultAA.text;

                    const outputHandle = await outputDirectory.getFileHandle(txtName, { create: true });
                    const writable = await outputHandle.createWritable();
                    try {
                        await writable.write(text);
                    } finally {
                        await writable.close();
                    }
                    written++;
                } catch (error) {
                    errors.push(`${item.name}: ${error.message}`);
                    showErrors(errors);
                }

                setProgress((i + 1) / total * 100);
                await new Promise((resolve) => setTimeout(resolve, 0));
            }

            setStatus(`${stopRequested ? '中止しました。' : '完了しました。'} 出力: ${written}件 / スキップ: ${skipped}件 / エラー: ${errors.length}件`);
        } catch (error) {
            setStatus('一括変換を開始できませんでした: ' + error.message);
        } finally {
            running = false;
            stopRequested = false;
            setControls(false);
        }
    });

    stopButton.addEventListener('click', () => {
        stopRequested = true;
        setStatus('現在の画像の処理後に中止します...');
    });
})();
