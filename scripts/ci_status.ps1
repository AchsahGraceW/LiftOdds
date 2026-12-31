# Print GitHub Actions state for the repo (public API, no token needed).
$h = @{ 'User-Agent' = 'liftodds-ci-check' }
$base = 'https://api.github.com/repos/AchsahGraceW/LiftOdds'
$r = Invoke-RestMethod "$base/actions/runs?per_page=20" -Headers $h -TimeoutSec 30
"total runs: $($r.total_count)"
$r.workflow_runs | Group-Object status | ForEach-Object { "  $($_.Name): $($_.Count)" }
$r.workflow_runs | Select-Object -First 3 | ForEach-Object { "  {0} {1}/{2} {3} created {4}" -f $_.name, $_.status, $_.conclusion, $_.head_sha.Substring(0, 7), $_.created_at }
$w = Invoke-RestMethod "$base/actions/workflows" -Headers $h -TimeoutSec 30
$w.workflows | ForEach-Object { "workflow: $($_.name) state=$($_.state) path=$($_.path)" }
if ($r.workflow_runs.Count) {
    $j = Invoke-RestMethod $r.workflow_runs[0].jobs_url -Headers $h -TimeoutSec 30
    $j.jobs | ForEach-Object { "job $($_.name): status=$($_.status) conclusion=$($_.conclusion) runner=[$($_.runner_name)] labels=$($_.labels -join ',')" }
}
