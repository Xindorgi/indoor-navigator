using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.X509Certificates
# Создание локального корня и серверного сертификата (PowerShell 7).
param([Parameter(Mandatory)][ipaddress]$Address, [switch]$Renew)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $PSScriptRoot '../.lan-tls'
$server = Join-Path $dir 'server'
if ((Test-Path $dir) -and !$Renew) { throw 'Сертификаты уже существуют. Для замены укажите -Renew.' }
New-Item -ItemType Directory -Path $server -Force | Out-Null
$caKey = [RSA]::Create(3072)
$serverKey = [RSA]::Create(2048)
try {
    $ca = [CertificateRequest]::new('CN=Indoor Navigator Local CA', $caKey, 'SHA256', [RSASignaturePadding]::Pkcs1)
    $ca.CertificateExtensions.Add([X509BasicConstraintsExtension]::new($true,$true,0,$true))
    $ca.CertificateExtensions.Add([X509KeyUsageExtension]::new([X509KeyUsageFlags]::KeyCertSign,$true))
    $start = [DateTimeOffset]::UtcNow.AddMinutes(-5)
    $root = $ca.CreateSelfSigned($start,$start.AddYears(3))
    $req = [CertificateRequest]::new("CN=$Address", $serverKey, 'SHA256', [RSASignaturePadding]::Pkcs1)
    $san = [SubjectAlternativeNameBuilder]::new()
    $san.AddIpAddress($Address)
    $san.AddIpAddress([IPAddress]::Loopback)
    $req.CertificateExtensions.Add($san.Build())
    $req.CertificateExtensions.Add([X509BasicConstraintsExtension]::new($false,$false,0,$true))
    $req.CertificateExtensions.Add([X509KeyUsageExtension]::new([X509KeyUsageFlags]::DigitalSignature,$true))
    $oids = [OidCollection]::new()
    $null = $oids.Add([Oid]::new('1.3.6.1.5.5.7.3.1'))
    $req.CertificateExtensions.Add([X509EnhancedKeyUsageExtension]::new($oids,$false))
    $leaf = $req.Create($root,$start,$start.AddDays(180),[RandomNumberGenerator]::GetBytes(16))
    [IO.File]::WriteAllText((Join-Path $server 'key.pem'),$serverKey.ExportPkcs8PrivateKeyPem())
    [IO.File]::WriteAllText((Join-Path $server 'cert.pem'),$leaf.ExportCertificatePem())
    [IO.File]::WriteAllBytes((Join-Path $dir 'indoor-ca.cer'),$root.RawData)
    $root.GetCertHashString([HashAlgorithmName]::SHA256)
} finally {
    $serverKey.Dispose()
    $caKey.Dispose()
}
