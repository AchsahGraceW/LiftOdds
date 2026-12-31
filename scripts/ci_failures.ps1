# Show which job and step failed in recent "tests" runs, plus check-run annotations.
$h = @{ 'User-Agent' = 'liftodds-ci-check' }
$base = 'https://api.github.com/repos/AchsahGraceW/LiftOdds'
$runs = (Invoke-RestMethod "$base/actions/workflows/tests.yml/runs?per_page=5" -Headers $h -TimeoutSec 30).workflow_runs
foreach ($run in $runs | Select-Object -First 2) {
    "== run $($run.id) $($run.head_sha.Substring(0,7)) $($run.conclusion)"
    $jobs = (Invoke-RestMethod $run.jobs_url -Headers $h -TimeoutSec 30).jobs
    foreach ($j in $jobs) {
        "  job $($j.name): $($j.conclusion)"
        $j.steps | Where-Object { $_.conclusion -ne 'success' -and $_.conclusion -ne 'skipped' } | ForEach-Object { "    step '$($_.name)': $($_.conclusion)" }
        try {
            $ann = Invoke-RestMethod "$base/check-runs/$($j.id)/annotations" -Headers $h -TimeoutSec 30
            $ann | Select-Object -First 6 | ForEach-Object { "    annotation [$($_.annotation_level)] $($_.path):$($_.start_line) $($_.message.Substring(0,[Math]::Min(300,$_.message.Length)))" }
        } catch { "    annotations: $($_.Exception.Message)" }
    }
}
