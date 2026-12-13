# Mago - procura de atualizacoes do Windows (SOMENTE BUSCA; nada e baixado nem instalado)
#
# Finalidade: perguntar ao Windows Update Agent (API oficial do Windows) quais atualizacoes e drivers ele ainda NAO instalou,
# com o criterio padrao documentado pela Microsoft ("IsInstalled=0 and IsHidden=0"), e devolver so os METADADOS (titulo, KB,
# tipo, categorias, tamanho, se exige reiniciar, dados do driver).
# O que NAO faz: nao baixa, nao instala, nao desinstala, nao oculta, nao muda nenhuma configuracao e nao altera servico algum
# (a propria busca pode fazer o Windows iniciar o servico do Windows Update, como acontece quando alguem abre Configuracoes >
# Windows Update). Quem se conecta e o Windows, ao servico de atualizacoes da Microsoft ou ao servidor da organizacao, se houver.
#
# Chamado por src/main/updates/service.ts, que confere o hash SHA-256 deste arquivo antes de executa-lo e so o chama com a
# permissao da pessoa. Mantenha este arquivo somente em ASCII.

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$result = [ordered]@{ ok = $false; error = $null; hresult = $null; resultCode = $null; updates = @() }

function Convert-Date($v) {
    try { if ($null -ne $v) { return ([datetime]$v).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') } } catch { }
    return $null
}

try {
    $session = New-Object -ComObject Microsoft.Update.Session
    $searcher = $session.CreateUpdateSearcher()
    $found = $searcher.Search('IsInstalled=0 and IsHidden=0')
    $result.resultCode = [int]$found.ResultCode
    $list = @()
    $count = [math]::Min(100, [int]$found.Updates.Count)
    for ($i = 0; $i -lt $count; $i++) {
        $u = $found.Updates.Item($i)
        $kbs = @(); foreach ($k in $u.KBArticleIDs) { $kbs += [string]$k }
        $cats = @(); foreach ($c in $u.Categories) { $cats += [string]$c.Name }
        $item = [ordered]@{
            title = [string]$u.Title
            kb = $kbs
            type = [int]$u.Type
            categories = $cats
            sizeBytes = [double]$u.MaxDownloadSize
            downloaded = [bool]$u.IsDownloaded
            rebootRequired = [bool]$u.RebootRequired
            driver = $null
        }
        if ([int]$u.Type -eq 2) {
            $item.driver = [ordered]@{
                class = [string]$u.DriverClass
                manufacturer = [string]$u.DriverManufacturer
                provider = [string]$u.DriverProvider
                versionDate = (Convert-Date $u.DriverVerDate)
            }
        }
        $list += $item
    }
    $result.updates = $list
    $result.ok = $true
} catch {
    $result.error = $_.Exception.Message
    try { $result.hresult = ('0x{0:X8}' -f [uint32]$_.Exception.HResult) } catch { }
}

$result | ConvertTo-Json -Depth 8 -Compress
