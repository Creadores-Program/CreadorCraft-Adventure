# Descarga Zulu FX 8 JRE para Windows (x64 o x86) en modo silencioso.
# Compatible con Windows PowerShell 2.0+ (Windows 7 SP1). Si la descarga o
# la extraccion fallan, termina con codigo 1 sin mostrar errores.
$ErrorActionPreference = 'Stop'
try {
    $cache = Join-Path $env:LOCALAPPDATA 'CreadorCraftAdventure'
    $jre = Join-Path $cache 'jre'
    if (Test-Path (Join-Path $jre 'bin\javaw.exe')) { exit 0 }

    # Compatible con PowerShell 2.0 / .NET 3.5 (sin Is64BitOperatingSystem).
    $arch = 'win_i686'
    if ($env:PROCESSOR_ARCHITECTURE -eq 'AMD64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'AMD64') { $arch = 'win_x64' }

    $urls = @(
        "https://cdn.azul.com/zulu/bin/zulu8.98.0.201-ca-fx-jre8.0.514-$arch.zip",
        "https://cdn.azul.com/zulu/bin/zulu8.94.0.17-ca-fx-jre8.0.492-$arch.zip"
    )
    if ($env:CREADORCRAFT_JAVAFX_URLS) {
        $urls = $env:CREADORCRAFT_JAVAFX_URLS.Split(',')
    }

    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    } catch { }

    $zip = Join-Path $cache 'zulu-fx.zip'
    $extract = Join-Path $cache 'extract'

    foreach ($url in $urls) {
        $u = $url.Trim()
        if ($u -eq '') { continue }
        try {
            if (Test-Path $zip) { Remove-Item -Force $zip }
            $wc = New-Object Net.WebClient
            $wc.Headers.Add('User-Agent', 'CreadorCraftLauncher/1.0')
            $wc.DownloadFile($u, $zip)
            $info = Get-Item $zip
            if ($info.Length -lt 1000000) { throw 'archivo demasiado pequeno' }

            if (Test-Path $extract) { Remove-Item -Recurse -Force $extract }
            New-Item -ItemType Directory -Force -Path $extract | Out-Null

            # Shell.Application.CopyHere funciona en Windows 7 sin .NET 4.5.
            $shellApp = New-Object -ComObject Shell.Application
            $shellApp.NameSpace($extract).CopyHere($shellApp.NameSpace($zip).Items(), 0x14)

            $deadline = (Get-Date).AddSeconds(120)
            $javaw = $null
            do {
                Start-Sleep -Milliseconds 500
                $javaw = Get-ChildItem -Path $extract -Recurse -Filter 'javaw.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
            } while ($null -eq $javaw -and (Get-Date) -lt $deadline)
            if ($null -eq $javaw) { throw 'javaw.exe no encontrado tras extraer' }

            $homeDir = Split-Path (Split-Path $javaw.FullName -Parent) -Parent
            if (Test-Path $jre) { Remove-Item -Recurse -Force $jre }
            Move-Item -Path $homeDir -Destination $jre
            if (Test-Path (Join-Path $jre 'bin\javaw.exe')) {
                Set-Content -Path (Join-Path $jre '.ready') -Value 'ok'
                exit 0
            }
        } catch { }
    }
} catch { }
exit 1
