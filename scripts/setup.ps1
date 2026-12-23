# Creates .env with random secrets. Run once from the project folder.
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"
if (Test-Path $envFile) { Write-Host ".env already exists"; exit 0 }
function New-Secret {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  -join ($bytes | ForEach-Object { $_.ToString("x2") })
}
@(
  "AI_MODE=mock",
  "JWT_ACCESS_SECRET=$(New-Secret)",
  "JWT_REFRESH_SECRET=$(New-Secret)",
  "OTP_PEPPER=$(New-Secret)",
  "LLM_MODEL=qwen2.5:7b",
  "ASR_MODEL=omniASR_LLM_300M",
  "GROQ_API_KEY=",
  "API_LANGS=urd,pnb,pus,snd",
  "AI_URL=",
  "AI_TOKEN="
) | Set-Content -Path $envFile -Encoding ascii
Write-Host ".env created"
