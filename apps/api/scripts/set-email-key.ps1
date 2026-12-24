# Puts a new Resend key into the production Supabase project, in the two places that send email:
#   1. Auth's SMTP password    (sign-in codes)
#   2. RESEND_API_KEY secret   (the waitlist-signup function's confirmation emails)
#
# Both keys are typed at hidden prompts. They are never printed, saved to disk or passed on a
# command line. The Resend key is tried against Resend first, and nothing changes if it fails.
#
#   powershell -ExecutionPolicy Bypass -File apps\api\scripts\set-email-key.ps1
#
# Keep this file ASCII: Windows PowerShell 5.1 misreads anything else without a BOM.

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$project = 'gxeanzjjbmfxsvzoxtak'
$api = "https://api.supabase.com/v1/projects/$project"

function Read-Hidden([string]$prompt) {
  $secure = Read-Host -Prompt $prompt -AsSecureString
  $plain = (New-Object System.Net.NetworkCredential('', $secure)).Password
  return $plain.Trim()
}

# What the server said about a failed request. PowerShell 5.1 often leaves ErrorDetails empty.
function Get-Reason($failure) {
  if ($failure.ErrorDetails -and $failure.ErrorDetails.Message) { return $failure.ErrorDetails.Message }
  $response = $failure.Exception.Response
  if ($response -and $response.PSObject.Methods['GetResponseStream']) {
    $stream = $response.GetResponseStream()
    if ($stream.CanSeek) { $stream.Position = 0 }
    $body = (New-Object System.IO.StreamReader($stream)).ReadToEnd()
    if ($body) { return $body }
  }
  return $failure.Exception.Message
}

function Stop-Here([string]$message) {
  Write-Host ''
  Write-Host $message -ForegroundColor Red
  exit 1
}

Write-Host 'Nothing shows while you paste. If Ctrl+V does nothing, right-click to paste, then press Enter.'
Write-Host ''

# --- The Resend key, tried before anything is changed ---
$resendKey = Read-Hidden 'Resend API key (starts re_)'
if ($resendKey -notmatch '^re_[A-Za-z0-9_]{10,}$') {
  Stop-Here 'That does not look like a Resend key. Nothing was changed. Run the command again.'
}

$fullAccess = $false
try {
  Invoke-RestMethod -Uri 'https://api.resend.com/domains' -Headers @{ Authorization = "Bearer $resendKey" } | Out-Null
  $fullAccess = $true
} catch {
  $reason = Get-Reason $_
  # A sending-only key may not list domains. This answer means the key is real.
  if ($reason -notmatch 'restricted_api_key') {
    Stop-Here "Resend did not accept that key. Nothing was changed. It said: $reason"
  }
}
if ($fullAccess) {
  Stop-Here 'That key has full access to your Resend account. Nothing was changed. Make one with Sending access only, and delete this one.'
}
Write-Host 'Resend accepts the key, and it can only send.' -ForegroundColor Green
Write-Host ''

# --- Supabase ---
$token = Read-Hidden 'Supabase access token (starts sbp_)'
if ($token -notmatch '^sbp_[A-Za-z0-9_]{10,}$') {
  Stop-Here 'That does not look like a Supabase access token. Nothing was changed. Run the command again.'
}
$headers = @{ Authorization = "Bearer $token" }

try {
  $auth = Invoke-RestMethod -Uri "$api/config/auth" -Headers $headers
} catch {
  Stop-Here "Supabase did not accept that token. Nothing was changed. It said: $(Get-Reason $_)"
}
Write-Host "Sign-in emails go through $($auth.smtp_host), from $($auth.smtp_admin_email)."
if ($auth.smtp_host -ne 'smtp.resend.com') {
  Stop-Here 'That is not Resend, so this key would not work there. Nothing was changed.'
}

$change = @{ smtp_pass = $resendKey }
if ($auth.smtp_user -ne 'resend') { $change.smtp_user = 'resend' }
try {
  Invoke-RestMethod -Method Patch -Uri "$api/config/auth" -Headers $headers -ContentType 'application/json' -Body ($change | ConvertTo-Json) | Out-Null
} catch {
  Stop-Here "The sign-in email key was not saved, and nothing else was changed. Supabase said: $(Get-Reason $_)"
}
Write-Host 'Saved for sign-in codes.' -ForegroundColor Green

$secret = ConvertTo-Json -InputObject @(@{ name = 'RESEND_API_KEY'; value = $resendKey })
try {
  Invoke-RestMethod -Method Post -Uri "$api/secrets" -Headers $headers -ContentType 'application/json' -Body $secret | Out-Null
} catch {
  Stop-Here "Sign-in codes are done, but the waitlist key was not saved. Supabase said: $(Get-Reason $_)"
}
Write-Host 'Saved for waitlist confirmations.' -ForegroundColor Green

Write-Host ''
Write-Host 'Done. Now delete the Supabase access token: https://supabase.com/dashboard/account/tokens'
