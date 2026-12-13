# Mago - monitoramento em tempo real (SOMENTE LEITURA)
#
# Finalidade: ler, a cada poucos segundos, o uso e a frequencia da CPU, a memoria, o uso e a memoria de cada GPU
# e o desempenho e a temperatura de cada disco, e escrever UMA linha de JSON por leitura na saida padrao.
# Fica rodando ate o Mago encerrar o processo (ou ate -MaxSamples leituras, usado nos testes).
# O que NAO faz: nao altera nada, nao grava arquivos, nao acessa a rede, nao carrega drivers.
# Se a saida padrao for fechada (o Mago terminou), a proxima escrita falha e este script encerra sozinho.
#
# Fontes (todas do proprio Windows): classes WMI "Win32_PerfFormattedData_*" (os nomes nao sao traduzidos conforme o
# idioma do Windows, ao contrario do Get-Counter), Win32_OperatingSystem, Win32_Fan, Get-StorageReliabilityCounter.
# Temperatura da CPU e velocidade das ventoinhas da placa-mae NAO sao lidas: o Windows nao as informa de forma
# confiavel. Este script so conta quantas ventoinhas e zonas termicas o Windows lista, para a tela explicar o motivo.
#
# Chamado por src/main/monitor/source.ts, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.

param(
    [ValidateRange(1, 10)]
    [int]$IntervalSeconds = 2,
    [ValidateRange(0, 100000)]
    [int]$MaxSamples = 0
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

function Write-Line($Object) {
    [Console]::Out.WriteLine((ConvertTo-Json -InputObject $Object -Depth 8 -Compress))
    [Console]::Out.Flush()
}

function Format-Luid([uint64]$Value) {
    $high = [uint32]($Value -shr 32)
    $low = [uint32]($Value -band [uint64]4294967295)
    return ('0x{0:X8}_0x{1:X8}' -f $high, $low)
}

# Identificadores de adaptador dos contadores de GPU: "luid_0x00000000_0x0000F5DB_phys_0..." -> "0x00000000_0x0000F5DB".
function Read-LuidFromCounter([string]$Name) {
    if ($Name -match 'luid_0x([0-9A-Fa-f]{8})_0x([0-9A-Fa-f]{8})') {
        return ('0x{0}_0x{1}' -f $Matches[1].ToUpper(), $Matches[2].ToUpper())
    }
    return $null
}

# ---------- Informacoes lidas uma vez ----------

$logical = 0
try { $logical = [int](Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors } catch { }

$fanDevices = 0
try { $fanDevices = @(Get-CimInstance Win32_Fan).Count } catch { }

# O Windows lista zonas termicas ACPI, mas elas nao representam a temperatura do processador: so contamos.
$thermalZones = 0
try { $thermalZones = @(Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation).Count } catch { }

$adapters = @()
try {
    foreach ($v in @(Get-CimInstance Win32_VideoController)) {
        $pnp = [string]$v.PNPDeviceID
        $vendor = $null
        if ($pnp -match 'VEN_([0-9A-Fa-f]{4})') { $vendor = $Matches[1].ToUpper() }
        $luid = $null
        try {
            # Propriedade de dispositivo "Gpu_Luid": liga o adaptador aos contadores de GPU do Windows.
            $prop = Get-PnpDeviceProperty -InstanceId $pnp -KeyName '{60B193CB-5276-4D0F-96FC-F173ABAD3EC6} 2' -ErrorAction Stop
            if ($null -ne $prop -and $null -ne $prop.Data) { $luid = Format-Luid ([uint64]$prop.Data) }
        } catch { }
        $adapters += [ordered]@{ name = [string]$v.Name; vendorId = $vendor; luid = $luid }
    }
} catch { }

$diskInfo = @()
try {
    foreach ($d in @(Get-PhysicalDisk)) {
        $diskInfo += [ordered]@{ id = [string]$d.DeviceId; name = [string]$d.FriendlyName }
    }
} catch { }

Write-Line ([ordered]@{
    type = 'hello'
    version = 1
    logicalProcessors = $logical
    fanDevices = $fanDevices
    thermalZones = $thermalZones
    adapters = $adapters
    disks = $diskInfo
})

# ---------- Leituras de cada ciclo ----------

function Read-Cpu {
    $rows = @(Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation)
    $total = $rows | Where-Object { $_.Name -eq '_Total' } | Select-Object -First 1
    if ($null -eq $total) { throw 'O Windows nao devolveu a instancia _Total do contador de processador.' }
    $threads = @($rows | Where-Object { $_.Name -match '^[0-9]+,[0-9]+$' } | Sort-Object -Property @{ Expression = {
        $parts = $_.Name.Split(',')
        ([int]$parts[0]) * 1000 + ([int]$parts[1])
    } })
    return [ordered]@{
        ok = $true
        utility = [double]$total.PercentProcessorUtility
        performance = [double]$total.PercentProcessorPerformance
        frequency = [double]$total.ProcessorFrequency
        threads = @($threads | ForEach-Object { [ordered]@{ u = [double]$_.PercentProcessorUtility; p = [double]$_.PercentProcessorPerformance } })
    }
}

function Read-Memory {
    $os = Get-CimInstance Win32_OperatingSystem
    return [ordered]@{
        ok = $true
        totalKB = [double]$os.TotalVisibleMemorySize
        freeKB = [double]$os.FreePhysicalMemory
        virtualTotalKB = [double]$os.TotalVirtualMemorySize
        virtualFreeKB = [double]$os.FreeVirtualMemory
    }
}

# Uso de GPU como o Gerenciador de Tarefas: soma dos processos em cada motor; o adaptador mostra o motor mais ocupado.
function Read-Gpu {
    $mem = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory)
    $eng = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine)
    $byLuid = @{}
    foreach ($m in $mem) {
        $luid = Read-LuidFromCounter $m.Name
        if ($null -eq $luid) { continue }
        if (-not $byLuid.ContainsKey($luid)) { $byLuid[$luid] = [ordered]@{ luid = $luid; dedicatedBytes = 0.0; sharedBytes = 0.0; busyPct = $null; engine3dPct = $null } }
        $byLuid[$luid].dedicatedBytes = [double]$byLuid[$luid].dedicatedBytes + [double]$m.DedicatedUsage
        $byLuid[$luid].sharedBytes = [double]$byLuid[$luid].sharedBytes + [double]$m.SharedUsage
    }
    $engineSums = @{}
    foreach ($e in $eng) {
        if ($e.Name -match 'luid_0x([0-9A-Fa-f]{8})_0x([0-9A-Fa-f]{8})_phys_([0-9]+)_eng_([0-9]+)_engtype_(.+)$') {
            $luid = ('0x{0}_0x{1}' -f $Matches[1].ToUpper(), $Matches[2].ToUpper())
            $key = $luid + '|' + $Matches[3] + '|' + $Matches[4] + '|' + $Matches[5]
            $engineSums[$key] = [double]$engineSums[$key] + [double]$e.UtilizationPercentage
        }
    }
    foreach ($key in $engineSums.Keys) {
        $parts = $key.Split('|')
        $luid = $parts[0]
        if (-not $byLuid.ContainsKey($luid)) { $byLuid[$luid] = [ordered]@{ luid = $luid; dedicatedBytes = $null; sharedBytes = $null; busyPct = $null; engine3dPct = $null } }
        $value = [double]$engineSums[$key]
        if ($null -eq $byLuid[$luid].busyPct -or $value -gt $byLuid[$luid].busyPct) { $byLuid[$luid].busyPct = $value }
        if ($parts[3] -eq '3D' -and ($null -eq $byLuid[$luid].engine3dPct -or $value -gt $byLuid[$luid].engine3dPct)) { $byLuid[$luid].engine3dPct = $value }
    }
    return [ordered]@{ ok = $true; adapters = @($byLuid.Values) }
}

# A temperatura vem de Get-StorageReliabilityCounter, que e mais lento e muda devagar: lida a cada 5 ciclos.
$script:lastTemps = @{}
$script:tempError = $null
function Update-DiskTemperatures {
    $temps = @{}
    $problem = $null
    try {
        foreach ($pd in @(Get-PhysicalDisk)) {
            try {
                $counter = $pd | Get-StorageReliabilityCounter -ErrorAction Stop
                if ($null -ne $counter -and $null -ne $counter.Temperature) { $temps[[string]$pd.DeviceId] = [double]$counter.Temperature }
            } catch { $problem = $_.Exception.Message }
        }
    } catch { $problem = $_.Exception.Message }
    $script:lastTemps = $temps
    $script:tempError = $problem
}

function Read-Disks([bool]$RefreshTemperatures) {
    if ($RefreshTemperatures) { Update-DiskTemperatures }
    $rows = @(Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk | Where-Object { $_.Name -ne '_Total' })
    $items = @()
    foreach ($r in $rows) {
        if ($r.Name -notmatch '^([0-9]+)\s*(.*)$') { continue }
        $id = $Matches[1]
        $volumes = $Matches[2].Trim()
        $temp = $null
        if ($script:lastTemps.ContainsKey($id)) { $temp = [double]$script:lastTemps[$id] }
        $items += [ordered]@{
            id = $id
            volumes = $volumes
            busyPct = [double]$r.PercentDiskTime
            readBps = [double]$r.DiskReadBytesPersec
            writeBps = [double]$r.DiskWriteBytesPersec
            queue = [double]$r.CurrentDiskQueueLength
            tempC = $temp
        }
    }
    return [ordered]@{ ok = $true; items = $items; tempError = $script:tempError }
}

# ---------- Laco principal ----------

$self = [System.Diagnostics.Process]::GetCurrentProcess()
$lastSelfCpu = $self.TotalProcessorTime.TotalSeconds
$lastSelfAt = [DateTime]::UtcNow
$count = 0

while ($true) {
    $tickStart = [DateTime]::UtcNow
    $line = [ordered]@{ type = 'sample'; t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

    try { $line.cpu = Read-Cpu } catch { $line.cpu = [ordered]@{ ok = $false; error = $_.Exception.Message } }
    try { $line.memory = Read-Memory } catch { $line.memory = [ordered]@{ ok = $false; error = $_.Exception.Message } }
    try { $line.gpu = Read-Gpu } catch { $line.gpu = [ordered]@{ ok = $false; error = $_.Exception.Message } }
    try { $line.disks = Read-Disks (($count % 5) -eq 0) } catch { $line.disks = [ordered]@{ ok = $false; error = $_.Exception.Message } }

    # Quanto o proprio leitor consumiu desde o ciclo anterior (% de UM nucleo). Nao inclui o servico WMI do Windows.
    $self.Refresh()
    $nowCpu = $self.TotalProcessorTime.TotalSeconds
    $nowAt = [DateTime]::UtcNow
    $wall = ($nowAt - $lastSelfAt).TotalSeconds
    if ($wall -gt 0.2) { $line.readerCpuPct = [math]::Round(100 * ($nowCpu - $lastSelfCpu) / $wall, 1) } else { $line.readerCpuPct = $null }
    $lastSelfCpu = $nowCpu
    $lastSelfAt = $nowAt
    # O primeiro ciclo inclui a partida do PowerShell e do WMI; so os seguintes medem o consumo em regime.
    if ($count -eq 0) { $line.readerCpuPct = $null }

    Write-Line $line
    $count++
    if ($MaxSamples -gt 0 -and $count -ge $MaxSamples) { break }

    $spent = ([DateTime]::UtcNow - $tickStart).TotalMilliseconds
    $wait = [int][math]::Max(200, ($IntervalSeconds * 1000) - $spent)
    Start-Sleep -Milliseconds $wait
}
