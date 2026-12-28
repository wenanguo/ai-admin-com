param(
  [Parameter(Mandatory = $true)]
  [string]$Raw
)

# Normalize a deployment sub path: always leading + trailing slash.
#   /web2/  web2  /web2/sub/  =>  /web2/  /web2/  /web2/sub/
#   (empty)                   =>  /
#
# NOTE: keep this file ASCII-only.
#   Windows PowerShell 5.1 reads .ps1 files as ANSI unless they carry a BOM,
#   so a UTF-8 file with Chinese comments gets mis-decoded and breaks.
$trimmed = $Raw
if ($null -eq $trimmed) { $trimmed = '' }
$trimmed = $trimmed.Trim().Trim('"').Trim("'")
if ([string]::IsNullOrWhiteSpace($trimmed)) {
  Write-Output '/'
  exit 0
}
$segments = @($trimmed.Split('/') | Where-Object { $_ -ne '' })
if ($segments.Count -eq 0) {
  Write-Output '/'
  exit 0
}
Write-Output ('/' + ($segments -join '/') + '/')
