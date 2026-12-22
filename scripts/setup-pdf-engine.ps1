param(
  [Parameter(Mandatory = $true)][string]$PythonExecutable,
  [string]$RuntimeRoot,
  # PaddleOCR-VL adds about 1 GB of torch and transformers, so it is opt-in and never reaches installers.
  [switch]$WithPaddleOcr
)
$ErrorActionPreference = 'Stop'
# Invoke-WebRequest manages about 20 KB/s here, where curl.exe (built into Windows 10 and later) reaches MB/s.
function Save-Url([string]$Uri, [string]$Path) {
  & curl.exe -fsSL --retry 3 -o $Path $Uri
  if ($LASTEXITCODE -ne 0) { throw ('Download failed: ' + $Uri) }
}
# Windows PowerShell leaves $PSScriptRoot empty inside param() under -File.
if (-not $RuntimeRoot) { $RuntimeRoot = Join-Path $PSScriptRoot '../.baglib-data/pdf-engine' }
$engineRoot = [IO.Path]::GetFullPath($RuntimeRoot)
New-Item -ItemType Directory -Path $engineRoot -Force | Out-Null
$venvRoot = Join-Path $engineRoot 'venv'
$enginePython = Join-Path $venvRoot 'Scripts/python.exe'
# requirements-ocr.txt holds CPython 3.12 wheels only.
$pythonVersion = (& $PythonExecutable -c 'import sys; print(sys.version_info[0], sys.version_info[1], sep=chr(46))').Trim()
if ($pythonVersion -ne '3.12') { throw ('Python 3.12 is required, found ' + $pythonVersion + '.') }
if (-not (Test-Path -LiteralPath $enginePython)) {
  & $PythonExecutable -m venv $venvRoot
  if ($LASTEXITCODE -ne 0) { throw 'Python virtual environment creation failed.' }
}
& $enginePython -m pip install -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'PDF dependency installation failed.' }
& $enginePython -m pip install --require-hashes -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements-shaping.txt')
if ($LASTEXITCODE -ne 0) { throw 'PDF shaping dependency installation failed.' }
$tessdataRoot = Join-Path $engineRoot 'tessdata'
New-Item -ItemType Directory -Path $tessdataRoot -Force | Out-Null
$models = @{
  'ara' = 'e3206d3dc87fd50c24a0fb9f01838615911d25168f4e64415244b67d2bb3e729'
  'eng' = '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2'
}
foreach ($model in $models.Keys) {
  $target = Join-Path $tessdataRoot ($model + '.traineddata')
  if (-not (Test-Path -LiteralPath $target) -or (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant() -ne $models[$model]) {
    $temporary = Join-Path $tessdataRoot ($model + '.download-' + [guid]::NewGuid().ToString('N'))
    try {
      Save-Url ('https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/' + $model + '.traineddata') $temporary
      if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant() -ne $models[$model]) { throw 'OCR model checksum mismatch; inspect upstream changes before updating pins.' }
      Move-Item -LiteralPath $temporary -Destination $target -Force
    } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary } }
  }
}
Save-Url 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/LICENSE' (Join-Path $tessdataRoot 'LICENSE')
# Poppler supplies pdftohtml, which Stirling needs for its HTML and Markdown exports.
$popplerRoot = Join-Path $engineRoot 'poppler'
if (-not (Test-Path -LiteralPath (Join-Path $popplerRoot 'poppler-26.09.0/Library/bin/pdftohtml.exe'))) {
  $temporary = Join-Path $engineRoot ('poppler.download-' + [guid]::NewGuid().ToString('N') + '.zip')
  try {
    Save-Url 'https://github.com/oschwartz10612/poppler-windows/releases/download/v26.09.0-0/Release-26.09.0-0.zip' $temporary
    if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant() -ne '7a6f256a0ddf7536182246a5733331bf4677cbcc34f4663774947ad34556c8d0') { throw 'Poppler checksum mismatch; inspect upstream changes before updating the pin.' }
    Expand-Archive -LiteralPath $temporary -DestinationPath $popplerRoot -Force
  } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary } }
}
# WeasyPrint renders HTML, Markdown, email and URL conversions, clipped PDFs and reader exports.
$weasyPrintRoot = Join-Path $engineRoot 'weasyprint'
if (-not (Test-Path -LiteralPath (Join-Path $weasyPrintRoot 'weasyprint.exe'))) {
  $temporary = Join-Path $engineRoot ('weasyprint.download-' + [guid]::NewGuid().ToString('N') + '.zip')
  $extracted = Join-Path $engineRoot ('weasyprint.extract-' + [guid]::NewGuid().ToString('N'))
  try {
    Save-Url 'https://github.com/Kozea/WeasyPrint/releases/download/v70.0/weasyprint-windows-onedir.zip' $temporary
    if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant() -ne 'ab1151f210b4e6bb7aa7a79e91a67e8ddb760094c107bfda55241b6aaefe7d53') { throw 'WeasyPrint checksum mismatch; inspect upstream changes before updating the pin.' }
    Expand-Archive -LiteralPath $temporary -DestinationPath $extracted -Force
    Move-Item -LiteralPath (Join-Path $extracted 'onedir/weasyprint') -Destination $weasyPrintRoot
  } finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
    if (Test-Path -LiteralPath $extracted) { Remove-Item -LiteralPath $extracted -Recurse }
  }
}
# OCRmyPDF and its dependencies, locked to Windows x64 wheels for CPython 3.12.
& $enginePython -m pip install --require-hashes -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements-ocr.txt')
if ($LASTEXITCODE -ne 0) { throw 'OCRmyPDF installation failed.' }
if ($WithPaddleOcr) {
  & $enginePython -m pip install -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements-paddle.txt')
  if ($LASTEXITCODE -ne 0) { throw 'PaddleOCR-VL dependency installation failed.' }
}

# Downloads a pinned zip, checks it and hands the extracted folder to $Install.
function Expand-Pinned([string]$Name, [string]$Uri, [string]$Sha256, [scriptblock]$Install) {
  $temporary = Join-Path $engineRoot ($Name + '.download-' + [guid]::NewGuid().ToString('N') + '.zip')
  $extracted = Join-Path $engineRoot ($Name + '.extract-' + [guid]::NewGuid().ToString('N'))
  try {
    Save-Url $Uri $temporary
    if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Sha256) { throw ($Name + ' checksum mismatch; inspect upstream changes before updating the pin.') }
    Expand-Archive -LiteralPath $temporary -DestinationPath $extracted -Force
    & $Install $extracted
  } finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
    if (Test-Path -LiteralPath $extracted) { Remove-Item -LiteralPath $extracted -Recurse }
  }
}

# Stirling 3.2.2 needs Java 25. The JRE and the jar both come from their official GitHub releases.
$javaRoot = Join-Path $engineRoot 'java'
if (-not (Test-Path -LiteralPath (Join-Path $javaRoot 'jdk-25.0.5+8-jre/bin/java.exe'))) {
  New-Item -ItemType Directory -Path $javaRoot -Force | Out-Null
  Expand-Pinned 'java' 'https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5%2B8/OpenJDK25U-jre_x64_windows_hotspot_25.0.5_8.zip' 'da78d54a2fcdbba1e92d5e3f07dd30236f96297891c4a21a781c3f38f5c0beae' {
    param($folder)
    Move-Item -LiteralPath (Join-Path $folder 'jdk-25.0.5+8-jre') -Destination $javaRoot
  }
}
$stirlingRoot = Join-Path $engineRoot 'stirling'
$stirlingJar = Join-Path $stirlingRoot 'Stirling-PDF-server.jar'
$stirlingSha256 = '370a4218624fa4b3cf5460c886f03de01bfcfd2d4893009202a81e53b5f3344d'
if (-not (Test-Path -LiteralPath $stirlingJar) -or (Get-FileHash -LiteralPath $stirlingJar -Algorithm SHA256).Hash.ToLowerInvariant() -ne $stirlingSha256) {
  New-Item -ItemType Directory -Path $stirlingRoot -Force | Out-Null
  $temporary = Join-Path $stirlingRoot ('server.download-' + [guid]::NewGuid().ToString('N'))
  try {
    Save-Url 'https://github.com/Stirling-Tools/Stirling-PDF/releases/download/v3.2.2/Stirling-PDF-server.jar' $temporary
    if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant() -ne $stirlingSha256) { throw 'Stirling checksum mismatch; inspect upstream changes before updating the pin.' }
    Move-Item -LiteralPath $temporary -Destination $stirlingJar -Force
  } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary } }
}

# A venv keeps the absolute path of its base Python, so installers carry the embeddable build instead.
$embeddedRoot = Join-Path $engineRoot 'python'
if (-not (Test-Path -LiteralPath (Join-Path $embeddedRoot 'python.exe'))) {
  Expand-Pinned 'python' 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip' '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3' {
    param($folder)
    Move-Item -LiteralPath $folder -Destination $embeddedRoot
  }
  Add-Content -LiteralPath (Join-Path $embeddedRoot 'python312._pth') -Value "Lib\site-packages`nimport site"
}
$embeddedPackages = Join-Path $embeddedRoot 'Lib/site-packages'
& $enginePython -m pip install --upgrade --target $embeddedPackages -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Embedded PDF dependency installation failed.' }
& $enginePython -m pip install --upgrade --target $embeddedPackages --require-hashes -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements-shaping.txt')
if ($LASTEXITCODE -ne 0) { throw 'Embedded PDF shaping dependency installation failed.' }
& $enginePython -m pip install --upgrade --target $embeddedPackages --require-hashes -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements-ocr.txt')
if ($LASTEXITCODE -ne 0) { throw 'Embedded OCRmyPDF installation failed.' }
& $enginePython (Join-Path $PSScriptRoot 'make-portable-launcher.py') (Join-Path $venvRoot 'Scripts/ocrmypdf.exe') (Join-Path $embeddedRoot 'ocrmypdf.exe')
if ($LASTEXITCODE -ne 0) { throw 'OCRmyPDF launcher creation failed.' }

# Runs a pinned NSIS installer without elevation, so it cannot touch machine settings or the system PATH.
function Install-Pinned([string]$Name, [string]$Uri, [string]$Sha256, [string[]]$Arguments) {
  $temporary = Join-Path $engineRoot ($Name + '.download-' + [guid]::NewGuid().ToString('N') + '.exe')
  try {
    Save-Url $Uri $temporary
    if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Sha256) { throw ($Name + ' checksum mismatch; inspect upstream changes before updating the pin.') }
    $env:__COMPAT_LAYER = 'RunAsInvoker'
    $installer = Start-Process -FilePath $temporary -ArgumentList $Arguments -PassThru
    # Ghostscript's silent installer can keep its window open after it finishes.
    if (-not $installer.WaitForExit(180000)) { Stop-Process -Id $installer.Id -Force }
  } finally {
    Remove-Item Env:__COMPAT_LAYER -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
  }
}

# OCRmyPDF needs Ghostscript on Windows. Stirling looks for a command named gs, which this installer does not create.
$ghostscriptBin = Join-Path $engineRoot 'ghostscript/bin'
if (-not (Test-Path -LiteralPath (Join-Path $ghostscriptBin 'gswin64c.exe'))) {
  Install-Pinned 'ghostscript' 'https://github.com/ArtifexSoftware/ghostpdl-downloads/releases/download/gs10080/gs10080w64.exe' '52a91b8bf09298788d7a57b9206127026c23eacd75405f0a131e26dc381dce50' @('/S', ('/D=' + (Join-Path $engineRoot 'ghostscript')))
  if (-not (Test-Path -LiteralPath (Join-Path $ghostscriptBin 'gswin64c.exe'))) { throw 'Ghostscript installation failed.' }
}
if (-not (Test-Path -LiteralPath (Join-Path $ghostscriptBin 'gs.exe'))) { Copy-Item -LiteralPath (Join-Path $ghostscriptBin 'gswin64c.exe') -Destination (Join-Path $ghostscriptBin 'gs.exe') }

# UB Mannheim's Windows build. Unelevated, it ignores /D and installs for the current user, so it is moved afterwards.
$tesseractRoot = Join-Path $engineRoot 'tesseract'
if (-not (Test-Path -LiteralPath (Join-Path $tesseractRoot 'tesseract.exe'))) {
  $userInstall = Join-Path $env:LOCALAPPDATA 'Programs/Tesseract-OCR'
  if (Test-Path -LiteralPath $userInstall) { throw ('Tesseract already exists at ' + $userInstall + '; copy it to ' + $tesseractRoot + ' or remove it first.') }
  Install-Pinned 'tesseract' 'https://github.com/UB-Mannheim/tesseract/releases/download/v5.4.0.20240606/tesseract-ocr-w64-setup-5.4.0.20240606.exe' 'c885fff6998e0608ba4bb8ab51436e1c6775c2bafc2559a19b423e18678b60c9' @('/S')
  if (-not (Test-Path -LiteralPath (Join-Path $userInstall 'tesseract.exe'))) { throw 'Tesseract installation failed.' }
  Move-Item -LiteralPath $userInstall -Destination $tesseractRoot
}

# Tesseract reads its hocr config from the language folder, so it needs more than the language files.
$bestRoot = Join-Path $engineRoot 'ocr-best'
New-Item -ItemType Directory -Path $bestRoot -Force | Out-Null
$bestArabic = Join-Path $bestRoot 'ara.traineddata'
$bestArabicSha256 = 'ab9d157d8e38ca00e7e39c7d5363a5239e053f5b0dbdb3167dde9d8124335896'
if (-not (Test-Path -LiteralPath $bestArabic) -or (Get-FileHash -LiteralPath $bestArabic -Algorithm SHA256).Hash.ToLowerInvariant() -ne $bestArabicSha256) {
  $temporary = Join-Path $bestRoot ('ara.download-' + [guid]::NewGuid().ToString('N'))
  try {
    Save-Url 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/main/ara.traineddata' $temporary
    if ((Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant() -ne $bestArabicSha256) { throw 'OCR model checksum mismatch; inspect upstream changes before updating pins.' }
    Move-Item -LiteralPath $temporary -Destination $bestArabic -Force
  } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary } }
}
Copy-Item -LiteralPath (Join-Path $tessdataRoot 'eng.traineddata') -Destination $bestRoot -Force
foreach ($item in 'configs', 'tessconfigs', 'osd.traineddata', 'pdf.ttf') { Copy-Item -LiteralPath (Join-Path $tesseractRoot ('tessdata/' + $item)) -Destination $bestRoot -Recurse -Force }
# KEY-688: keep only the libraries tesseract.exe loads and drop their debugging data (160 MB -> 21 MB shipped, same text).
& $enginePython (Join-Path $PSScriptRoot 'trim-tesseract.py') $tesseractRoot
if ($LASTEXITCODE -ne 0) { throw 'Tesseract trim failed.' }

# KEY-688: Waraqa reads Arabic pages. Its packages go into the venv and the embedded Python; its models come from a
# pinned Hugging Face commit and are checked by SHA-256. The layout model is stored with float16 weights: 86 MB
# instead of 172 MB, and byte-identical text on all 18 benchmark pages.
& $enginePython -m pip install --no-deps --require-hashes -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements-waraqa.txt')
if ($LASTEXITCODE -ne 0) { throw 'Waraqa installation failed.' }
& $enginePython -m pip install --upgrade --no-deps --target $embeddedPackages --require-hashes -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements-waraqa.txt')
if ($LASTEXITCODE -ne 0) { throw 'Embedded Waraqa installation failed.' }
# OpenCV's video plug-in (41 MB) is loaded only to open video files; Waraqa reads still images, so it is not shipped.
# It kept the Windows installer over its 2 GB limit (KEY-688, 2026-12-21).
Get-ChildItem -LiteralPath (Join-Path $embeddedPackages 'cv2') -Filter 'opencv_videoio_ffmpeg*.dll' -ErrorAction SilentlyContinue | Remove-Item -Force
$waraqaRoot = Join-Path $engineRoot 'waraqa'
$waraqaSource = 'https://huggingface.co/ieasybooks-org/waraqa/resolve/e4832897906b6de6fdbe4245653031ddc70ede33/'
function Test-Sha256([string]$Path, [string]$Sha256) {
  (Test-Path -LiteralPath $Path) -and (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -eq $Sha256
}
function Save-WaraqaFile([string]$Name, [string]$Sha256, [string]$Target) {
  New-Item -ItemType Directory -Path (Split-Path -Parent $Target) -Force | Out-Null
  $temporary = $Target + '.download-' + [guid]::NewGuid().ToString('N')
  try {
    Save-Url ($waraqaSource + $Name) $temporary
    if (-not (Test-Sha256 $temporary $Sha256)) { throw ('Waraqa model checksum mismatch: ' + $Name) }
    Move-Item -LiteralPath $temporary -Destination $Target -Force
  } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary } }
}
$waraqaModels = [ordered]@{
  'models/v1-int8.onnx' = '37acb6288f5d557b0dbf16cbd864baa7aedd6cd10e630fbf8f4f2b5ce5b9f8a6'
  'book/lines.onnx' = '6e58ad7b36ebe196f8dfabc26bb5a47e2dde247d8aba0c084149a00ef67af85e'
  'book/couplets.onnx' = 'dde9a28ca81d40702cce02293f76321425727a976eb74cddb74b15693f649139'
  'book/english.onnx' = '4fe33db7096d5f684c4432f857f395c82a6cdfae783bee493aff207ee1e888fb'
  'book/tables.onnx' = 'd57a942af6a2f57d6a4a0372573c696a2379bf5857c45e2ac69993f3b334514b'
}
foreach ($model in $waraqaModels.GetEnumerator()) {
  $target = Join-Path $waraqaRoot $model.Key
  if (-not (Test-Sha256 $target $model.Value)) { Save-WaraqaFile $model.Key $model.Value $target }
}
$compactLayout = Join-Path $waraqaRoot 'book/layout.onnx'
$compactLayoutSha256 = '9d66a11bbda81117a731f98e145d27cb340e661a795577399f40c423d2afc4e7'
if (-not (Test-Sha256 $compactLayout $compactLayoutSha256)) {
  $fullLayout = Join-Path $waraqaRoot 'layout-full.onnx'
  try {
    Save-WaraqaFile 'book/layout.onnx' '5ce841cb310364d095f77e3093f5c105f87ee31292b3699cc8827713740b399e' $fullLayout
    & $enginePython -m pip install --no-deps --require-hashes -r (Join-Path $PSScriptRoot '../assets/pdf-editor/requirements-model-tools.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Model tools installation failed.' }
    & $enginePython (Join-Path $PSScriptRoot 'waraqa-fp16-weights.py') $fullLayout $compactLayout
    if ($LASTEXITCODE -ne 0 -or -not (Test-Sha256 $compactLayout $compactLayoutSha256)) { throw 'Waraqa layout conversion did not give the pinned file.' }
  } finally { if (Test-Path -LiteralPath $fullLayout) { Remove-Item -LiteralPath $fullLayout } }
}
# Apache-2.0 asks for the licence and NOTICE to travel with the models.
Copy-Item -Path (Join-Path $venvRoot 'Lib/site-packages/waraqa-0.1.2.dist-info/licenses/*') -Destination $waraqaRoot -Force
Write-Output ('PDF runtime provisioned at: ' + $engineRoot)
Write-Output 'veraPDF must be provisioned separately for standards validation. No account sign-in was performed.'
