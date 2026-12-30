# Print the versions of every tool the build needs. Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File scripts/check_tools.ps1
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')

function Try-Run($label, [scriptblock]$cmd) {
    try {
        $out = (& $cmd 2>&1 | Select-Object -First 1) -as [string]
        "{0,-14} {1}" -f $label, $out
    } catch {
        "{0,-14} NOT FOUND" -f $label
    }
}

Try-Run 'aws'           { aws --version }
Try-Run 'amplifygen3'   { aws amplifygen3 help }
Try-Run 'agent-toolkit' { aws agent-toolkit help }
Try-Run 'sam'           { sam --version }
Try-Run 'node'          { node --version }
Try-Run 'python'        { & "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe" --version }
Try-Run 'docker'        { docker --version }
Try-Run 'identity'      { aws sts get-caller-identity --query Arn --output text }
