# Compila el instalador EXE (Inno Setup) con el JAR de escritorio.
# Requiere Inno Setup 6 (ISCC.exe). El icono multi-resolucion
# (packaging/windows/CreadorCraft.ico) va incluido en el repo, asi el
# instalador y los accesos directos SIEMPRE llevan icono (el runner de
# Windows no tiene ImageMagick y antes se compilaba sin ninguno).
param(
    [Parameter(Mandatory = $true)][string]$JarPath,
    [Parameter(Mandatory = $true)][string]$OutDir
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$jar = (Resolve-Path $JarPath).Path
$out = [IO.Path]::GetFullPath($OutDir)
New-Item -ItemType Directory -Force -Path $out | Out-Null

$versionDisplay = '1.0.0-beta'
$pom = Join-Path $root 'java\pom.xml'
if (Test-Path $pom) {
    $m = [regex]::Match((Get-Content -Raw $pom), '<version>([^<]+)</version>')
    if ($m.Success) { $versionDisplay = $m.Groups[1].Value.Trim() }
}
$versionNumeric = ($versionDisplay -split '-')[0]

# Icono .ico multi-resolucion: primero el del repo (generado con el
# resto de los iconos del packaging); como ultimo recurso se intenta
# regenerarlo con ImageMagick si existiera.
$icon = ''
$committedIco = Join-Path $PSScriptRoot 'CreadorCraft.ico'
if (Test-Path $committedIco) {
    $icon = $committedIco
} else {
    $png = Join-Path $root 'web\assets\icon.png'
    $ico = Join-Path $out 'CreadorCraft.ico'
    $magick = Get-Command magick -ErrorAction SilentlyContinue
    if (-not $magick) { $magick = Get-Command convert -ErrorAction SilentlyContinue }
    if ($magick -and (Test-Path $png)) {
        try {
            & $magick.Source $png -define 'icon:auto-resize=256,128,64,48,32,16' $ico | Out-Null
            if ((Test-Path $ico) -and ((Get-Item $ico).Length -gt 0)) { $icon = $ico }
        } catch { }
    }
}

$iscc = $null
$cmd = Get-Command iscc.exe -ErrorAction SilentlyContinue
if ($cmd) { $iscc = $cmd.Source }
if (-not $iscc) {
    foreach ($p in @(
        'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
        'C:\Program Files\Inno Setup 6\ISCC.exe'
    )) {
        if (Test-Path $p) { $iscc = $p; break }
    }
}
if (-not $iscc) { throw 'Inno Setup (ISCC.exe) no encontrado' }

$iss = Join-Path $PSScriptRoot 'CreadorCraft.iss'
$isccArgs = @(
    "/DAppVersion=$versionNumeric",
    "/DAppVersionDisplay=$versionDisplay",
    "/DJarFile=$jar",
    "/DOutputDir=$out"
)
if ($icon) { $isccArgs += "/DIconFile=$icon" }

& $iscc @isccArgs $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC fallo con codigo $LASTEXITCODE" }

$exe = Get-ChildItem -Path $out -Filter '*.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $exe) { throw 'No se genero ningun EXE' }
Write-Output "EXE: $($exe.FullName) ($($exe.Length) bytes)"
