# Mago - coleta de hardware (SOMENTE LEITURA)
#
# Finalidade: ler placa-mae, BIOS/UEFI, processador, memoria, placas de video e
# armazenamento e devolver tudo como um unico JSON na saida padrao.
# O que NAO faz: nao altera nada no sistema, nao grava arquivos, nao acessa a rede.
# O que NAO coleta: numeros de serie, enderecos MAC, nome do computador ou do usuario.
#
# Chamado por src/main/scan/runner.ts, que confere o hash SHA-256 deste arquivo
# antes de executa-lo. Mantenha este arquivo somente em ASCII.

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$result = [ordered]@{ errors = @() }

function Invoke-Section([string]$Name, [scriptblock]$Block) {
    try {
        $result[$Name] = & $Block
    } catch {
        $result.errors += [ordered]@{ section = $Name; message = $_.Exception.Message }
    }
}

function Format-Date($Value) {
    if ($null -eq $Value) { return $null }
    try { return ([datetime]$Value).ToUniversalTime().ToString('o') } catch { return $null }
}

function Get-RegValue([string]$Path, [string]$Name) {
    try { return (Get-ItemProperty -Path $Path -Name $Name -ErrorAction Stop).$Name } catch { return $null }
}

Invoke-Section 'context' {
    $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    [ordered]@{
        isElevated        = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
        powershellVersion = $PSVersionTable.PSVersion.ToString()
    }
}

Invoke-Section 'board' {
    $bb   = Get-CimInstance Win32_BaseBoard
    $bios = Get-CimInstance Win32_BIOS
    $cs   = Get-CimInstance Win32_ComputerSystem
    [ordered]@{
        manufacturer       = $bb.Manufacturer
        product            = $bb.Product
        version            = $bb.Version
        biosVendor         = $bios.Manufacturer
        biosVersion        = $bios.SMBIOSBIOSVersion
        biosReleaseDate    = Format-Date $bios.ReleaseDate
        systemManufacturer = $cs.Manufacturer
        systemModel        = $cs.Model
        firmwareType       = Get-RegValue 'HKLM:\SYSTEM\CurrentControlSet\Control' 'PEFirmwareType'
        secureBoot         = Get-RegValue 'HKLM:\SYSTEM\CurrentControlSet\Control\SecureBoot\State' 'UEFISecureBootEnabled'
    }
}

Invoke-Section 'platform' {
    $enclosure = Get-CimInstance Win32_SystemEnclosure | Select-Object -First 1
    [ordered]@{
        chassisTypes = @($enclosure.ChassisTypes)
        batteryCount = @(Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue).Count
    }
}

Invoke-Section 'cpu' {
    # Revisao do microcodigo, como o Windows a registra (bytes crus; a interpretacao e feita em TypeScript).
    $microcode = $null
    try {
        $bytes = (Get-ItemProperty -Path 'HKLM:\HARDWARE\DESCRIPTION\System\CentralProcessor\0' -Name 'Update Revision' -ErrorAction Stop).'Update Revision'
        if ($bytes -is [byte[]]) { $microcode = @($bytes | ForEach-Object { [int]$_ }) }
    } catch { }
    @(Get-CimInstance Win32_Processor | ForEach-Object {
        [ordered]@{
            name           = "$($_.Name)".Trim()
            manufacturer   = $_.Manufacturer
            description    = $_.Description
            cores          = $_.NumberOfCores
            logical        = $_.NumberOfLogicalProcessors
            maxClockMHz    = $_.MaxClockSpeed
            l2KB           = $_.L2CacheSize
            l3KB           = $_.L3CacheSize
            socket         = $_.SocketDesignation
            virtualization = $_.VirtualizationFirmwareEnabled
            microcodeBytes = $microcode
        }
    })
}

Invoke-Section 'memory' {
    $modules = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object {
        [ordered]@{
            locator         = $_.DeviceLocator
            bank            = $_.BankLabel
            capacityBytes   = [uint64]$_.Capacity
            speed           = $_.Speed
            configuredSpeed = $_.ConfiguredClockSpeed
            smbiosType      = $_.SMBIOSMemoryType
            manufacturer    = "$($_.Manufacturer)".Trim()
            partNumber      = "$($_.PartNumber)".Trim()
        }
    })
    $array = Get-CimInstance Win32_PhysicalMemoryArray | Select-Object -First 1
    $os    = Get-CimInstance Win32_OperatingSystem
    [ordered]@{
        modules        = $modules
        slots          = $array.MemoryDevices
        maxCapacityKB  = $array.MaxCapacityEx
        totalVisibleKB = $os.TotalVisibleMemorySize
    }
}

Invoke-Section 'gpu' {
    # AdapterRAM do WMI e um valor de 32 bits (trava em ~4 GB). O valor real, em 64 bits,
    # fica no registro da classe de video, gravado pelo proprio driver.
    $classKey = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
    $registry = @{}
    Get-ChildItem $classKey -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match '^\d{4}$' } | ForEach-Object {
        $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
        if ($p -and $p.DriverDesc) {
            $q = $p.'HardwareInformation.qwMemorySize'
            if ($q -isnot [long] -and $q -isnot [uint64] -and $q -isnot [int]) { $q = $null }
            $registry[[string]$p.DriverDesc] = $q
        }
    }
    @(Get-CimInstance Win32_VideoController | ForEach-Object {
        [ordered]@{
            name            = $_.Name
            pnpDeviceId     = $_.PNPDeviceID
            driverVersion   = $_.DriverVersion
            driverDate      = Format-Date $_.DriverDate
            adapterRamBytes = $_.AdapterRAM
            registryVramBytes = $registry[[string]$_.Name]
            horizontal      = $_.CurrentHorizontalResolution
            vertical        = $_.CurrentVerticalResolution
            refreshRate     = $_.CurrentRefreshRate
            status          = $_.Status
        }
    })
}

Invoke-Section 'storage' {
    $disks = @(Get-PhysicalDisk | ForEach-Object {
        $pd = $_
        $rel = $null
        try { $rel = $pd | Get-StorageReliabilityCounter -ErrorAction Stop } catch { }
        $disk = $null
        try { $disk = Get-Disk -Number $pd.DeviceId -ErrorAction Stop } catch { }
        [ordered]@{
            deviceId          = "$($pd.DeviceId)"
            friendlyName      = $pd.FriendlyName
            mediaType         = [string]$pd.MediaType
            busType           = [string]$pd.BusType
            healthStatus      = [string]$pd.HealthStatus
            operationalStatus = (@($pd.OperationalStatus) -join ',')
            sizeBytes         = $pd.Size
            partitionStyle    = $(if ($disk) { [string]$disk.PartitionStyle } else { $null })
            isSystem          = $(if ($disk) { [bool]($disk.IsSystem -or $disk.IsBoot) } else { $null })
            temperature       = $(if ($rel) { $rel.Temperature } else { $null })
            wear              = $(if ($rel) { $rel.Wear } else { $null })
            powerOnHours      = $(if ($rel) { $rel.PowerOnHours } else { $null })
        }
    })
    $volumes = @(Get-Volume | Where-Object { $_.DriveType -eq 'Fixed' -and $_.DriveLetter } | ForEach-Object {
        [ordered]@{
            letter     = [string]$_.DriveLetter
            fileSystem = $_.FileSystem
            sizeBytes  = $_.Size
            freeBytes  = $_.SizeRemaining
            health     = [string]$_.HealthStatus
        }
    })
    # DisableDeleteNotify = 0 significa que o TRIM esta ativo. Lemos so o numero (a frase muda com o idioma).
    $trim = $null
    try {
        $text = (& "$env:SystemRoot\System32\fsutil.exe" behavior query DisableDeleteNotify) -join "`n"
        $m = [regex]::Match($text, 'NTFS\s+DisableDeleteNotify\s*=\s*(\d)')
        if ($m.Success) { $trim = [int]$m.Groups[1].Value }
    } catch { }
    [ordered]@{ disks = $disks; volumes = $volumes; trimDisabled = $trim }
}

$result | ConvertTo-Json -Depth 8 -Compress
