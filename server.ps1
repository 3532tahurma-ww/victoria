# Local server for trying Victoria and the iyzico sandbox; needs only Windows PowerShell.
param(
  [int]$Port = 4173,
  [switch]$NoBrowser,
  [switch]$Setup,
  [string]$IyzicoUrl = 'https://sandbox-api.iyzipay.com',
  [string]$DataDir = (Join-Path $env:LOCALAPPDATA 'Victoria')
)

$root = $PSScriptRoot
. (Join-Path $root 'iyzico.ps1')
if ($Setup) { Invoke-IyzicoSetup; exit }
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'; '.webmanifest' = 'application/manifest+json'
  '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.webp' = 'image/webp'; '.woff2' = 'font/woff2'
}

$url = "http://localhost:$Port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
try { $listener.Start() } catch {
  Write-Host "Sunucu acilamadi, $Port portu kullanimda olabilir: $($_.Exception.Message)"
  exit 1
}

Write-Host "Victoria calisiyor: $url"
Write-Host 'Durdurmak icin bu pencereyi kapat veya Ctrl+C tusla.'
if (-not $NoBrowser) { Start-Process $url }

try {
  while ($listener.IsListening) {
    $task = $listener.GetContextAsync()
    while (-not $task.Wait(200)) { }
    $context = $task.Result
    $response = $context.Response
    try {
      $reply = Invoke-PaymentRoute $context.Request $url
      if ($reply) {
        $response.Headers.Add('Cache-Control', 'no-store')
        if ($reply.redirect) {
          $response.StatusCode = 303
          $response.RedirectLocation = $reply.redirect
        } else {
          $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $reply.body -Depth 6))
          $response.StatusCode = $reply.code
          $response.ContentType = $types['.json']
          $response.OutputStream.Write($bytes, 0, $bytes.Length)
        }
        continue
      }
      $path = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart('/')
      if (-not $path) { $path = 'index.html' }
      $file = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $path))
      $type = $types[[IO.Path]::GetExtension($file).ToLowerInvariant()]
      # Only known web file types inside the project are served.
      if ($type -and $file.StartsWith("$root\") -and [IO.File]::Exists($file)) {
        $bytes = [IO.File]::ReadAllBytes($file)
        $response.ContentType = $type
        $response.Headers.Add('Cache-Control', 'no-cache')
        $response.ContentLength64 = $bytes.Length
        if ($context.Request.HttpMethod -ne 'HEAD') { $response.OutputStream.Write($bytes, 0, $bytes.Length) }
      } else {
        $response.StatusCode = 404
      }
    } catch {
      Write-Host "Istek hatasi: $($_.Exception.Message)"
      try { $response.StatusCode = 500 } catch { }
    } finally {
      try { $response.Close() } catch { }
    }
  }
} finally {
  $listener.Close()
}
