# Mago - coleta de drivers instalados (SOMENTE LEITURA)
#
# Finalidade: listar versao e data dos drivers que mais importam para o desempenho
# (video, rede, audio, armazenamento, Bluetooth e chipset AMD/Intel).
# O que NAO faz: nao altera nem instala drivers, nao grava arquivos, nao acessa a rede.
# Observacao: ela e separada das demais porque a consulta ao WMI de drivers e lenta.
#
# Chamado por src/main/scan/runner.ts, que confere o hash SHA-256 deste arquivo
# antes de executa-lo. Mantenha este arquivo somente em ASCII.

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$result = [ordered]@{ errors = @() }

function Format-Date($Value) {
    if ($null -eq $Value) { return $null }
    try { return ([datetime]$Value).ToUniversalTime().ToString('o') } catch { return $null }
}

try {
    $wanted = @('DISPLAY', 'NET', 'MEDIA', 'HDC', 'SCSIADAPTER', 'BLUETOOTH')
    $all = @(Get-CimInstance Win32_PnPSignedDriver)

    $main = @($all | Where-Object { $wanted -contains $_.DeviceClass -and $_.DeviceName })
    # Chipset: classe SYSTEM so dos fabricantes de plataforma, sem repetir a mesma versao.
    $chipset = @($all | Where-Object {
        $_.DeviceClass -eq 'SYSTEM' -and $_.DeviceName -and
        "$($_.Manufacturer)" -match '^(AMD|Advanced Micro Devices|Intel)'
    } | Sort-Object DriverVersion -Unique | Select-Object -First 20)

    $result.drivers = @(($main + $chipset) | ForEach-Object {
        [ordered]@{
            device       = $_.DeviceName
            category     = $_.DeviceClass
            manufacturer = $_.Manufacturer
            version      = $_.DriverVersion
            date         = Format-Date $_.DriverDate
            inf          = $_.InfName
        }
    })
} catch {
    $result.errors += [ordered]@{ section = 'drivers'; message = $_.Exception.Message }
}

$result | ConvertTo-Json -Depth 6 -Compress
