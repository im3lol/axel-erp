#Requires -RunAsAdministrator
param([ValidateRange(1,65535)][int]$Port=3000)
$ErrorActionPreference='Stop'
$ruleName='AxelErp-Lan-Web'
$existing=Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
if($existing){Remove-NetFirewallRule -Name $ruleName}
New-NetFirewallRule -Name $ruleName -DisplayName 'AXEL ERP - LAN web' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Private,Domain -RemoteAddress LocalSubnet | Out-Null
$result=[pscustomobject]@{ok=$true;rule=$ruleName;port=$Port;profiles='Private,Domain';remoteAddress='LocalSubnet';url="http://${env:COMPUTERNAME}:$Port";at=(Get-Date).ToUniversalTime().ToString('o')}
$directory=Join-Path $PSScriptRoot '..\..\storage\network'
New-Item -ItemType Directory -Path $directory -Force | Out-Null
$result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $directory 'lan-firewall.json') -Encoding UTF8
