# Run from the extracted candidate on the operator's Windows PC, with Windows OpenSSH.
param([Parameter(Mandatory=$true)][ValidatePattern('^sb_publishable_[A-Za-z0-9_-]+$')][string]$ApiKey)
$ErrorActionPreference = 'Stop'
$server = 'root@193.168.145.206'
$keyFolder = Join-Path $env:USERPROFILE '.ssh'
New-Item $keyFolder -ItemType Directory -Force | Out-Null
$key = Join-Path $keyFolder 'clementplane-sauvegardes'
if (!(Test-Path $key) -and !(Test-Path "$key.pub")) {
    Write-Host "Choisis une phrase de passe pour la cle de recuperation. Conserve-la dans ton gestionnaire de mots de passe."
    & ssh-keygen -t ed25519 -C clementplane-sauvegardes -f $key
    if ($LASTEXITCODE -ne 0) { throw 'Creation de la cle interrompue.' }
}
if (!(Test-Path $key) -or !(Test-Path "$key.pub")) {
    throw 'Paire de cles incomplete. Retrouve la paire existante avant de continuer.'
}
$id = [guid]::NewGuid().ToString('N')
$temp = Join-Path ([System.IO.Path]::GetTempPath()) "clementplane-$id"
$archive = Join-Path $temp 'install.tgz'
try {
    New-Item $temp -ItemType Directory | Out-Null
    Copy-Item "$key.pub" (Join-Path $temp 'recipient.pub')
    [System.IO.File]::WriteAllText((Join-Path $temp 'apikey'), $ApiKey)
    $payload = Join-Path $temp 'backup'
    New-Item $payload -ItemType Directory | Out-Null
    foreach ($file in @('archive.py','source.py','prepare_token.py','install.sh','clementplane-dossier-backup.service','clementplane-dossier-backup.timer')) {
        Copy-Item (Join-Path $PSScriptRoot $file) $payload
    }
    & tar -czf $archive -C $temp backup recipient.pub apikey
    if ($LASTEXITCODE -ne 0) { throw 'Preparation du paquet impossible.' }
    & scp $archive "${server}:/root/clementplane-$id.tgz"
    if ($LASTEXITCODE -ne 0) { throw 'Transfert interrompu.' }
    # The archive contains only public material. Remote packaging paths use this invocation's GUID.
    $remoteDir = "/root/clementplane-$id"
    $remote = "set -eu; umask 077; mkdir $remoteDir; trap 'rm -rf -- $remoteDir $remoteDir.tgz' EXIT; tar -xzf $remoteDir.tgz -C $remoteDir; cd $remoteDir; bash backup/install.sh recipient.pub apikey"
    & ssh -t $server $remote
    if ($LASTEXITCODE -ne 0) { throw 'Preparation de la sauvegarde interrompue. Le script peut etre relance.' }
} finally {
    if (Test-Path $temp) { Remove-Item -Recurse -Force -LiteralPath $temp }
}
