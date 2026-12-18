# iyzico sandbox payment flow, dot-sourced by server.ps1.
# Keep this file ASCII: Windows PowerShell misreads UTF-8 without a BOM.
Add-Type -AssemblyName System.Net.Http
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Products = @{ 'premium' = @{ name = 'Premium Uyelik (deneme)'; price = '100.00' } }
$Http = New-Object System.Net.Http.HttpClient
$Http.Timeout = [TimeSpan]::FromSeconds(30)

# ---------- settings: kept outside the project, secret encrypted for this Windows user ----------

function Save-IyzicoSettings([string]$ApiKey, [Security.SecureString]$SecretKey) {
  [void][IO.Directory]::CreateDirectory($DataDir)
  $json = @{ apiKey = $ApiKey; secretKey = (ConvertFrom-SecureString $SecretKey) } | ConvertTo-Json
  [IO.File]::WriteAllText((Join-Path $DataDir 'settings.json'), $json)
}

function Get-IyzicoSettings {
  $file = Join-Path $DataDir 'settings.json'
  if (-not [IO.File]::Exists($file)) { return $null }
  $saved = [IO.File]::ReadAllText($file) | ConvertFrom-Json
  $secure = ConvertTo-SecureString $saved.secretKey
  @{ apiKey = $saved.apiKey; secretKey = (New-Object Net.NetworkCredential '', $secure).Password }
}

function Invoke-IyzicoSetup {
  Write-Host 'iyzico SANDBOX anahtarlari (sandbox-merchant.iyzipay.com panelinden).'
  $apiKey = (Read-Host 'API Key').Trim()
  $secretKey = Read-Host 'Secret Key (yazarken gizlenir)' -AsSecureString
  if (-not $apiKey.StartsWith('sandbox-') -or -not (New-Object Net.NetworkCredential '', $secretKey).Password.StartsWith('sandbox-')) {
    Write-Host 'Kaydedilmedi: iki anahtar da "sandbox-" ile baslamali. Canli anahtar kullanma.'
    exit 1
  }
  Save-IyzicoSettings $apiKey $secretKey
  Write-Host "Kaydedildi: $DataDir"
}

# ---------- orders ----------

function Read-Orders {
  $file = Join-Path $DataDir 'orders.json'
  if (-not [IO.File]::Exists($file)) { return }
  $saved = [IO.File]::ReadAllText($file) | ConvertFrom-Json
  $saved
}

function Save-Orders {
  [void][IO.Directory]::CreateDirectory($DataDir)
  $file = Join-Path $DataDir 'orders.json'
  [IO.File]::WriteAllText("$file.tmp", (ConvertTo-Json -InputObject ([object[]]$script:Orders) -Depth 6))
  Move-Item -LiteralPath "$file.tmp" -Destination $file -Force
}

function Add-OrderEvent($Order, [string]$Code, [string]$Detail = '') {
  $Order.events = @($Order.events) + [pscustomobject]@{ code = $Code; detail = $Detail; at = [DateTime]::UtcNow.ToString('o') }
}

function Get-PublicOrder($Order) {
  $Order | Select-Object id, name, price, status, access, createdAt, events
}

# ---------- iyzico API ----------

function Get-HmacHex([string]$Text, [string]$Key) {
  $hmac = New-Object Security.Cryptography.HMACSHA256 (, [Text.Encoding]::UTF8.GetBytes($Key))
  try { -join ($hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)) | ForEach-Object { $_.ToString('x2') }) }
  finally { $hmac.Dispose() }
}

function Invoke-Iyzico([string]$Path, $Body, $Settings) {
  $json = ConvertTo-Json -InputObject $Body -Depth 6 -Compress
  $random = [Guid]::NewGuid().ToString('N')
  $signature = Get-HmacHex ($random + $Path + $json) $Settings.secretKey
  $authorization = "apiKey:$($Settings.apiKey)&randomKey:$random&signature:$signature"

  $request = New-Object System.Net.Http.HttpRequestMessage 'POST', ($IyzicoUrl + $Path)
  try {
    [void]$request.Headers.TryAddWithoutValidation('Authorization', 'IYZWSv2 ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($authorization)))
    $request.Headers.Add('x-iyzi-rnd', $random)
    $request.Content = New-Object System.Net.Http.StringContent $json, ([Text.Encoding]::UTF8), 'application/json'
    $response = $Http.SendAsync($request).GetAwaiter().GetResult()
    try {
      $text = [Text.Encoding]::UTF8.GetString($response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult())
      $text | ConvertFrom-Json
    } finally { $response.Dispose() }
  } finally { $request.Dispose() }
}

function Format-SignaturePrice($Value) {
  ([decimal]$Value).ToString('0.########', [Globalization.CultureInfo]::InvariantCulture)
}

function Test-ResultSignature($Result, [string]$SecretKey) {
  if (-not $Result.signature) { return $false }
  $fields = $Result.paymentStatus, $Result.paymentId, $Result.currency, $Result.basketId, $Result.conversationId,
    (Format-SignaturePrice $Result.paidPrice), (Format-SignaturePrice $Result.price), $Result.token
  (Get-HmacHex ($fields -join ':') $SecretKey) -eq $Result.signature
}

# ---------- flow ----------

function Start-Checkout([string]$ProductId, [string]$CallbackUrl, $Settings) {
  # The price always comes from the server, never from the browser.
  $product = $Products[$ProductId]
  if (-not $product) { return @{ code = 400; body = @{ error = 'unknown_product' } } }

  $order = [pscustomobject]@{
    id = [Guid]::NewGuid().ToString('N').Substring(0, 12); name = $product.name; price = $product.price
    status = 'pending'; access = $false; token = ''; paymentId = ''
    createdAt = [DateTime]::UtcNow.ToString('o'); events = @()
  }
  Add-OrderEvent $order 'created'
  $script:Orders = @($script:Orders) + $order
  Save-Orders

  $address = [ordered]@{ contactName = 'Test Kullanici'; city = 'Istanbul'; country = 'Turkey'; address = 'Test Mah. Deneme Sok. No:1' }
  # Sandbox-only sample buyer, no real personal data.
  $body = [ordered]@{
    locale = 'tr'; conversationId = $order.id; price = $order.price; paidPrice = $order.price; currency = 'TRY'
    basketId = $order.id; paymentGroup = 'PRODUCT'; callbackUrl = $CallbackUrl; enabledInstallments = @(1)
    buyer = [ordered]@{
      id = 'test-buyer'; name = 'Test'; surname = 'Kullanici'; identityNumber = '74300864791'; email = 'test@example.com'
      gsmNumber = '+905350000000'; registrationAddress = $address.address; city = 'Istanbul'; country = 'Turkey'; ip = '85.34.78.112'
    }
    shippingAddress = $address; billingAddress = $address
    basketItems = @([ordered]@{ id = $ProductId; name = $product.name; category1 = 'Uyelik'; itemType = 'VIRTUAL'; price = $order.price })
  }

  $problem = ''
  try {
    $result = Invoke-Iyzico '/payment/iyzipos/checkoutform/initialize/auth/ecom' $body $Settings
    if ($result.status -ne 'success') { $problem = "$($result.errorMessage) ($($result.errorCode))" }
    else {
      $page = [Uri]$result.paymentPageUrl
      if ($page.Scheme -ne 'https' -or -not $page.Host.EndsWith('.iyzipay.com')) { $problem = "unexpected payment page address: $($page.Host)" }
    }
  } catch { $problem = $_.Exception.GetBaseException().Message }

  if ($problem) {
    $order.status = 'failed'
    Add-OrderEvent $order 'init_failed' $problem
    Save-Orders
    return @{ code = 502; body = @{ error = 'init_failed'; detail = $problem } }
  }
  $order.token = $result.token
  Add-OrderEvent $order 'initialized'
  Save-Orders
  @{ code = 200; body = @{ paymentPageUrl = $result.paymentPageUrl } }
}

# Asks iyzico for the real result. Safe to call any number of times for the same order.
function Update-OrderFromIyzico($Order, [string]$Source, $Settings) {
  Add-OrderEvent $Order $Source
  if ($Order.status -eq 'paid') {
    Add-OrderEvent $Order 'duplicate'
    Save-Orders
    return
  }
  try {
    $result = Invoke-Iyzico '/payment/iyzipos/checkoutform/auth/ecom/detail' ([ordered]@{
      locale = 'tr'; conversationId = $Order.id; token = $Order.token }) $Settings
  } catch {
    Add-OrderEvent $Order 'query_failed' $_.Exception.GetBaseException().Message
    Save-Orders
    return
  }

  $message = if ($result.errorMessage) { "$($result.errorMessage) ($($result.errorCode))" } else { '' }
  if ($result.status -eq 'success' -and $result.paymentStatus -eq 'SUCCESS') {
    $matches_ = $result.token -ceq $Order.token -and $result.basketId -ceq $Order.id -and $result.currency -eq 'TRY' -and
      [decimal]$result.paidPrice -eq [decimal]$Order.price -and (Test-ResultSignature $result $Settings.secretKey)
    if (-not $matches_) {
      $Order.status = 'review'
      Add-OrderEvent $Order 'mismatch'
    } elseif ($result.fraudStatus -eq 1) {
      $Order.status = 'paid'
      $Order.paymentId = [string]$result.paymentId
      Add-OrderEvent $Order 'verified'
      $Order.access = $true
      Add-OrderEvent $Order 'delivered'
    } elseif ($result.fraudStatus -eq 0) {
      $Order.status = 'review'
      Add-OrderEvent $Order 'fraud_review'
    } else {
      $Order.status = 'failed'
      Add-OrderEvent $Order 'declined' 'fraudStatus -1'
    }
  } elseif ($result.paymentStatus -eq 'FAILURE') {
    $Order.status = 'failed'
    Add-OrderEvent $Order 'declined' $message
  } else {
    Add-OrderEvent $Order 'not_completed' $message
  }
  Save-Orders
}

# ---------- HTTP routes; returns @{ code; body } or @{ redirect }, or $null for static files ----------

function Read-RequestBody($Request) {
  if ($Request.ContentLength64 -gt 65536 -or $Request.ContentLength64 -lt 0) { return '' }
  $reader = New-Object IO.StreamReader $Request.InputStream, ([Text.Encoding]::UTF8)
  try { $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Invoke-PaymentRoute($Request, [string]$BaseUrl) {
  $route = "$($Request.HttpMethod) $($Request.Url.AbsolutePath)"
  if ($route -notmatch '^\w+ /(api|payment)/') { return $null }

  # A custom header cannot be sent cross-site without CORS approval, so other pages cannot trigger these.
  if ($route -like 'POST /api/*' -and $Request.Headers['X-Victoria'] -ne '1') { return @{ code = 403; body = @{ error = 'forbidden' } } }

  $settings = Get-IyzicoSettings
  if ($route -eq 'GET /api/status') {
    $recent = @($script:Orders | Select-Object -Last 5 | ForEach-Object { Get-PublicOrder $_ })
    [array]::Reverse($recent)
    return @{ code = 200; body = @{ configured = [bool]$settings; orders = $recent } }
  }
  if (-not $settings) { return @{ code = 409; body = @{ error = 'not_configured' } } }

  if ($route -eq 'POST /api/checkout') {
    $data = Read-RequestBody $Request | ConvertFrom-Json
    return Start-Checkout ([string]$data.productId) "${BaseUrl}payment/callback" $settings
  }
  if ($route -match '^POST /api/orders/([0-9a-f]{12})/check$') {
    $id = $Matches[1]
    $order = $script:Orders | Where-Object { $_.id -ceq $id -and $_.token } | Select-Object -First 1
    if (-not $order) { return @{ code = 404; body = @{ error = 'not_found' } } }
    Update-OrderFromIyzico $order 'manual_check' $settings
    return @{ code = 200; body = (Get-PublicOrder $order) }
  }
  if ($route -eq 'POST /payment/callback') {
    $form = Read-RequestBody $Request
    if ($form -notmatch '(?:^|&)token=([^&]+)') { return @{ code = 400; body = @{ error = 'missing_token' } } }
    $token = [Uri]::UnescapeDataString($Matches[1])
    $order = $script:Orders | Where-Object { $_.token -and $_.token -ceq $token } | Select-Object -First 1
    if (-not $order) { return @{ code = 404; body = @{ error = 'not_found' } } }
    Update-OrderFromIyzico $order 'callback' $settings
    return @{ redirect = "${BaseUrl}#/experiments/satin-alma/$($order.id)" }
  }
  @{ code = 404; body = @{ error = 'not_found' } }
}

$script:Orders = @(Read-Orders)
