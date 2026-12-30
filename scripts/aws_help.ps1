# Save help text for the Amplify Gen 3 and Agent Toolkit commands into proof/01-toolkit/.
$aws = "$env:LOCALAPPDATA\Programs\Amazon\AWSCLIV2\aws.exe"
$env:AWS_PAGER = ''
$dir = Join-Path $PSScriptRoot '..\proof\01-toolkit'
New-Item -ItemType Directory -Force $dir | Out-Null
& $aws --version *> (Join-Path $dir 'aws-version.txt')
& $aws amplifygen3 help *> (Join-Path $dir 'amplifygen3-help.txt')
& $aws agent-toolkit help *> (Join-Path $dir 'agent-toolkit-help.txt')
foreach ($f in 'aws-version.txt', 'amplifygen3-help.txt', 'agent-toolkit-help.txt') {
    $p = Join-Path $dir $f
    "== $f ($((Get-Item $p).Length) bytes)"
    Get-Content $p -TotalCount 30
}
