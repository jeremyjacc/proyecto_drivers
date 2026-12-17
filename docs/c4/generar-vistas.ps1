$ErrorActionPreference = 'Stop'

$dotCmd = Get-Command dot -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
if (-not $dotCmd) {
  $candidatos = @(
    'C:\Program Files\Graphviz\bin\dot.exe',
    'C:\Program Files (x86)\Graphviz\bin\dot.exe'
  )
  $dotCmd = $candidatos | Where-Object { Test-Path $_ } | Select-Object -First 1
}

if (-not $dotCmd) {
  throw 'No se encontró Graphviz (dot.exe) en PATH ni en Program Files. Instálalo con: winget install graphviz'
}

foreach ($archivo in Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.dot' | Sort-Object Name) {
  foreach ($formato in @('svg', 'png')) {
    $salida = Join-Path $PSScriptRoot ($archivo.BaseName + '.' + $formato)
    & $dotCmd "-T$formato" $archivo.FullName -o $salida
    if ($LASTEXITCODE -ne 0) { throw "Graphviz falló en $($archivo.Name)." }
    Write-Output $salida
  }
}
