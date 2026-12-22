$ErrorActionPreference = 'Stop'
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$null = [Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType = WindowsRuntime]
$id = 'com.amarasades.stalkxr'
$xml = [Windows.Data.Xml.Dom.XmlDocument]::new()
$xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text></text><text></text></binding></visual></toast>')
$items = $xml.GetElementsByTagName('text')
$items.Item(0).InnerText = $env:STALKXR_TITLE
$items.Item(1).InnerText = $env:STALKXR_BODY
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
if ($env:STALKXR_ACTION -eq 'validate') { $toast.Content.GetXml(); return }
if ($env:STALKXR_ACTION -ne 'notify') { throw 'Unsupported notification action' }
$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Software\Classes\AppUserModelId\$id")
try {
    $key.SetValue('DisplayName','Stalkxr')
    $key.SetValue('IconUri', (Join-Path $env:LOCALAPPDATA 'com.amarasades.stalkxr\Stalkxr Capture\icon.png'))
} finally { $key.Close() }
$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id)
if ($notifier.Setting.ToString() -ne 'Enabled') { throw 'Windows notifications are disabled for Stalkxr.' }
$notifier.Show($toast)
