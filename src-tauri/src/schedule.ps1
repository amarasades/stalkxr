$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$service = New-Object -ComObject 'Schedule.Service'
$service.Connect()
$folder = $service.GetFolder('\')
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$name = 'Stalkxr Daily ' + $sid
$task = $folder.GetTasks(0) | Where-Object { $_.Name -eq $name } | Select-Object -First 1

if ($env:STALKXR_ACTION -eq 'read') {
    $today = ([DateTimeOffset]([DateTime]::Today)).ToUnixTimeMilliseconds()
    $settings = if ($task -and $task.Enabled) { $task.Definition.Data | ConvertFrom-Json } else { $null }
    @{ schedule = $settings; today = $today } | ConvertTo-Json -Compress
    return
}
if ($env:STALKXR_ACTION -eq 'disable') {
    if ($task) { $folder.DeleteTask($name, 0) }
    return
}
if ($env:STALKXR_ACTION -notin 'enable','validate') { throw 'Unsupported schedule action' }
$config = $env:STALKXR_CONFIG | ConvertFrom-Json
$at = [DateTime]::ParseExact($config.time, 'HH:mm', [Globalization.CultureInfo]::InvariantCulture)
if ($at -le [DateTime]::Now) { $at = $at.AddDays(1) }

$definition = $service.NewTask(0)
$definition.RegistrationInfo.Description = 'Sync one saved Stalkxr profile and notify this Windows user of unfollows.'
$definition.Data = $env:STALKXR_CONFIG
$definition.Principal.UserId = $sid
$definition.Principal.LogonType = 3 # Interactive token, no saved password
$definition.Principal.RunLevel = 0
$definition.Settings.StartWhenAvailable = $true
$definition.Settings.RunOnlyIfNetworkAvailable = $true
$definition.Settings.DisallowStartIfOnBatteries = $false
$definition.Settings.StopIfGoingOnBatteries = $false
$definition.Settings.MultipleInstances = 2 # Ignore overlapping triggers
$definition.Settings.ExecutionTimeLimit = 'PT15M'
$trigger = $definition.Triggers.Create(2) # Daily
$trigger.DaysInterval = 1
$trigger.StartBoundary = $at.ToString("yyyy-MM-dd'T'HH:mm:ss", [Globalization.CultureInfo]::InvariantCulture)
$action = $definition.Actions.Create(0)
$action.Path = $env:STALKXR_EXE
$action.Arguments = '--daily'
if ($env:STALKXR_ACTION -eq 'validate') {
    # TASK_VALIDATE_ONLY checks the definition without registering it.
    $null = $folder.RegisterTaskDefinition($name, $definition, 1, $sid, $null, 3)
    $definition.XmlText
    return
}
$null = $folder.RegisterTaskDefinition($name, $definition, 6, $sid, $null, 3)
