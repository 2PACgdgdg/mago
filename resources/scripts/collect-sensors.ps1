# Mago - amostragem de uso e frequencia (SOMENTE LEITURA)
#
# Finalidade: medir por alguns segundos o uso de CPU, frequencia, memoria, disco e os
# processos que mais usam CPU, para registrar a situacao do computador no momento da analise.
# O que NAO faz: nao altera nada, nao grava arquivos, nao acessa a rede.
# Os totais usam as classes WMI "Win32_PerfFormattedData_*" porque, ao contrario do
# Get-Counter, os nomes delas nao sao traduzidos conforme o idioma do Windows.
#
# Temperatura da CPU: o Windows nao a expoe de forma confiavel sem um driver de sensor,
# entao este script nao a informa (as zonas termicas ACPI nao representam a temperatura da CPU).
#
# Chamado por src/main/scan/runner.ts, que confere o hash SHA-256 deste arquivo
# antes de executa-lo. Mantenha este arquivo somente em ASCII.

param(
    [ValidateRange(1, 10)]
    [int]$Seconds = 3
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$result = [ordered]@{ errors = @() }

$utility = New-Object System.Collections.Generic.List[double]
$performance = New-Object System.Collections.Generic.List[double]
$frequency = New-Object System.Collections.Generic.List[double]
$memoryPct = New-Object System.Collections.Generic.List[double]
$memoryAvail = New-Object System.Collections.Generic.List[double]
$diskBusy = New-Object System.Collections.Generic.List[double]

# Instantaneo do tempo de CPU acumulado por processo (Id -> segundos). Processos protegidos sao ignorados.
function Get-CpuSnapshot {
    $snap = @{}
    foreach ($p in [System.Diagnostics.Process]::GetProcesses()) {
        try { $snap[$p.Id] = [pscustomobject]@{ Name = $p.ProcessName; Cpu = $p.TotalProcessorTime.TotalSeconds } } catch { }
    }
    return $snap
}

$logical = [int](Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
$startedAt = Get-Date
$before = Get-CpuSnapshot

try {
    for ($i = 0; $i -lt $Seconds; $i++) {
        Start-Sleep -Seconds 1
        $cpu = Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation -Filter "Name='_Total'"
        if ($cpu) {
            $utility.Add([double]$cpu.PercentProcessorUtility)
            $performance.Add([double]$cpu.PercentProcessorPerformance)
            $frequency.Add([double]$cpu.ProcessorFrequency)
        }
        $mem = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
        if ($mem) {
            $memoryPct.Add([double]$mem.PercentCommittedBytesInUse)
            $memoryAvail.Add([double]$mem.AvailableMBytes)
        }
        $disk = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'"
        if ($disk) { $diskBusy.Add([double]$disk.PercentDiskTime) }
    }
} catch {
    $result.errors += [ordered]@{ section = 'sensors'; message = $_.Exception.Message }
}

$elapsed = [math]::Max(0.5, ((Get-Date) - $startedAt).TotalSeconds)
$after = Get-CpuSnapshot

# Uso de CPU por nome de processo = variacao do tempo de CPU / (tempo decorrido x nucleos logicos).
$perName = @{}
foreach ($id in $after.Keys) {
    if ($before.ContainsKey($id)) {
        $delta = $after[$id].Cpu - $before[$id].Cpu
        if ($delta -gt 0) { $perName[$after[$id].Name] = [double]$perName[$after[$id].Name] + $delta }
    }
}
$top = @($perName.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 8 | ForEach-Object {
    [ordered]@{ name = $_.Key; cpuPct = [math]::Round(100 * $_.Value / ($elapsed * [math]::Max(1, $logical)), 1) }
})

function Get-Average($List) {
    if ($List.Count -eq 0) { return $null }
    return [math]::Round(($List | Measure-Object -Average).Average, 1)
}

$result.seconds = $Seconds
$result.cpuUtilityPct = Get-Average $utility
$result.cpuPerformancePct = Get-Average $performance
$result.cpuNominalMHz = Get-Average $frequency
$result.memoryCommittedPct = Get-Average $memoryPct
$result.memoryAvailableMB = Get-Average $memoryAvail
$result.diskBusyPct = Get-Average $diskBusy
$result.topCpu = $top

$result | ConvertTo-Json -Depth 6 -Compress
