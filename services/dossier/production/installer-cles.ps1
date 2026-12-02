[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][ValidatePattern('^[0-9a-f]{40}$')][string]$Revision,
    [string]$Archive
)
$ErrorActionPreference = 'Stop'
$nomArchive = 'Clementplane-cles-prod-2026-11-21-e864a481.asc'
$empreinteArchive = '3f53f16bbd82b2cc38cc34c946e6dd9041098347b1a0c49e1d6f92897a218dfd'
$empreinteImport = '72f151a1039d8d1739440e4e3b1336f1b4271a4bb78e058b08b8f74af848a090'

$gpg = Get-Command gpg.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
if (-not $gpg) {
    foreach ($racine in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
        if (-not $racine) { continue }
        foreach ($emplacement in @('GnuPG\bin\gpg.exe', 'Git\usr\bin\gpg.exe', 'Programs\Git\usr\bin\gpg.exe')) {
            $candidat = Join-Path $racine $emplacement
            if (Test-Path -LiteralPath $candidat -PathType Leaf) { $gpg = $candidat; break }
        }
        if ($gpg) { break }
    }
}
$null = Get-Command ssh.exe -CommandType Application -ErrorAction Stop
if (-not $Archive) {
    $telechargements = Join-Path $env:USERPROFILE 'Downloads'
    $copieLocale = Join-Path $telechargements $nomArchive
    if (Test-Path -LiteralPath $copieLocale -PathType Leaf) {
        $Archive = $copieLocale
    } else {
        Add-Type -AssemblyName System.Windows.Forms
        $choix = New-Object System.Windows.Forms.OpenFileDialog
        try {
            $choix.Filter = 'Archive Clementplane (*.asc)|*.asc'
            $choix.Title = "Choisis $nomArchive dans ton Dropbox ou tes telechargements"
            $choix.InitialDirectory = $telechargements
            if ($choix.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { return }
            $Archive = $choix.FileName
        } finally { $choix.Dispose() }
    }
}
$atelier = Join-Path ([System.IO.Path]::GetTempPath()) ('clementplane-remise-' + [Guid]::NewGuid().ToString('N'))
$null = [System.IO.Directory]::CreateDirectory($atelier)
$copieChiffree = Join-Path $atelier 'archive.asc'
try {
    [System.IO.File]::Copy((Get-Item -LiteralPath $Archive).FullName, $copieChiffree, $true)
    if ((Get-FileHash -LiteralPath $copieChiffree -Algorithm SHA256).Hash -ne $empreinteArchive) {
        throw "Le fichier ne correspond pas a l'archive de production verifiee. Aucun transfert lance."
    }
    if ($gpg) {
        Write-Host "Ouvre l'archive dans GnuPG avec sa phrase de passe sur ce PC."
        $donnees = & $gpg --no-symkey-cache --output - --decrypt $copieChiffree
    } else {
        # Version portable officielle, uniquement dans le dossier temporaire de ce processus.
        $plateforme = $env:PROCESSOR_ARCHITEW6432
        if (-not $plateforme) { $plateforme = $env:PROCESSOR_ARCHITECTURE }
        switch ($plateforme) {
            'AMD64' { $archNode = 'x64'; $sommeNode = '1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25' }
            'ARM64' { $archNode = 'arm64'; $sommeNode = 'b0cb4f8d5abca68fcdca28271d3971b0619e7d395e44141b0171149b8d54e77d' }
            default { throw 'Ce poste requiert GnuPG pour ouvrir cette archive.' }
        }
        Write-Host "Preparation du lecteur OpenPGP temporaire. Aucun logiciel a installer."
        $node = Join-Path $atelier 'node.exe'
        $pgp = Join-Path $atelier 'openpgp.cjs'
        $lecteur = Join-Path $atelier 'lire.cjs'
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v24.23.0/win-$archNode/node.exe" -OutFile $node
        Invoke-WebRequest -UseBasicParsing -Uri 'https://cdn.jsdelivr.net/npm/openpgp@6.3.3/dist/node/openpgp.min.cjs' -OutFile $pgp
        if ((Get-FileHash $node).Hash -ne $sommeNode -or
            (Get-FileHash $pgp).Hash -ne 'a415f645ecd9ec31d72bca3b908316fb4251bbabdf8396e63b9f51df72d99efb') {
            throw 'Empreinte du lecteur incorrecte. Aucun fichier ouvert.'
        }
        @'
const fs = require('node:fs');
const pgp = require('./openpgp.cjs');
async function ouvrir() {
    const secret = Buffer.from(fs.readFileSync(0, 'ascii').trim(), 'base64');
    try {
        const message = await pgp.readMessage({armoredMessage: fs.readFileSync(process.argv[2], 'utf8')});
        const result = await pgp.decrypt({message, passwords: [secret.toString('utf8')], format: 'utf8'});
        process.stdout.write(result.data);
    } finally { secret.fill(0); }
}
ouvrir().catch(() => { console.error("L'archive n'a pas pu etre ouverte."); process.exitCode = 1; });
'@ | Set-Content -LiteralPath $lecteur -Encoding ASCII
        $phrase = Read-Host "Phrase de passe de l'archive (saisie masquee sur ton PC)" -AsSecureString
        $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($phrase)
        try {
            $octets = [System.Text.Encoding]::UTF8.GetBytes([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr))
            $env:NODE_OPTIONS = $null
            $env:NODE_DEBUG = $null
            $donnees = [Convert]::ToBase64String($octets) | & $node --permission "--allow-fs-read=$atelier" $lecteur $copieChiffree
        } finally {
            if ($octets) { [Array]::Clear($octets, 0, $octets.Length) }
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
            $phrase.Dispose()
        }
    }
    if ($LASTEXITCODE -ne 0 -or -not $donnees) { throw "Le dechiffrement a echoue. Aucun transfert lance." }
    $url = "https://raw.githubusercontent.com/Macor77/clementplane/$Revision/services/dossier/production/recevoir_configuration.py"
    # La commande distante ne contient que la revision de code et son empreinte publique.
    $commande = 'set -eu; umask 077; f=$(mktemp); trap ''rm -f -- $f'' EXIT; curl -qfsSL --proto =https --proto-redir =https {0} -o $f; test $(sha256sum $f | cut -c1-64) = {1}; python3 $f' -f $url, $empreinteImport
    Write-Host "Connexion SSH au VPS documentaire. Saisis son mot de passe si demande."
    $donnees | ssh.exe -T -o StrictHostKeyChecking=yes root@193.168.145.206 $commande
    if ($LASTEXITCODE -ne 0) { throw 'Le VPS a interrompu la remise. Verifie la derniere ligne affichee.' }
} finally {
    $donnees = $null
    Remove-Item -LiteralPath $atelier -Force -Recurse
}
