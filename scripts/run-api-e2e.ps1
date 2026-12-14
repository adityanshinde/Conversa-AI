$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$parent = Split-Path -Parent $root

# Same lookup order as the API: explicit file, api\.env, repo .env, parent .env.
# Only values missing from the shell are filled in.
$envFiles = @(
    $env:CONVERSA_ENV_FILE,
    (Join-Path $root 'api\.env'),
    (Join-Path $root '.env'),
    (Join-Path $parent '.env')
) | Where-Object { $_ -and (Test-Path $_) }

foreach ($file in $envFiles) {
    foreach ($line in Get-Content $file) {
        $trimmed = $line.Trim()
        if ($trimmed.Length -eq 0 -or $trimmed.StartsWith('#')) { continue }
        $separator = $trimmed.IndexOf('=')
        if ($separator -le 0) { continue }
        $key = $trimmed.Substring(0, $separator).Trim()
        $value = $trimmed.Substring($separator + 1).Trim().Trim('"')
        if (-not [Environment]::GetEnvironmentVariable($key)) {
            [Environment]::SetEnvironmentVariable($key, $value)
        }
    }
}

$databaseUrl = $env:CONVERSA_DATABASE_URL
if (-not $databaseUrl) { $databaseUrl = $env:DATABASE_URL }
if (-not $databaseUrl) {
    throw 'DATABASE_URL is required. Put it in api\.env, the repo .env, the parent .env, or the shell.'
}
if ($databaseUrl -match '-pooler\.') {
    throw 'Use the direct (non-pooled) Neon URL for migrations and end-to-end runs.'
}

# Only the dedicated end-to-end database is ever recreated. Existing application databases
# (neondb) and the development demo database (conversa_dev) are never touched.
$env:CONVERSA_DATABASE_URL = $databaseUrl
$env:CONVERSA_DB_NAME = 'conversa_e2e'

Set-Location $root

# Drop conversa_e2e so every run starts from the seeded fixtures. The API recreates and migrates it.
# Native stderr output must not trip ErrorActionPreference, hence the explicit assignment.
$ErrorActionPreference = 'Continue'
$dropOutput = (& dotnet ef database drop --force --project api 2>&1 | Out-String)
$dropExit = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
Write-Host $dropOutput
if ($dropExit -ne 0 -and $dropOutput -notmatch 'does not exist') {
    throw 'Could not reset the dedicated conversa_e2e database.'
}

$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:ASPNETCORE_URLS = 'http://127.0.0.1:5211'
# End-to-end runs stay deterministic: the scripted demo provider, never live Gemini.
$env:GEMINI_API_KEY = ''
$env:CONVERSA_COPILOT_MODE = 'demo'
$env:GEMINI_MODEL = 'gemini-3.5-flash-lite'
# Slow the deterministic stream so a partial draft is reliably observable.
$env:Demo__StreamDelayMs = '120'
$env:Demo__AnalysisDelayMs = '250'

dotnet run --project api --no-launch-profile
