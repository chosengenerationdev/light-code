# Light Code office worker.
#
# One JSON request per line on stdin, one JSON response per line on stdout. The same shape as
# the Python tool worker, and for the same reason: a long-lived process keeps the COM handles
# warm, so attaching to a workbook someone has open is a lookup rather than a launch.
#
# ## Why Windows PowerShell 5.1 and not pwsh
#
# `Marshal::GetActiveObject` is how you reach an Office application that is *already running*,
# and it does not exist in .NET Core - pwsh throws PlatformNotSupported. Attaching to the live
# session is the entire point of this feature, so the host resolves powershell.exe explicitly.
#
# ## Why arguments never reach a command line
#
# Everything here is model-supplied text: sheet names, ranges, search terms. It arrives as JSON
# on stdin and is only ever passed as an *argument* to a COM method. Nothing is interpolated
# into a command, and `Invoke-Expression` appears nowhere. CLAUDE.md section 16 requires this.

$ErrorActionPreference = 'Stop'
$OutputEncoding = [System.Text.Encoding]::UTF8

# Cached between requests. Reconnecting per call would take a second each time and, worse,
# could launch a second Excel while the user is looking at the first.
$script:apps = @{}

<#
  Enumerating the Running Object Table, so a running Excel can be found when it does not
  advertise itself.

  ## Why this exists

  `GetActiveObject('Excel.Application')` is the documented way to reach a running Excel, and it is
  unreliable: measured on this machine, with Excel open and a workbook loaded, it failed with
  MK_E_UNAVAILABLE - and then began working after a second workbook was added. Excel registers its
  *Application* object in the ROT only sometimes.

  What it does register, every time, is the open **workbook**. So the workbook moniker is bound
  instead and its `.Application` taken, which is the same object by another road. Verified against
  the exact failure: the ROT held the workbook while GetActiveObject was still refusing.

  The helper is compiled on first use only - measured at 696ms to compile and 15ms to enumerate -
  so the ordinary path where GetActiveObject works pays nothing for it.
#>
function Get-RotNames {
    if (-not $script:rotReady) {
        $definition = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
public static class LightCodeRot {
    [DllImport("ole32.dll")] static extern int GetRunningObjectTable(int reserved, out IRunningObjectTable table);
    [DllImport("ole32.dll")] static extern int CreateBindCtx(int reserved, out IBindCtx context);
    public static string[] Names() {
        var found = new List<string>();
        IRunningObjectTable table; IBindCtx context;
        if (GetRunningObjectTable(0, out table) != 0) { return found.ToArray(); }
        if (CreateBindCtx(0, out context) != 0) { return found.ToArray(); }
        IEnumMoniker moniker;
        table.EnumRunning(out moniker);
        moniker.Reset();
        var one = new IMoniker[1];
        while (moniker.Next(1, one, IntPtr.Zero) == 0) {
            string name;
            try { one[0].GetDisplayName(context, null, out name); found.Add(name); } catch { }
        }
        return found.ToArray();
    }
}
'@
        Add-Type -TypeDefinition $definition
        $script:rotReady = $true
    }
    return [LightCodeRot]::Names()
}

# Extensions Excel registers a document moniker under. Filtering first means only Excel documents
# are ever bound - binding an arbitrary ROT entry could reach into another application entirely.
$script:excelExtensions = @('.xls', '.xlsx', '.xlsm', '.xlsb', '.xlt', '.xltx', '.xltm', '.xlam', '.xla', '.csv')

function Get-ExcelViaRot {
    try {
        $names = Get-RotNames
    } catch {
        return $null
    }

    foreach ($name in $names) {
        $extension = ''
        try { $extension = [System.IO.Path]::GetExtension($name).ToLowerInvariant() } catch { continue }
        if ($script:excelExtensions -notcontains $extension) { continue }

        try {
            $document = [System.Runtime.InteropServices.Marshal]::BindToMoniker($name)
            $candidate = $document.Application
            # Touching Workbooks proves it is Excel rather than something else that opened a .csv.
            $null = $candidate.Workbooks.Count
            return $candidate
        } catch {
            # A stale moniker, or a document belonging to another application. Try the next.
        }
    }
    return $null
}

<#
  Reaching a running Office application.

  `AttachOnly` is the rule for everything except opening a named workbook: the feature is about the
  session someone already has in front of them, and silently starting a second invisible Excel that
  holds a file lock is a worse outcome than saying "open it first". Outlook is stricter still - a
  bare New-Object *starts* Outlook, which was measured hanging for a full 60 second timeout.
#>
function Get-OfficeApp {
    param([string]$ProgId, [bool]$AttachOnly)

    if ($script:apps.ContainsKey($ProgId)) {
        try {
            # Touching it proves the handle is still alive - the user may have closed the app
            # since the last request, and a dead handle throws on first use rather than on cache.
            $null = $script:apps[$ProgId].Version
            return $script:apps[$ProgId]
        } catch {
            # Busy is not gone. Dropping the handle here, as this did, sent a busy Outlook
            # through a fresh attach - which a busy Outlook also refuses - and reported it as not
            # running. Keep it and let the retry wait the busy spell out.
            if ($script:transientComCodes -contains (Get-ComErrorCode -ErrorRecord $_)) { throw }
            $script:apps.Remove($ProgId)
        }
    }

    $app = $null
    try {
        $app = [System.Runtime.InteropServices.Marshal]::GetActiveObject($ProgId)
    } catch {
        # Excel frequently does not register its Application object even while running. See
        # Get-ExcelViaRot: the open workbook is registered, and leads to the same application.
        if ($ProgId -eq 'Excel.Application') { $app = Get-ExcelViaRot }

        if ($null -eq $app) {
            if ($AttachOnly) { throw (Get-AttachFailureMessage -ProgId $ProgId) }
            $app = New-Object -ComObject $ProgId
        }
    }
    $script:apps[$ProgId] = $app
    return $app
}

<#
  Why the attach failed, distinguished rather than guessed.

  Saying "open it first" to somebody who is looking at an open spreadsheet destroys trust in every
  later answer, and it is exactly what was reported. So the process list is checked: if the
  application really is running and still cannot be reached, that is a different problem with a
  different fix, and it is named as the likely one rather than asserted as the certain one.
#>
function Get-AttachFailureMessage {
    param([string]$ProgId)

    $processName = if ($ProgId -eq 'Excel.Application') { 'EXCEL' } else { 'OUTLOOK' }
    $friendly = if ($ProgId -eq 'Excel.Application') { 'Excel' } else { 'Outlook' }

    $running = $null
    try { $running = Get-Process -Name $processName -ErrorAction SilentlyContinue } catch { }

    if ($null -ne $running) {
        return "$friendly is running, but this could not connect to it. The usual cause is that " +
            "the two are at different privilege levels - if VS Code is running as administrator " +
            "and $friendly is not, or the other way round, Windows keeps them apart. Starting both " +
            "the same way normally fixes it. A modal dialog open in $friendly can also block the " +
            "connection. This deliberately will not start a second copy."
    }
    return "$ProgId is not running on this machine. Open it and try again - this deliberately will not start it for you, because starting it can take a minute and may put a dialog on your screen."
}

<#
  Transient COM failures, and why retrying is not papering over anything.

  Measured, not assumed: with a cell open for editing - which is the state a person is in
  whenever they are typing - **every** COM call into Excel fails with

      0x80010001  RPC_E_CALL_REJECTED  "Call was rejected by callee"

  It is not an error in any useful sense. Excel is simply not accepting calls this instant, and
  the same call a moment later succeeds. Surfacing it reads as the feature being broken, which
  is exactly how it was reported.

  Three codes are treated this way and no others:
    0x80010001  RPC_E_CALL_REJECTED         - busy, editing a cell, or a dialog is up
    0x8001010A  RPC_E_SERVERCALL_RETRYLATER - the message filter says come back
    0x800AC472  VBA_E_IGNORE                - Excel refusing automation mid-recalculation

  Everything else is a real failure and is raised immediately. A blanket retry would turn a
  genuine "no such sheet" into four seconds of silence and then the same error.
#>
$script:transientComCodes = @('0x80010001', '0x8001010A', '0x800AC472')

<#
  The application went away between requests - Outlook or Excel closed or restarted - and the
  handle cached here points at nothing. Reconnecting once is right; reporting it is not, because
  the user can see the application open again and would reasonably call the error nonsense.
#>
$script:disconnectedComCodes = @('0x80010108', '0x800706BA', '0x800706BE')

<#
  A COM message filter, so "busy" is waited out inside the call.

  Office answers "not now" (SERVERCALL_RETRYLATER, or REJECTED while a cell is being edited)
  whenever it is busy: Outlook syncing or sending, Excel recalculating. Without a filter COM
  fails the call at once and the only recourse was the whole-request retry below, which gives
  up after a few seconds - tuned for a cell edit, far too short for Outlook mid-sync, and the
  source of "Outlook might be busy" when it was merely busy for ten seconds.

  With the filter COM itself retries the rejected call every quarter second for up to
  [LightCode.BusyFilter]::Patience milliseconds, inside every call, including the hundredth
  call of a folder walk. Needs a single-threaded apartment, hence -Sta on the command line.
  If it cannot be registered the worker carries on exactly as before.
#>
$script:messageFilterRegistered = $false
try {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace LightCode {
    [ComImport, Guid("00000016-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleMessageFilter {
        [PreserveSig] int HandleInComingCall(int dwCallType, IntPtr hTaskCaller, int dwTickCount, IntPtr lpInterfaceInfo);
        [PreserveSig] int RetryRejectedCall(IntPtr hTaskCallee, int dwTickCount, int dwRejectType);
        [PreserveSig] int MessagePending(IntPtr hTaskCallee, int dwTickCount, int dwPendingType);
    }

    public class BusyFilter : IOleMessageFilter {
        // How long one call may keep being turned away before COM reports it, in milliseconds.
        public static int Patience = 30000;

        // SERVERCALL_ISHANDLED: this worker never receives calls, but must answer.
        public int HandleInComingCall(int dwCallType, IntPtr hTaskCaller, int dwTickCount, IntPtr lpInterfaceInfo) { return 0; }

        // 2 = SERVERCALL_RETRYLATER, 1 = SERVERCALL_REJECTED: both are Office saying "not now".
        // Returning a delay retries after that many milliseconds; -1 gives up and fails the call.
        public int RetryRejectedCall(IntPtr hTaskCallee, int dwTickCount, int dwRejectType) {
            if ((dwRejectType == 2 || dwRejectType == 1) && dwTickCount < Patience) { return 250; }
            return -1;
        }

        // PENDINGMSG_WAITDEFPROCESS.
        public int MessagePending(IntPtr hTaskCallee, int dwTickCount, int dwPendingType) { return 2; }

        [DllImport("ole32.dll")]
        private static extern int CoRegisterMessageFilter(IOleMessageFilter newFilter, out IOleMessageFilter oldFilter);

        public static bool Register() {
            IOleMessageFilter previous;
            return CoRegisterMessageFilter(new BusyFilter(), out previous) == 0;
        }
    }
}
'@
    $script:messageFilterRegistered = [LightCode.BusyFilter]::Register()
} catch {
    [Console]::Error.WriteLine("COM message filter not registered; busy Office calls will be retried less patiently: $($_.Exception.Message)")
}

function Get-ComErrorCode {
    param($ErrorRecord)

    $ex = $ErrorRecord.Exception
    # COM failures arrive wrapped - often twice - and only the innermost carries the HRESULT.
    $depth = 0
    while ($null -ne $ex.InnerException -and $depth -lt 8) { $ex = $ex.InnerException; $depth++ }
    try { return ('0x{0:X8}' -f [int]$ex.HResult) } catch { return '' }
}

function Invoke-ComWithRetry {
    param([scriptblock]$Action, [int]$Attempts = 5)

    $delayMs = 200
    for ($attempt = 1; $attempt -le $Attempts; $attempt++) {
        try {
            return & $Action
        } catch {
            $code = Get-ComErrorCode -ErrorRecord $_
            # Closed or restarted since the last request: forget the dead handle and go again, once.
            if ($attempt -eq 1 -and $script:disconnectedComCodes -contains $code) {
                $script:apps.Clear()
                continue
            }
            if ($attempt -ge $Attempts -or $script:transientComCodes -notcontains $code) { throw }
            Start-Sleep -Milliseconds $delayMs
            # Backed off rather than hammered: someone typing a sentence into a cell holds Excel
            # for seconds, and five rapid attempts inside half a second would all fail.
            $delayMs = [Math]::Min($delayMs * 2, 2000)
        }
    }
}

<#
  Turns a COM failure into something a person can act on.

  The default text is unusable: "Call was rejected by callee" tells the user nothing about their
  spreadsheet, and the previous version of this passed it straight through. Naming the actual
  cause - and what to do about it - is the whole difference between a bug report and a fix.
#>
function Get-ComErrorAdvice {
    param([string]$Code, [string]$Operation)

    if ($Operation -like 'outlook.*') {
        switch ($Code) {
            '0x80010001' { return "Outlook stayed busy for the whole time allowed ($Operation) - usually sending, receiving or syncing a large mailbox, or a window in Outlook is waiting for a click. Try again once it settles." }
            '0x8001010A' { return "Outlook stayed busy for the whole time allowed and kept asking to be called back ($Operation). It is usually syncing; try again in a minute." }
            '0x80010108' { return "Outlook was closed or restarted while this ran ($Operation). Try again - it reconnects on its own." }
            '0x800706BA' { return "Outlook stopped responding to automation ($Operation). If it has frozen, restart it, then try again." }
            '0x800401E3' { return "Outlook is not running, or is not reachable from here ($Operation). Open Outlook, then try again." }
            default { return '' }
        }
    }

    switch ($Code) {
        '0x80010001' {
            return "Excel would not accept the request ($Operation). It is busy: most often a cell is open for editing, or a dialog is waiting. Press Escape in Excel, click away from any cell being edited, and try again."
        }
        '0x8001010A' {
            return "Excel is busy and asked to be called back later ($Operation). It may be recalculating or opening a large workbook. Wait for it to settle and try again."
        }
        '0x800AC472' {
            return "Excel refused automation while it was recalculating ($Operation). Let the calculation finish and try again."
        }
        '0x800401E3' {
            return "Excel is not running, or is not reachable from here ($Operation)."
        }
        default { return '' }
    }
}

<#
  Every running Excel, not just the one Windows happens to nominate.

  ## The defect this fixes

  Measured with two Excel windows open, each holding a workbook:

      GetActiveObject     -> reached ONE instance, saw Book1 only
      Running Object Table -> zero Excel documents (unsaved workbooks register nothing)

  So the second workbook was invisible. In an office that is the ordinary case rather than an
  edge one - a workbook opened from mail gets its own instance, Protected View gets its own
  instance, and people simply start a second Excel. Asked about a spreadsheet plainly on screen,
  the tools answered that it was not open.

  ## How this reaches them

  Every top-level `XLMAIN` window is enumerated, and for each the workbook pane two levels down
  (`XLMAIN > XLDESK > EXCEL7`) is asked for its native object model through
  `AccessibleObjectFromWindow`. That yields a Window, whose `.Application` is the instance. It is
  the only approach that finds an instance the ROT never registered.

  `out object` must be marshalled as IUnknown explicitly; without it the call fails with
  "Specified OLE variant is invalid", which is what the first attempt did.
#>
function Initialize-ExcelWindowFinder {
    if ($script:excelWindowFinderReady) { return }
    $definition = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class LightCodeExcelWindows {
    delegate bool EnumProc(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr param);
    [DllImport("user32.dll")] static extern IntPtr FindWindowExA(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] static extern int GetClassNameA(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(
        IntPtr hwnd, uint id, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object obj);

    public static List<object> Panes() {
        var tops = new List<IntPtr>();
        EnumWindows((hwnd, p) => {
            var name = new StringBuilder(64);
            GetClassNameA(hwnd, name, name.Capacity);
            if (name.ToString() == "XLMAIN") { tops.Add(hwnd); }
            return true;
        }, IntPtr.Zero);

        var found = new List<object>();
        foreach (var top in tops) {
            IntPtr desk = FindWindowExA(top, IntPtr.Zero, "XLDESK", null);
            if (desk == IntPtr.Zero) { continue; }
            IntPtr pane = FindWindowExA(desk, IntPtr.Zero, "EXCEL7", null);
            if (pane == IntPtr.Zero) { continue; }

            var iid = new Guid("00020400-0000-0000-C000-000000000046");
            object window;
            if (AccessibleObjectFromWindow(pane, 0xFFFFFFF0, ref iid, out window) == 0 && window != null) {
                found.Add(window);
            }
        }
        return found;
    }
}
'@
    Add-Type -TypeDefinition $definition
    $script:excelWindowFinderReady = $true
}

function Get-ExcelInstances {
    $instances = @()
    $seen = @{}

    try {
        Initialize-ExcelWindowFinder
        foreach ($pane in [LightCodeExcelWindows]::Panes()) {
            try {
                $app = $pane.Application
                $key = [string]$app.Hwnd
                if ($seen.ContainsKey($key)) { continue }
                $seen[$key] = $true
                $instances += $app
            } catch {
                # A window mid-teardown, or one that will not hand over its object model.
            }
        }
    } catch {
        # No window enumeration available. The fallbacks below still find the usual single case.
    }

    # Fallbacks, in the order they are likely to work. Both reach at most one instance, which is
    # exactly the limitation the enumeration above exists to remove - but either is better than
    # none when it fails.
    if ($instances.Count -eq 0) {
        try {
            $app = [System.Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
            $instances += $app
        } catch { }
    }
    if ($instances.Count -eq 0) {
        $app = Get-ExcelViaRot
        if ($null -ne $app) { $instances += $app }
    }

    return $instances
}

<#
  Finds a workbook by name across every running Excel.

  Searching one instance was the old behaviour and is why a workbook in a second window reported
  as not open. Matching is on name or full path, and is case-insensitive because nobody types a
  file name back exactly as Windows stored it.
#>
function Find-ExcelWorkbook {
    param([string]$Name)

    $instances = Get-ExcelInstances
    if ($instances.Count -eq 0) { throw (Get-AttachFailureMessage -ProgId 'Excel.Application') }

    if ([string]::IsNullOrWhiteSpace($Name)) {
        foreach ($app in $instances) {
            try {
                if ($app.Workbooks.Count -gt 0) {
                    $active = $app.ActiveWorkbook
                    if ($null -ne $active) { return @{ app = $app; workbook = $active } }
                }
            } catch { }
        }
        throw 'No workbook is open in Excel.'
    }

    $available = @()
    foreach ($app in $instances) {
        try {
            foreach ($wb in $app.Workbooks) {
                $available += $wb.Name
                if ($wb.Name -eq $Name -or $wb.FullName -eq $Name) { return @{ app = $app; workbook = $wb } }
            }
        } catch { }
    }
    # Second pass, case-insensitively, so a name typed back in lower case still matches.
    foreach ($app in $instances) {
        try {
            foreach ($wb in $app.Workbooks) {
                if ($wb.Name -ieq $Name -or $wb.FullName -ieq $Name) { return @{ app = $app; workbook = $wb } }
            }
        } catch { }
    }

    $list = if ($available.Count -gt 0) { ' Open now: ' + ($available -join ', ') + '.' } else { ' Nothing is open.' }
    throw "No open workbook named '$Name'.$list Call excel_sessions to see what is open."
}

<#
  A workbook by name, wherever it is open.

  `$App` is accepted and ignored on purpose: every caller already had one to hand, and threading
  the instance through was how the search came to be confined to a single Excel in the first
  place. `Find-ExcelWorkbook` looks across all of them - see the note there for the measurement
  that made that necessary.
#>
function Get-Workbook {
    param($App, [string]$Name)

    return (Find-ExcelWorkbook -Name $Name).workbook
}

function Get-Worksheet {
    param($Workbook, [string]$Name)

    if ([string]::IsNullOrWhiteSpace($Name)) { return $Workbook.ActiveSheet }
    foreach ($sheet in $Workbook.Worksheets) {
        if ($sheet.Name -eq $Name) { return $sheet }
    }
    throw "No sheet named '$Name' in $($Workbook.Name)."
}

# Turns Excel's internal error variants into the text a person sees in the cell.
#
# An error arrives over COM as a signed integer - #N/A is -2146826246 - which is meaningless to
# anyone reading it and, worse, looks like a number a formula produced. The low word is the
# xlCVError constant, and that maps to the familiar names.
function Convert-ExcelValue {
    param($Value)

    if ($Value -isnot [int]) { return $Value }
    if ($Value -ge 0) { return $Value }

    $code = $Value -band 0xFFFF
    switch ($code) {
        2000 { return '#NULL!' }
        2007 { return '#DIV/0!' }
        2015 { return '#VALUE!' }
        2023 { return '#REF!' }
        2029 { return '#NAME?' }
        2036 { return '#NUM!' }
        2042 { return '#N/A' }
        2043 { return '#GETTING_DATA' }
        default { return $Value }
    }
}

# A cell as the model should see it: what it displays, what it holds, and what computes it.
function Read-Cell {
    param($Cell)

    $formula = $Cell.Formula
    $result = [ordered]@{
        address = $Cell.Address($false, $false)
        value   = $null
        text    = $Cell.Text
    }
    if ($formula -is [string] -and $formula.StartsWith('=')) { $result.formula = $formula }

    try {
        $result.value = Convert-ExcelValue -Value $Cell.Value2
    } catch {
        # A cell holding an error (#REF!, #DIV/0!) throws on Value2 in some builds. The
        # displayed text still carries the answer, and an error *is* the interesting case here.
        $result.value = $null
    }
    return $result
}

<#
  Opening a named workbook, which is the one place this is allowed to start Excel.

  ## Why this is not a contradiction of attach-only

  Everything else here refuses to launch Excel, because "look at the spreadsheet I have open" must
  never be answered by a second invisible copy holding a file lock. That reasoning is about a
  *guess*. Here the user has named a file and asked for it to be opened, so there is nothing to
  guess at, and refusing would just mean they open it by hand and ask again.

  ## Macros are disabled while it opens

  A workbook can carry `Workbook_Open`, so opening one is capable of running code. Automation
  security is forced to disable-all for the duration of the open and put back afterwards, which
  means opening a file to investigate it cannot execute anything. Running a macro stays an explicit,
  separately approved act through excel_run_macro.

  Excel is made visible on purpose. An automation-started Excel is hidden by default, and a hidden
  process holding the user's file is the exact failure the attach-only rule exists to avoid.
#>
function Invoke-ExcelOpen {
    param($Request)

    $path = $Request.path
    if ([string]::IsNullOrWhiteSpace($path)) { throw 'No path was given.' }
    if (-not (Test-Path -LiteralPath $path)) { throw "There is no file at '$path'." }
    $full = (Resolve-Path -LiteralPath $path).ProviderPath

    $readOnly = $true
    if ($null -ne $Request.readOnly) { $readOnly = [bool]$Request.readOnly }

    $app = $null
    $started = $false
    try {
        $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    } catch {
        $app = New-Object -ComObject Excel.Application
        $script:apps['Excel.Application'] = $app
        $started = $true
    }

    # Already open is the common case when someone asks twice, and reopening would either be
    # refused by Excel or quietly discard their unsaved edits.
    foreach ($existing in $app.Workbooks) {
        if ($existing.FullName -eq $full) {
            return @{
                workbook = $existing.Name
                fullName = $existing.FullName
                sheets   = @(Get-SheetNames -Workbook $existing)
                opened   = $false
                started  = $false
                readOnly = [bool]$existing.ReadOnly
            }
        }
    }

    $app.Visible = $true
    $previousSecurity = $app.AutomationSecurity
    $wb = $null
    try {
        # 3 is msoAutomationSecurityForceDisable: macros do not run, whatever the file asks for.
        $app.AutomationSecurity = 3
        # UpdateLinks 0 stops the "update links?" prompt, which nobody is present to answer.
        $wb = $app.Workbooks.Open($full, 0, $readOnly)
    } finally {
        try { $app.AutomationSecurity = $previousSecurity } catch { }
    }

    return @{
        workbook = $wb.Name
        fullName = $wb.FullName
        sheets   = @(Get-SheetNames -Workbook $wb)
        opened   = $true
        started  = $started
        readOnly = [bool]$wb.ReadOnly
    }
}

function Get-SheetNames {
    param($Workbook)

    $names = @()
    foreach ($sheet in $Workbook.Worksheets) { $names += $sheet.Name }
    return $names
}

<#
  Every open workbook, across every running Excel.

  It used to list one instance's workbooks, which is why a spreadsheet plainly on screen could be
  reported as not open: a workbook opened from mail, or in Protected View, or in a second Excel
  someone started, lives in a different process entirely. Measured with two instances open,
  `GetActiveObject` saw one of the two.

  `instance` is carried through so a person can tell two identically named `Book1`s apart, which
  is exactly what a second Excel gives you.
#>
<#
  A report on why Excel automation is or is not working on this machine.

  Written because the failures that remain are environmental, and an environment cannot be
  reproduced from a bug report that says it did not work. Every line here answers a question that
  has actually had to be asked: is Excel even running, how many of it, can we reach each one, is
  it accepting calls this instant, is the VBA object model reachable, and are we and Excel at the
  same privilege level.

  It reads state and changes nothing, so it is safe to run at any time - including while Excel is
  mid-edit, which is a state it specifically reports rather than failing on.
#>
function Invoke-ExcelDiagnose {
    $report = [ordered]@{}

    # --- the process, before any COM at all -------------------------------------------------
    $processes = @()
    try { $processes = @(Get-Process -Name 'EXCEL' -ErrorAction SilentlyContinue) } catch { }
    $report.excelProcesses = $processes.Count
    $report.windowTitles = @($processes | ForEach-Object { $_.MainWindowTitle } | Where-Object { $_ })

    # --- who we are, since a mismatch is invisible from inside ------------------------------
    try {
        $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = New-Object Security.Principal.WindowsPrincipal($identity)
        $report.weAreElevated = [bool]$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
        $report.user = [string]$identity.Name
    } catch {
        $report.weAreElevated = $null
    }

    # --- each route to an instance, reported separately -------------------------------------
    $report.getActiveObject = 'not tried'
    try {
        $null = [System.Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
        $report.getActiveObject = 'reached one instance'
    } catch {
        $report.getActiveObject = 'failed: ' + (Get-ComErrorCode -ErrorRecord $_)
    }

    $rotCount = 0
    try {
        foreach ($name in Get-RotNames) {
            $extension = ''
            try { $extension = [System.IO.Path]::GetExtension($name).ToLowerInvariant() } catch { continue }
            if ($script:excelExtensions -contains $extension) { $rotCount++ }
        }
    } catch { }
    $report.rotExcelDocuments = $rotCount

    $instances = @()
    try { $instances = Get-ExcelInstances } catch { }
    $report.instancesReached = $instances.Count

    # --- what each instance holds, and whether it is answering right now --------------------
    $details = @()
    $index = 0
    foreach ($app in $instances) {
        $index++
        $entry = [ordered]@{ instance = $index }
        try { $entry.version = [string]$app.Version } catch { $entry.version = 'unreadable' }

        <#
          One deliberately trivial call, without the retry wrapper.

          The point is to report the *current* state rather than to succeed: if Excel is mid-edit
          this is exactly the rejection the user is hitting, and saying so is the whole reason
          this function exists.
        #>
        try {
            $null = $app.Ready
            $entry.acceptingCalls = $true
        } catch {
            $entry.acceptingCalls = $false
            $entry.rejectionCode = Get-ComErrorCode -ErrorRecord $_
        }

        try {
            $books = @()
            foreach ($wb in $app.Workbooks) { $books += $wb.Name }
            $entry.workbooks = $books
        } catch {
            $entry.workbooks = @()
            $entry.workbooksUnreadable = $true
        }

        # Trust Center, which returns *null* rather than throwing when access is off - the trap
        # that once made every workbook report as having no VBA at all.
        try {
            $first = $null
            try { $first = $app.Workbooks.Item(1) } catch { }
            if ($null -ne $first) {
                $project = $null
                try { $project = $first.VBProject } catch { }
                $entry.vbaAccessible = ($null -ne $project)
            }
        } catch { }

        $details += $entry
    }
    $report.instances = $details

    # --- the conclusion, so nobody has to infer it from the fields above --------------------
    $advice = @()
    if ($processes.Count -eq 0) {
        $advice += 'Excel is not running. Open the workbook and try again.'
    } elseif ($instances.Count -eq 0) {
        $advice += 'Excel is running but cannot be reached. The usual cause is a privilege mismatch: if VS Code runs as administrator and Excel does not, or the other way round, Windows keeps them apart. Start both the same way.'
    } elseif ($instances.Count -lt $processes.Count) {
        $advice += 'Some Excel processes could not be reached. A window in Protected View refuses automation; open the workbook properly (Enable Editing) if it is one of those.'
    }
    foreach ($entry in $details) {
        if ($entry.acceptingCalls -eq $false) {
            $advice += ('Instance ' + $entry.instance + ' is refusing calls right now (' + $entry.rejectionCode + '). A cell is probably open for editing, or a dialog is waiting. Press Escape in Excel.')
        }
        if ($entry.vbaAccessible -eq $false) {
            $advice += ('Instance ' + $entry.instance + ' will not expose its VBA project. Turn on File > Options > Trust Center > Trust Center Settings > Macro Settings > "Trust access to the VBA project object model" if you need macro tools.')
        }
    }
    if ($advice.Count -eq 0) { $advice += 'Excel is reachable and answering. If a specific tool still fails, the problem is in that tool rather than in the connection.' }
    $report.advice = $advice

    return $report
}

function Invoke-ExcelSessions {
    $instances = Get-ExcelInstances
    if ($instances.Count -eq 0) { throw (Get-AttachFailureMessage -ProgId 'Excel.Application') }

    $sessions = @()
    $version = ''
    $index = 0
    foreach ($app in $instances) {
        $index++
        try {
            if ($version -eq '') { $version = [string]$app.Version }
            $activeName = ''
            try { $activeName = [string]$app.ActiveWorkbook.Name } catch { }

            foreach ($wb in $app.Workbooks) {
                $sheets = @()
                foreach ($sheet in $wb.Worksheets) { $sheets += $sheet.Name }
                $sessions += [ordered]@{
                    name     = $wb.Name
                    fullName = $wb.FullName
                    saved    = [bool]$wb.Saved
                    sheets   = $sheets
                    active   = ($wb.Name -eq $activeName)
                    instance = $index
                    readOnly = [bool]$wb.ReadOnly
                }
            }
        } catch {
            # One unreachable instance must not hide the others. A Protected View window in
            # particular refuses most of its object model, and reporting the rest is right.
        }
    }
    return @{ workbooks = $sessions; version = $version; instances = $instances.Count }
}

<#
  Reads a range in two COM calls rather than four per cell.

  ## The measurement that forced this

  The first version walked the range and read Address, Text, Formula and Value2 from each cell.
  Every one of those is a cross-process call into Excel. Measured on an idle local workbook: 400
  cells took 2.2 seconds, while fetching the same block as two array properties took 7ms - **315
  times faster**. At the 2000-cell cap that is the difference between a moment and a minute, and
  on a workbook backed by a network share or OneDrive it was running past the timeout entirely.
  Reported as Excel "timing out" and "might be busy"; Excel was neither, it was being asked
  eight thousand questions one at a time.

  ## What the bulk form costs

  `Value2` and `Formula` come back as 2-D arrays in one call each, but there is no array
  equivalent of `Text` - the *formatted* string a person sees in the cell. So for a small range
  the text is still fetched per cell, which is affordable and exact; past that threshold it is
  derived from the value, losing number formatting but keeping the meaning. The result says which
  happened, because a currency column silently losing its currency is the kind of difference
  someone should be told about rather than left to notice.
#>
# Writes a block of values or formulas into a live workbook.
#
# Bulk, not cell by cell. Reading 400 cells one at a time measured 315x slower than the array
# property and ran past the timeout entirely; writing has exactly the same shape, so the whole
# block goes in one assignment.
#
# `.Formula` rather than `.Value2`, so a string beginning with = becomes a real formula that
# Excel calculates. A plain value assigned through Formula stays a plain value, so one property
# covers both and the caller does not have to say which it meant.
#
# What was there is read *before* the write and returned, so the result tells the truth about what
# was overwritten even if the sheet changed between the approval and the call.
function Invoke-ExcelWriteRange {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet

    $rows = @($Request.values)
    $rowCount = $rows.Count
    if ($rowCount -eq 0) { throw 'No values were given to write.' }
    $columnCount = @($rows[0]).Count
    if ($columnCount -eq 0) { throw 'The first row is empty, so there is nothing to write.' }

    $limit = 5000
    if (($rowCount * $columnCount) -gt $limit) {
        throw "That is $($rowCount * $columnCount) cells; write at most $limit at a time."
    }

    # A ragged block would silently write nulls into the short rows, so it is refused instead.
    for ($r = 0; $r -lt $rowCount; $r++) {
        $width = @($rows[$r]).Count
        if ($width -ne $columnCount) {
            throw "Row $($r + 1) has $width value(s) but the first row has $columnCount; every row must be the same width."
        }
    }

    $target = $sheet.Range($Request.cell).Resize($rowCount, $columnCount)

    # What is being replaced, captured before anything is written.
    $existing = $target.Formula
    $before = @()
    for ($r = 1; $r -le $rowCount; $r++) {
        for ($c = 1; $c -le $columnCount; $c++) {
            $was = if ($rowCount -eq 1 -and $columnCount -eq 1) { $existing } else { $existing[$r, $c] }
            if ($null -ne $was -and "$was" -ne '') {
                $before += [ordered]@{
                    address = (Get-CellAddress -Row ($target.Row + $r - 1) -Column ($target.Column + $c - 1))
                    was     = [string]$was
                }
            }
        }
    }

    $block = New-Object 'object[,]' $rowCount, $columnCount
    for ($r = 0; $r -lt $rowCount; $r++) {
        $row = @($rows[$r])
        for ($c = 0; $c -lt $columnCount; $c++) {
            $block[$r, $c] = $row[$c]
        }
    }

    $target.Formula = $block

    # Read back what Excel made of it. A formula that lands as #N/A or #REF! is the whole reason
    # this is reported rather than assumed - it would otherwise sit there unnoticed.
    $after = @()
    $computed = $target.Value2
    for ($r = 1; $r -le $rowCount; $r++) {
        for ($c = 1; $c -le $columnCount; $c++) {
            $value = if ($rowCount -eq 1 -and $columnCount -eq 1) { $computed } else { $computed[$r, $c] }
            $converted = Convert-ExcelValue -Value $value
            $after += [ordered]@{
                address = (Get-CellAddress -Row ($target.Row + $r - 1) -Column ($target.Column + $c - 1))
                value   = $converted
            }
        }
    }

    return @{
        workbook    = $wb.Name
        sheet       = $sheet.Name
        range       = $target.Address(0, 0)
        written     = $rowCount * $columnCount
        overwritten = $before
        cells       = $after
    }
}

<#
  The file format for a path's extension.

  Named rather than inferred by Excel, because `SaveAs` with no format argument writes whatever
  the workbook currently is - so saving a new workbook as `report.csv` produces an xlsx file
  called `report.csv`, which opens as a garbled single cell somewhere else entirely and is
  reported as data corruption. The mismatch is silent at the point it is made.
#>
function Get-ExcelFormat {
    param([string]$Path)

    switch ([IO.Path]::GetExtension($Path).ToLowerInvariant()) {
        '.xlsx' { return 51 }   # xlOpenXMLWorkbook
        '.xlsm' { return 52 }   # xlOpenXMLWorkbookMacroEnabled
        '.xlsb' { return 50 }   # xlExcel12
        '.xls'  { return 56 }   # xlExcel8
        '.csv'  { return 6 }    # xlCSV
        '.txt'  { return -4158 }# xlCurrentPlatformText
        default { throw "Cannot save as '$([IO.Path]::GetExtension($Path))'. Use .xlsx, .xlsm, .xlsb, .xls, .csv or .txt." }
    }
}

<#
  Runs something with Excel's own prompts suppressed, and always puts them back.

  Every dialog Excel raises here has nobody to answer it: "a file named that already exists,
  replace it?", "data may be lost in this format", "are you sure you want to delete this sheet?".
  Left on, the call does not fail - it *hangs* until the tool's timeout, and the reported symptom
  is Excel being slow. Restored in a finally, because leaving alerts off would silently disarm the
  confirmations the user gets when they work in Excel themselves afterwards.
#>
function Invoke-WithoutAlerts {
    param($App, [scriptblock]$Action)

    $previous = $App.DisplayAlerts
    try {
        $App.DisplayAlerts = $false
        return & $Action
    } finally {
        try { $App.DisplayAlerts = $previous } catch { }
    }
}

<#
  Creates a workbook and saves it to a path.

  ## Why it saves immediately rather than leaving it unsaved

  Everything else here leaves the workbook dirty on purpose: it is somebody's open file and they
  decide whether the change is kept. A workbook that does not exist yet has nothing to lose and no
  previous state to preserve, and an unsaved `Book1` is not a file anyone can be handed - the
  request was to create files, so it creates a file.

  ## What it refuses

  It will not write over an existing file unless asked in so many words. Excel's own SaveAs would
  do it without a murmur once alerts are off, and "create me a report" landing on last quarter's
  is not a mistake that announces itself.
#>
function Invoke-ExcelCreate {
    param($Request)

    $path = $Request.path
    if ([string]::IsNullOrWhiteSpace($path)) { throw 'No path was given.' }

    # Resolved against nothing: the caller has already confined it, and re-resolving a relative
    # path here would resolve it against the worker's own directory.
    if (-not [IO.Path]::IsPathRooted($path)) { throw "'$path' is not a full path." }
    $format = Get-ExcelFormat -Path $path

    $overwrite = $false
    if ($null -ne $Request.overwrite) { $overwrite = [bool]$Request.overwrite }
    $existed = Test-Path -LiteralPath $path
    if ($existed -and -not $overwrite) {
        throw "There is already a file at '$path'. Ask for overwrite if replacing it is intended."
    }

    $folder = [IO.Path]::GetDirectoryName($path)
    if (-not [string]::IsNullOrWhiteSpace($folder) -and -not (Test-Path -LiteralPath $folder)) {
        throw "The folder '$folder' does not exist."
    }

    $app = $null
    $started = $false
    try {
        $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    } catch {
        $app = New-Object -ComObject Excel.Application
        $script:apps['Excel.Application'] = $app
        $started = $true
    }
    $app.Visible = $true

    $names = @()
    if ($null -ne $Request.sheets) { $names = @($Request.sheets) }

    $wb = $app.Workbooks.Add()
    try {
        if ($names.Count -gt 0) {
            # The first sheet is renamed rather than added-then-deleted, so a new workbook never
            # passes through a state with two sheets one of which is about to vanish.
            $wb.Worksheets.Item(1).Name = [string]$names[0]
            for ($i = 1; $i -lt $names.Count; $i++) {
                $added = $wb.Worksheets.Add([System.Reflection.Missing]::Value, $wb.Worksheets.Item($wb.Worksheets.Count))
                $added.Name = [string]$names[$i]
            }
        }

        Invoke-WithoutAlerts -App $app -Action { $wb.SaveAs($path, $format) } | Out-Null
    } catch {
        # A workbook that could not be saved must not be left open and untitled: the next call
        # would find a stray `Book1` and the user would be looking at a window nobody asked for.
        try { Invoke-WithoutAlerts -App $app -Action { $wb.Close($false) } | Out-Null } catch { }
        throw
    }

    return @{
        workbook = $wb.Name
        fullName = $wb.FullName
        sheets   = @(Get-SheetNames -Workbook $wb)
        started  = $started
        replaced = $existed
    }
}

<#
  Saves an open workbook, optionally to a new path.

  Separate from every write tool on purpose. `excel_write_range` and `excel_write_macro` leave the
  workbook dirty so somebody can look at the result and close without saving, and folding a save
  into them would remove the only escape hatch those writes have. Saving is therefore its own act,
  asked for separately.
#>
function Invoke-ExcelSave {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $wasDirty = -not [bool]$wb.Saved

    $path = $Request.path
    if ([string]::IsNullOrWhiteSpace($path)) {
        if ([bool]$wb.ReadOnly) {
            throw "'$($wb.Name)' is open read-only, so it cannot be saved in place. Give a path to save a copy instead."
        }
        <#
          A workbook that has never been saved has no path to save to.

          `Save()` on one does not fail - it opens the Save As dialog, and with alerts suppressed
          it blocks until the tool times out. Refusing with a sentence is better than a timeout
          that points at nothing.
        #>
        if ($wb.Path -eq '') {
            throw "'$($wb.Name)' has never been saved, so there is nowhere to save it. Give a path."
        }
        Invoke-WithoutAlerts -App $app -Action { $wb.Save() } | Out-Null
        return @{
            workbook = $wb.Name
            fullName = $wb.FullName
            savedAs  = $false
            wasDirty = $wasDirty
            replaced = $false
        }
    }

    if (-not [IO.Path]::IsPathRooted($path)) { throw "'$path' is not a full path." }
    $format = Get-ExcelFormat -Path $path

    $overwrite = $false
    if ($null -ne $Request.overwrite) { $overwrite = [bool]$Request.overwrite }
    $existed = Test-Path -LiteralPath $path
    if ($existed -and -not $overwrite) {
        throw "There is already a file at '$path'. Ask for overwrite if replacing it is intended."
    }

    $folder = [IO.Path]::GetDirectoryName($path)
    if (-not [string]::IsNullOrWhiteSpace($folder) -and -not (Test-Path -LiteralPath $folder)) {
        throw "The folder '$folder' does not exist."
    }

    Invoke-WithoutAlerts -App $app -Action { $wb.SaveAs($path, $format) } | Out-Null
    return @{
        workbook = $wb.Name
        fullName = $wb.FullName
        savedAs  = $true
        wasDirty = $wasDirty
        replaced = $existed
    }
}

<#
  Adding, renaming, deleting, copying and reordering sheets.

  One operation with an action rather than five tools, which is CLAUDE.md section 17's rule and
  here it is also the honest shape: these are five verbs over one noun, they share every argument,
  and a model choosing between five nearly identical tool descriptions chooses worse than one
  choosing between five named actions.

  Nothing here saves. A structural change to somebody's workbook is exactly as reversible as a
  cell write - close without saving - and it should not be less so because it happened to be a
  sheet rather than a range.
#>
function Invoke-ExcelSheets {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $action = [string]$Request.action
    $before = @(Get-SheetNames -Workbook $wb)

    switch ($action) {
        'list' { }

        'add' {
            $name = [string]$Request.sheet
            if ([string]::IsNullOrWhiteSpace($name)) { throw 'No sheet name was given to add.' }
            if ($before -contains $name) { throw "'$($wb.Name)' already has a sheet called '$name'." }
            # Added at the end unless a position is given, because appending is what somebody means
            # by "add a sheet" and inserting before the active one is a surprise.
            $sheet = $wb.Worksheets.Add([System.Reflection.Missing]::Value, $wb.Worksheets.Item($wb.Worksheets.Count))
            $sheet.Name = $name
            if ($null -ne $Request.position) {
                $index = [int]$Request.position
                if ($index -lt 1) { $index = 1 }
                if ($index -gt $wb.Worksheets.Count) { $index = $wb.Worksheets.Count }
                if ($index -eq 1) { $sheet.Move($wb.Worksheets.Item(1)) }
                else { $sheet.Move([System.Reflection.Missing]::Value, $wb.Worksheets.Item($index - 1)) }
            }
        }

        'rename' {
            $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet
            $name = [string]$Request.newName
            if ([string]::IsNullOrWhiteSpace($name)) { throw 'No new name was given.' }
            if (($before -contains $name) -and ($sheet.Name -ne $name)) {
                throw "'$($wb.Name)' already has a sheet called '$name'."
            }
            $sheet.Name = $name
        }

        'delete' {
            $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet
            <#
              Refused here rather than left to Excel.

              Excel will not delete the last visible sheet either, but it says so in a dialog -
              which, with alerts suppressed, means the call simply does nothing and reports
              success. Saying it plainly is the difference between an answer and a lie.
            #>
            if ($wb.Worksheets.Count -le 1) {
                throw "'$($sheet.Name)' is the only sheet in $($wb.Name); a workbook must keep one."
            }
            Invoke-WithoutAlerts -App $app -Action { $sheet.Delete() } | Out-Null
        }

        'copy' {
            $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet
            $name = [string]$Request.newName
            if (($name -ne '') -and ($before -contains $name)) {
                throw "'$($wb.Name)' already has a sheet called '$name'."
            }
            $sheet.Copy([System.Reflection.Missing]::Value, $wb.Worksheets.Item($wb.Worksheets.Count))
            # The copy is the active sheet immediately afterwards, which is how it is renamed -
            # Excel names it "Sheet (2)" and there is no handle returned by Copy to use instead.
            if ($name -ne '') { $wb.ActiveSheet.Name = $name }
        }

        'move' {
            $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet
            if ($null -eq $Request.position) { throw 'No position was given to move it to.' }
            $index = [int]$Request.position
            if ($index -lt 1) { $index = 1 }
            if ($index -gt $wb.Worksheets.Count) { $index = $wb.Worksheets.Count }
            if ($index -eq 1) { $sheet.Move($wb.Worksheets.Item(1)) }
            else { $sheet.Move([System.Reflection.Missing]::Value, $wb.Worksheets.Item($index)) }
        }

        default { throw "Unknown sheet action '$action'. Use list, add, rename, delete, copy or move." }
    }

    return @{
        workbook = $wb.Name
        action   = $action
        before   = $before
        sheets   = @(Get-SheetNames -Workbook $wb)
        saved    = [bool]$wb.Saved
    }
}

<#
  Charts and pivot tables over data already in a workbook.

  ## Names cross the boundary, never numbers

  The tool offers chart types and summary functions by name and they are mapped to Excel's
  constants here. A number from the model would be a constant nobody can read in the approval
  prompt, and a wrong one draws a different chart without saying so.

  ## Nothing here saves, and a failed create takes its half-made object with it

  Like every other write in this file the workbook is left dirty, so closing without saving is the
  undo. A request is retried whole when Excel is busy (see the loop at the bottom), so a create
  that fails part-way removes the chart, pivot table or sheet it had already made: otherwise the
  retry would leave two.
#>
$script:ChartTypes = @{
    'column' = 51; 'stackedColumn' = 52; 'stackedColumn100' = 53
    'bar' = 57; 'stackedBar' = 58; 'stackedBar100' = 59
    'line' = 4; 'lineMarkers' = 65; 'stackedLine' = 63
    'pie' = 5; 'doughnut' = -4120
    'area' = 1; 'stackedArea' = 76
    'scatter' = -4169; 'scatterLines' = 74; 'scatterSmooth' = 72
    'bubble' = 15; 'radar' = -4151; 'radarFilled' = 82
    'histogram' = 118; 'pareto' = 122; 'waterfall' = 119; 'treemap' = 117
    'sunburst' = 120; 'boxWhisker' = 121; 'funnel' = 123
}

# Summary functions (XlConsolidationFunction) and "show values as" (XlPivotFieldCalculation).
$script:PivotFunctions = @{
    'sum' = -4157; 'count' = -4112; 'average' = -4106; 'max' = -4136; 'min' = -4139
    'product' = -4149; 'countNumbers' = -4113; 'stdDev' = -4155; 'var' = -4164
}
$script:PivotShowAs = @{ 'normal' = -4143; 'percentOfTotal' = 8; 'percentOfRow' = 6; 'percentOfColumn' = 7 }

function Get-ChartTypeCode {
    param([string]$Name)

    if (-not $script:ChartTypes.ContainsKey($Name)) {
        throw "Unknown chart type '$Name'. Use one of: $(($script:ChartTypes.Keys | Sort-Object) -join ', ')."
    }
    return [int]$script:ChartTypes[$Name]
}

function Get-ChartTypeName {
    param($Code)

    foreach ($key in $script:ChartTypes.Keys) {
        if ([int]$script:ChartTypes[$key] -eq [int]$Code) { return $key }
    }
    # xlCombination: a chart whose series were given different types.
    if ([int]$Code -eq -4111) { return 'combo' }
    return "excel type $Code"
}

<#
  The block of data a chart or pivot table is made from.

  A named range wins. Without one it is the block around the top-left of the used range - the
  CurrentRegion - rather than UsedRange itself, which also counts cells that were formatted once
  and are empty now, and a pivot table over a trailing empty column refuses to be made.
  The approval preview asks this same function, so what is shown is what will be used.
#>
function Get-DataRange {
    param($Sheet, [string]$Address)

    if (-not [string]::IsNullOrWhiteSpace($Address)) {
        # The comma matters: a Range is enumerable, and a function returning one bare hands back its cells.
        try { return ,$Sheet.Range($Address) }
        catch { throw "'$Address' is not a range Excel recognises on the sheet '$($Sheet.Name)'. Give it as A1:D20, without the sheet name." }
    }
    $used = $Sheet.UsedRange
    $first = $used.Cells.Item(1, 1)
    if ([int]$used.Rows.Count -eq 1 -and [int]$used.Columns.Count -eq 1 -and [string]::IsNullOrWhiteSpace([string]$first.Text)) {
        throw "The sheet '$($Sheet.Name)' has no data. Name the sheet that holds it, or the range."
    }
    return ,$first.CurrentRegion
}

# The first row of each area, as displayed. Capped, because a range can be thousands wide.
function Get-RangeHeaders {
    param($Range)

    $headers = @()
    for ($a = 1; $a -le $Range.Areas.Count; $a++) {
        $area = $Range.Areas.Item($a)
        $count = [Math]::Min([int]$area.Columns.Count, 200)
        for ($c = 1; $c -le $count; $c++) { $headers += [string]$area.Cells.Item(1, $c).Text }
    }
    return ,$headers
}

function Invoke-ExcelRangeShape {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet
    $range = Get-DataRange -Sheet $sheet -Address $Request.range
    $columns = 0
    for ($a = 1; $a -le $range.Areas.Count; $a++) { $columns += [int]$range.Areas.Item($a).Columns.Count }
    return @{
        workbook = $wb.Name
        sheet    = $sheet.Name
        address  = $range.Address($false, $false)
        rows     = [int]$range.Areas.Item(1).Rows.Count
        columns  = $columns
        areas    = [int]$range.Areas.Count
        headers  = (Get-RangeHeaders -Range $range)
        sheets   = @(Get-SheetNames -Workbook $wb)
    }
}

# A sheet by name, or $null. Get-Worksheet throws, which is right for a source and wrong for a
# destination that may be about to be created.
function Find-SheetOrNull {
    param($Workbook, [string]$Name)

    foreach ($ws in $Workbook.Worksheets) { if ($ws.Name -eq $Name) { return $ws } }
    return $null
}

# A new sheet at the end, named as asked, made unique and kept to Excel's 31 characters.
function Add-NamedSheet {
    param($Workbook, [string]$Name)

    $base = $Name
    if ($base.Length -gt 31) { $base = $base.Substring(0, 31) }
    $candidate = $base
    $n = 2
    while ($null -ne (Find-SheetOrNull -Workbook $Workbook -Name $candidate)) {
        $suffix = " ($n)"
        $candidate = $base.Substring(0, [Math]::Min($base.Length, 31 - $suffix.Length)) + $suffix
        $n++
    }
    $sheet = $Workbook.Worksheets.Add([System.Reflection.Missing]::Value, $Workbook.Worksheets.Item($Workbook.Worksheets.Count))
    $sheet.Name = $candidate
    return $sheet
}

# A cell just right of whatever a sheet already holds, so a new object never covers data.
function Get-FreeAnchor {
    param($Sheet, [int]$Gap)

    $used = $Sheet.UsedRange
    if ([int]$used.Rows.Count -eq 1 -and [int]$used.Columns.Count -eq 1 -and [string]::IsNullOrWhiteSpace([string]$used.Cells.Item(1, 1).Text)) {
        return ,$Sheet.Range('A3')
    }
    return ,$Sheet.Cells.Item([int]$used.Row, [int]$used.Column + [int]$used.Columns.Count + $Gap)
}

function Find-ChartObject {
    param($Workbook, [string]$Name)

    if ([string]::IsNullOrWhiteSpace($Name)) { throw 'No chart name was given. Use action "list" to see the charts.' }
    $known = @()
    foreach ($ws in $Workbook.Worksheets) {
        $objects = $ws.ChartObjects()
        for ($i = 1; $i -le $objects.Count; $i++) {
            $co = $objects.Item($i)
            if ($co.Name -eq $Name) { return @{ object = $co; sheet = $ws } }
            $known += "$($ws.Name)!$($co.Name)"
        }
    }
    if ($known.Count -eq 0) { throw "There are no charts in $($Workbook.Name)." }
    throw "No chart named '$Name' in $($Workbook.Name). Charts: $($known -join ', ')."
}

<#
  A chart as it actually is, read back after any change.

  Each series' SERIES formula is included because it is the ground truth of what is plotted -
  which cells are the name, the categories and the values - and a chart that looks right with
  the wrong column behind it is the mistake a picture does not show.
#>
function Get-ChartSummary {
    param($ChartObject, $Sheet)

    $chart = $ChartObject.Chart
    $summary = [ordered]@{
        name  = [string]$ChartObject.Name
        sheet = [string]$Sheet.Name
        at    = [string]$ChartObject.TopLeftCell.Address($false, $false)
        to    = [string]$ChartObject.BottomRightCell.Address($false, $false)
    }
    try { $summary.type = Get-ChartTypeName -Code ([int]$chart.ChartType) } catch { $summary.type = 'unknown' }
    try { if ([bool]$chart.HasTitle) { $summary.title = [string]$chart.ChartTitle.Text } } catch { }
    try { if ($null -ne $chart.PivotLayout) { $summary.pivot = $true } } catch { }
    $series = @()
    try {
        $all = $chart.SeriesCollection()
        for ($i = 1; $i -le $all.Count; $i++) {
            $s = $all.Item($i)
            $entry = [ordered]@{ name = [string]$s.Name }
            try { $entry.formula = [string]$s.Formula } catch { }
            try { $entry.type = Get-ChartTypeName -Code ([int]$s.ChartType) } catch { }
            try { if ([int]$s.AxisGroup -eq 2) { $entry.secondaryAxis = $true } } catch { }
            $series += $entry
        }
    } catch { }
    $summary.series = $series
    return $summary
}

<#
  Everything about a chart's look that a request can set, for create and update alike.

  Returns notes rather than throwing for what a chart type simply does not have - a pie has no
  axes to title - because refusing the whole chart over a missing axis title is worse than
  drawing it and saying so. A named series that does not exist does throw: that is a wrong
  instruction, not a property the chart lacks.
#>
function Set-ChartOptions {
    param($Chart, $Request)

    $notes = @()
    if ($null -ne $Request.title) {
        $title = [string]$Request.title
        if ($title -eq '') { $Chart.HasTitle = $false }
        else { $Chart.HasTitle = $true; $Chart.ChartTitle.Text = $title }
    }
    foreach ($axis in @(@{ key = 'xAxisTitle'; kind = 1; label = 'category (x)' }, @{ key = 'yAxisTitle'; kind = 2; label = 'value (y)' })) {
        $value = $Request.($axis.key)
        if ($null -eq $value) { continue }
        try {
            $ax = $Chart.Axes($axis.kind)
            if ([string]$value -eq '') { $ax.HasTitle = $false }
            else { $ax.HasTitle = $true; $ax.AxisTitle.Text = [string]$value }
        } catch {
            $notes += "This kind of chart has no $($axis.label) axis, so that title was not set."
        }
    }
    if ($null -ne $Request.valueFormat) {
        try { $Chart.Axes(2).TickLabels.NumberFormat = [string]$Request.valueFormat }
        catch { $notes += 'This kind of chart has no value axis, so the number format was not set.' }
    }
    if ($null -ne $Request.legend) {
        $where = [string]$Request.legend
        if ($where -eq 'none') { $Chart.HasLegend = $false }
        else {
            $Chart.HasLegend = $true
            $positions = @{ 'bottom' = -4107; 'top' = -4160; 'right' = -4152; 'left' = -4131 }
            if ($positions.ContainsKey($where)) { $Chart.Legend.Position = $positions[$where] }
        }
    }
    if ($null -ne $Request.series) {
        $all = $Chart.SeriesCollection()
        foreach ($wanted in @($Request.series)) {
            if ($null -eq $wanted) { continue }
            $match = $null
            $names = @()
            for ($i = 1; $i -le $all.Count; $i++) {
                $names += [string]$all.Item($i).Name
                if ([string]$all.Item($i).Name -eq [string]$wanted.name) { $match = $all.Item($i) }
            }
            if ($null -eq $match) { throw "The chart has no series called '$($wanted.name)'. Its series: $($names -join ', ')." }
            if ($null -ne $wanted.type) { $match.ChartType = Get-ChartTypeCode -Name ([string]$wanted.type) }
            if ($null -ne $wanted.secondaryAxis) {
                if ([bool]$wanted.secondaryAxis) { $match.AxisGroup = 2 } else { $match.AxisGroup = 1 }
            }
        }
    }
    if ($null -ne $Request.dataLabels) {
        $all = $Chart.SeriesCollection()
        for ($i = 1; $i -le $all.Count; $i++) { $all.Item($i).HasDataLabels = [bool]$Request.dataLabels }
    }
    if ($null -ne $Request.style) {
        try { $Chart.ChartStyle = [int]$Request.style }
        catch { $notes += "Style $($Request.style) does not exist for this chart, so the style was left as it was." }
    }
    return ,$notes
}

function Set-ChartSource {
    param($Chart, $Source, [string]$SeriesIn)

    if ($SeriesIn -eq 'rows') { $Chart.SetSourceData($Source, 1) | Out-Null }
    elseif ($SeriesIn -eq 'columns') { $Chart.SetSourceData($Source, 2) | Out-Null }
    else { $Chart.SetSourceData($Source) | Out-Null }
}

function New-ExcelChart {
    param($App, $Workbook, $Request)

    $type = Get-ChartTypeCode -Name ([string]$Request.type)
    $dataSheet = Get-Worksheet -Workbook $Workbook -Name $Request.sheet
    $source = Get-DataRange -Sheet $dataSheet -Address $Request.range

    $name = [string]$Request.name
    if ($name -ne '') {
        foreach ($ws in $Workbook.Worksheets) {
            $objects = $ws.ChartObjects()
            for ($i = 1; $i -le $objects.Count; $i++) {
                if ($objects.Item($i).Name -eq $name) { throw "There is already a chart called '$name' on '$($ws.Name)'. Pick another name, or update that one." }
            }
        }
    }

    $target = $dataSheet
    $addedSheet = $false
    $chartObject = $null
    try {
        if (-not [string]::IsNullOrWhiteSpace($Request.placeOn)) {
            $target = Find-SheetOrNull -Workbook $Workbook -Name ([string]$Request.placeOn)
            if ($null -eq $target) {
                $target = Add-NamedSheet -Workbook $Workbook -Name ([string]$Request.placeOn)
                $addedSheet = $true
            }
        }
        if (-not [string]::IsNullOrWhiteSpace($Request.at)) { $anchor = $target.Range([string]$Request.at).Cells.Item(1, 1) }
        elseif ($addedSheet) { $anchor = $target.Range('B2') }
        else { $anchor = Get-FreeAnchor -Sheet $target -Gap 1 }

        $width = 480.0
        $height = 288.0
        if ($null -ne $Request.width) { $width = [double]$Request.width }
        if ($null -ne $Request.height) { $height = [double]$Request.height }

        try {
            $shape = $target.Shapes.AddChart2(-1, $type, [double]$anchor.Left, [double]$anchor.Top, $width, $height)
            $chartObject = $target.ChartObjects($shape.Name)
        } catch {
            # AddChart2 is Excel 2013 and later; the newer chart types are 2016 and later.
            if ($type -ge 117) { throw "This Excel cannot draw a $($Request.type) chart - that needs Excel 2016 or later. Try column, bar or line." }
            $chartObject = $target.ChartObjects().Add([double]$anchor.Left, [double]$anchor.Top, $width, $height)
            $chartObject.Chart.ChartType = $type
        }
        $chart = $chartObject.Chart
        Set-ChartSource -Chart $chart -Source $source -SeriesIn ([string]$Request.seriesIn)
        if ($name -ne '') { $chartObject.Name = $name }
        $notes = Set-ChartOptions -Chart $chart -Request $Request
    } catch {
        if ($null -ne $chartObject) { try { $chartObject.Delete() | Out-Null } catch { } }
        if ($addedSheet) { try { Invoke-WithoutAlerts -App $App -Action { $target.Delete() } | Out-Null } catch { } }
        throw
    }

    return @{
        workbook   = $Workbook.Name
        source     = "$($dataSheet.Name)!$($source.Address($false, $false))"
        chart      = (Get-ChartSummary -ChartObject $chartObject -Sheet $target)
        addedSheet = $(if ($addedSheet) { [string]$target.Name } else { $null })
        notes      = $notes
        saved      = [bool]$Workbook.Saved
    }
}

function Invoke-ExcelChart {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $action = [string]$Request.action

    if ($action -eq 'list') {
        $charts = @()
        foreach ($ws in $wb.Worksheets) {
            if (-not [string]::IsNullOrWhiteSpace($Request.sheet) -and $ws.Name -ne [string]$Request.sheet) { continue }
            $objects = $ws.ChartObjects()
            for ($i = 1; $i -le $objects.Count; $i++) { $charts += Get-ChartSummary -ChartObject $objects.Item($i) -Sheet $ws }
        }
        $chartSheets = @()
        foreach ($c in $wb.Charts) { $chartSheets += [string]$c.Name }
        return @{ workbook = $wb.Name; charts = $charts; chartSheets = $chartSheets }
    }

    if ($action -eq 'create') { return New-ExcelChart -App $app -Workbook $wb -Request $Request }

    $found = Find-ChartObject -Workbook $wb -Name ([string]$Request.name)

    if ($action -eq 'update') {
        $chart = $found.object.Chart
        if (-not [string]::IsNullOrWhiteSpace($Request.type)) { $chart.ChartType = Get-ChartTypeCode -Name ([string]$Request.type) }
        if (-not [string]::IsNullOrWhiteSpace($Request.range)) {
            $dataSheet = $found.sheet
            if (-not [string]::IsNullOrWhiteSpace($Request.sheet)) { $dataSheet = Get-Worksheet -Workbook $wb -Name $Request.sheet }
            Set-ChartSource -Chart $chart -Source (Get-DataRange -Sheet $dataSheet -Address $Request.range) -SeriesIn ([string]$Request.seriesIn)
        }
        if ($null -ne $Request.width) { $found.object.Width = [double]$Request.width }
        if ($null -ne $Request.height) { $found.object.Height = [double]$Request.height }
        if (-not [string]::IsNullOrWhiteSpace($Request.at)) {
            $cell = $found.sheet.Range([string]$Request.at).Cells.Item(1, 1)
            $found.object.Left = [double]$cell.Left
            $found.object.Top = [double]$cell.Top
        }
        if (-not [string]::IsNullOrWhiteSpace($Request.newName)) { $found.object.Name = [string]$Request.newName }
        $notes = Set-ChartOptions -Chart $chart -Request $Request
        return @{
            workbook = $wb.Name
            chart    = (Get-ChartSummary -ChartObject $found.object -Sheet $found.sheet)
            notes    = $notes
            saved    = [bool]$wb.Saved
        }
    }

    if ($action -eq 'delete') {
        $summary = Get-ChartSummary -ChartObject $found.object -Sheet $found.sheet
        $found.object.Delete() | Out-Null
        return @{ workbook = $wb.Name; deleted = $summary; saved = [bool]$wb.Saved }
    }

    if ($action -eq 'picture') {
        # A temporary PNG the host reads and removes, so the model can see what it drew.
        $file = Join-Path ([IO.Path]::GetTempPath()) ('light-code-chart-' + [guid]::NewGuid().ToString('N') + '.png')
        $found.object.Chart.Export($file, 'PNG') | Out-Null
        if (-not (Test-Path -LiteralPath $file)) { throw "Excel could not export '$($found.object.Name)' as a picture." }
        return @{ workbook = $wb.Name; file = $file; chart = (Get-ChartSummary -ChartObject $found.object -Sheet $found.sheet) }
    }

    throw "Unknown chart action '$action'. Use list, create, update, delete or picture."
}

function Find-PivotTable {
    param($Workbook, [string]$Name)

    if ([string]::IsNullOrWhiteSpace($Name)) { throw 'No pivot table name was given. Use action "list" to see them.' }
    $known = @()
    foreach ($ws in $Workbook.Worksheets) {
        $tables = $ws.PivotTables()
        for ($i = 1; $i -le $tables.Count; $i++) {
            $pt = $tables.Item($i)
            if ($pt.Name -eq $Name) { return @{ table = $pt; sheet = $ws } }
            $known += "$($ws.Name)!$($pt.Name)"
        }
    }
    if ($known.Count -eq 0) { throw "There are no pivot tables in $($Workbook.Name)." }
    throw "No pivot table named '$Name' in $($Workbook.Name). Pivot tables: $($known -join ', ')."
}

# Names from one of a pivot table's field collections, empty when it has none.
function Get-PivotFieldNames {
    param($Table, [string]$Which)

    $names = @()
    try {
        # Called as methods: read as properties ($Table.$Which) they come back empty over COM.
        if ($Which -eq 'RowFields') { $fields = $Table.RowFields() }
        elseif ($Which -eq 'ColumnFields') { $fields = $Table.ColumnFields() }
        elseif ($Which -eq 'DataFields') { $fields = $Table.DataFields() }
        else { $fields = $Table.PageFields() }
        for ($i = 1; $i -le $fields.Count; $i++) { $names += [string]$fields.Item($i).Name }
    } catch { }
    return ,$names
}

function Get-PivotSummary {
    param($Table, $Sheet)

    return [ordered]@{
        name     = [string]$Table.Name
        sheet    = [string]$Sheet.Name
        location = [string]$Table.TableRange2.Address($false, $false)
        source   = [string]$Table.SourceData
        rows     = (Get-PivotFieldNames -Table $Table -Which 'RowFields')
        columns  = (Get-PivotFieldNames -Table $Table -Which 'ColumnFields')
        values   = (Get-PivotFieldNames -Table $Table -Which 'DataFields')
        filters  = (Get-PivotFieldNames -Table $Table -Which 'PageFields')
    }
}

# A pivot table's body as displayed, bounded, so the model can report the numbers it made.
function Read-RangeText {
    param($Range, [int]$MaxRows, [int]$MaxColumns)

    $rowCount = [int]$Range.Rows.Count
    $columnCount = [int]$Range.Columns.Count
    $rows = [Math]::Min($rowCount, $MaxRows)
    $columns = [Math]::Min($columnCount, $MaxColumns)
    $out = @()
    for ($r = 1; $r -le $rows; $r++) {
        $line = @()
        for ($c = 1; $c -le $columns; $c++) { $line += [string]$Range.Cells.Item($r, $c).Text }
        $out += ,$line
    }
    return @{ rows = $out; totalRows = $rowCount; totalColumns = $columnCount }
}

function Resolve-PivotField {
    param($Headers, [string]$Name)

    foreach ($h in $Headers) { if ($h -eq $Name) { return $h } }
    throw "The data has no column called '$Name'. Its columns: $($Headers -join ', ')."
}

function New-ExcelPivot {
    param($App, $Workbook, $Request)

    $sourceSheet = Get-Worksheet -Workbook $Workbook -Name $Request.sheet
    $source = Get-DataRange -Sheet $sourceSheet -Address $Request.range
    if ([int]$source.Areas.Count -gt 1) { throw 'A pivot table is made from one block of data, not several ranges.' }
    if ([int]$source.Rows.Count -lt 2) { throw 'A pivot table needs a header row and at least one row of data.' }

    $headers = Get-RangeHeaders -Range $source
    for ($i = 0; $i -lt $headers.Count; $i++) {
        if ([string]::IsNullOrWhiteSpace($headers[$i])) {
            $cell = $source.Cells.Item(1, $i + 1).Address($false, $false)
            throw "The data's column $($i + 1) (header cell $cell) has no heading. Every column a pivot table reads needs one."
        }
    }

    # Every field is checked before anything is created, so a typo costs nothing.
    $rows = @(); $columns = @(); $filters = @(); $values = @()
    foreach ($f in @($Request.rows)) { if ($null -ne $f) { $rows += Resolve-PivotField -Headers $headers -Name ([string]$f) } }
    foreach ($f in @($Request.columns)) { if ($null -ne $f) { $columns += Resolve-PivotField -Headers $headers -Name ([string]$f) } }
    foreach ($f in @($Request.filters)) { if ($null -ne $f) { $filters += Resolve-PivotField -Headers $headers -Name ([string]$f) } }
    foreach ($v in @($Request.values)) {
        if ($null -eq $v) { continue }
        $fn = 'sum'
        if (-not [string]::IsNullOrWhiteSpace($v.summarize)) { $fn = [string]$v.summarize }
        if (-not $script:PivotFunctions.ContainsKey($fn)) { throw "Unknown summary '$fn'. Use one of: $(($script:PivotFunctions.Keys | Sort-Object) -join ', ')." }
        $showAs = 'normal'
        if (-not [string]::IsNullOrWhiteSpace($v.showAs)) { $showAs = [string]$v.showAs }
        if (-not $script:PivotShowAs.ContainsKey($showAs)) { throw "Unknown 'show as' '$showAs'. Use one of: $(($script:PivotShowAs.Keys | Sort-Object) -join ', ')." }
        $values += @{ field = (Resolve-PivotField -Headers $headers -Name ([string]$v.field)); fn = $fn; showAs = $showAs; caption = [string]$v.caption; numberFormat = [string]$v.numberFormat }
    }
    if ($rows.Count + $columns.Count + $values.Count -eq 0) { throw 'Name at least one column to put in rows, columns or values.' }

    $name = [string]$Request.name
    if ($name -ne '') {
        foreach ($ws in $Workbook.Worksheets) {
            $tables = $ws.PivotTables()
            for ($i = 1; $i -le $tables.Count; $i++) {
                if ($tables.Item($i).Name -eq $name) { throw "There is already a pivot table called '$name' on '$($ws.Name)'." }
            }
        }
    }

    $target = $null
    $addedSheet = $false
    $table = $null
    $chartName = $null
    try {
        if (-not [string]::IsNullOrWhiteSpace($Request.placeOn)) { $target = Find-SheetOrNull -Workbook $Workbook -Name ([string]$Request.placeOn) }
        if ($null -eq $target) {
            $sheetName = [string]$Request.placeOn
            if ([string]::IsNullOrWhiteSpace($sheetName)) { $sheetName = "Pivot of $($sourceSheet.Name)" }
            $target = Add-NamedSheet -Workbook $Workbook -Name $sheetName
            $addedSheet = $true
        }
        if (-not [string]::IsNullOrWhiteSpace($Request.at)) { $destination = $target.Range([string]$Request.at).Cells.Item(1, 1) }
        elseif ($addedSheet) { $destination = $target.Range('A3') }
        else { $destination = Get-FreeAnchor -Sheet $target -Gap 2 }

        # As an R1C1 string with the sheet quoted: the form PivotCaches.Create documents, and the
        # one that survives a sheet name with spaces or an apostrophe.
        $sourceRef = "'" + $sourceSheet.Name.Replace("'", "''") + "'!" + $source.Address($true, $true, -4150)
        $cache = $Workbook.PivotCaches().Create(1, $sourceRef)
        if ($name -ne '') { $table = $cache.CreatePivotTable($destination, $name) }
        else { $table = $cache.CreatePivotTable($destination) }

        $table.ManualUpdate = $true
        $position = 1
        foreach ($f in $rows) { $field = $table.PivotFields($f); $field.Orientation = 1; $field.Position = $position; $position++ }
        $position = 1
        foreach ($f in $columns) { $field = $table.PivotFields($f); $field.Orientation = 2; $field.Position = $position; $position++ }
        $position = 1
        foreach ($f in $filters) { $field = $table.PivotFields($f); $field.Orientation = 3; $field.Position = $position; $position++ }
        foreach ($v in $values) {
            $dataField = $table.AddDataField($table.PivotFields($v.field), [System.Reflection.Missing]::Value, [int]$script:PivotFunctions[$v.fn])
            if ($v.caption -ne '') {
                # A caption may not equal a source column's name; Excel's own workaround is a space.
                $caption = $v.caption
                foreach ($h in $headers) { if ($h -eq $caption) { $caption = "$caption " } }
                $dataField.Caption = $caption
            }
            if ($v.numberFormat -ne '') { $dataField.NumberFormat = $v.numberFormat }
            if ($v.showAs -ne 'normal') { $dataField.Calculation = [int]$script:PivotShowAs[$v.showAs] }
        }
        if (-not [string]::IsNullOrWhiteSpace($Request.layout)) {
            $layouts = @{ 'compact' = 0; 'tabular' = 1; 'outline' = 2 }
            if (-not $layouts.ContainsKey([string]$Request.layout)) { throw "Unknown layout '$($Request.layout)'. Use compact, tabular or outline." }
            $table.RowAxisLayout([int]$layouts[[string]$Request.layout]) | Out-Null
        }
        # The total row at the bottom is Excel's ColumnGrand; the total column on the right is RowGrand.
        if ($null -ne $Request.grandTotalRow) { $table.ColumnGrand = [bool]$Request.grandTotalRow }
        if ($null -ne $Request.grandTotalColumn) { $table.RowGrand = [bool]$Request.grandTotalColumn }
        $table.ManualUpdate = $false

        if (-not [string]::IsNullOrWhiteSpace($Request.chartType)) {
            $code = Get-ChartTypeCode -Name ([string]$Request.chartType)
            $around = $table.TableRange2
            $shape = $target.Shapes.AddChart2(-1, $code, [double]$around.Left + [double]$around.Width + 20, [double]$around.Top, 480.0, 288.0)
            # A chart whose source is a pivot table becomes a pivot chart, following its filters.
            $shape.Chart.SetSourceData($table.TableRange1) | Out-Null
            $chartName = [string]$shape.Name
        }
    } catch {
        if ($null -ne $table) { try { $table.TableRange2.Clear() | Out-Null } catch { } }
        if ($addedSheet -and $null -ne $target) { try { Invoke-WithoutAlerts -App $App -Action { $target.Delete() } | Out-Null } catch { } }
        throw
    }

    return @{
        workbook   = $Workbook.Name
        source     = "$($sourceSheet.Name)!$($source.Address($false, $false))"
        pivot      = (Get-PivotSummary -Table $table -Sheet $target)
        preview    = (Read-RangeText -Range $table.TableRange1 -MaxRows 40 -MaxColumns 12)
        addedSheet = $(if ($addedSheet) { [string]$target.Name } else { $null })
        chart      = $chartName
        saved      = [bool]$Workbook.Saved
    }
}

function Invoke-ExcelPivot {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $action = [string]$Request.action

    if ($action -eq 'list') {
        $tables = @()
        foreach ($ws in $wb.Worksheets) {
            $found = $ws.PivotTables()
            for ($i = 1; $i -le $found.Count; $i++) { $tables += Get-PivotSummary -Table $found.Item($i) -Sheet $ws }
        }
        return @{ workbook = $wb.Name; pivots = $tables }
    }

    if ($action -eq 'create') { return New-ExcelPivot -App $app -Workbook $wb -Request $Request }

    if ($action -eq 'refresh') {
        $refreshed = @()
        if ([string]::IsNullOrWhiteSpace($Request.name)) {
            foreach ($ws in $wb.Worksheets) {
                $found = $ws.PivotTables()
                for ($i = 1; $i -le $found.Count; $i++) { $found.Item($i).RefreshTable() | Out-Null; $refreshed += "$($ws.Name)!$($found.Item($i).Name)" }
            }
        } else {
            $found = Find-PivotTable -Workbook $wb -Name ([string]$Request.name)
            $found.table.RefreshTable() | Out-Null
            $refreshed += "$($found.sheet.Name)!$($found.table.Name)"
        }
        return @{ workbook = $wb.Name; refreshed = $refreshed; saved = [bool]$wb.Saved }
    }

    if ($action -eq 'read') {
        $found = Find-PivotTable -Workbook $wb -Name ([string]$Request.name)
        return @{
            workbook = $wb.Name
            pivot    = (Get-PivotSummary -Table $found.table -Sheet $found.sheet)
            preview  = (Read-RangeText -Range $found.table.TableRange1 -MaxRows 200 -MaxColumns 30)
        }
    }

    if ($action -eq 'delete') {
        $found = Find-PivotTable -Workbook $wb -Name ([string]$Request.name)
        $summary = Get-PivotSummary -Table $found.table -Sheet $found.sheet
        # Clearing the whole table range is how Excel's object model removes a pivot table.
        $found.table.TableRange2.Clear() | Out-Null
        return @{ workbook = $wb.Name; deleted = $summary; saved = [bool]$wb.Saved }
    }

    throw "Unknown pivot table action '$action'. Use list, create, read, refresh or delete."
}

function Invoke-ExcelReadRange {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet
    $range = $sheet.Range($Request.range)

    $limit = 5000
    if ($range.Count -gt $limit) {
        throw "That range holds $($range.Count) cells; ask for at most $limit at a time."
    }

    # Below this, exact formatted text is worth four extra calls per cell.
    $exactTextLimit = 200
    $withText = ($range.Count -le $exactTextLimit)

    $firstRow = $range.Row
    $firstColumn = $range.Column
    $rowCount = $range.Rows.Count
    $columnCount = $range.Columns.Count

    # One call each. A single cell returns a scalar rather than an array, so both are normalised.
    $values = $range.Value2
    $formulas = $range.Formula

    $cells = @()
    for ($r = 1; $r -le $rowCount; $r++) {
        for ($c = 1; $c -le $columnCount; $c++) {
            $value = if ($rowCount -eq 1 -and $columnCount -eq 1) { $values } else { $values[$r, $c] }
            $formula = if ($rowCount -eq 1 -and $columnCount -eq 1) { $formulas } else { $formulas[$r, $c] }
            $converted = Convert-ExcelValue -Value $value

            $entry = [ordered]@{
                address = (Get-CellAddress -Row ($firstRow + $r - 1) -Column ($firstColumn + $c - 1))
                value   = $converted
            }
            if ($formula -is [string] -and $formula.StartsWith('=')) { $entry.formula = $formula }
            if ($withText) {
                $entry.text = $sheet.Cells.Item($firstRow + $r - 1, $firstColumn + $c - 1).Text
            } else {
                # Derived: the value as a string. Formatting is lost, and the caller is told.
                $entry.text = if ($null -eq $converted) { '' } else { [string]$converted }
            }
            $cells += $entry
        }
    }

    return @{
        sheet     = $sheet.Name
        workbook  = $wb.Name
        cells     = $cells
        exactText = $withText
    }
}

# A1-style address from 1-based row and column numbers.
#
# Computed rather than asked for: `$cell.Address()` is one more cross-process call per cell, and
# the arithmetic is the same arithmetic Excel would do.
function Get-CellAddress {
    param([int]$Row, [int]$Column)

    $letters = ''
    $n = $Column
    while ($n -gt 0) {
        $remainder = ($n - 1) % 26
        $letters = [char]([int][char]'A' + $remainder) + $letters
        $n = [Math]::Floor(($n - 1) / 26)
    }
    return "$letters$Row"
}

<#
  Walks back from a cell to what feeds it, and to what feeds those.

  This is the "why does this cell say that" question. `Precedents` is Excel's own answer and it
  covers the current sheet only, so cross-sheet references are read out of the formula text too -
  a formula pointing at another sheet is exactly the case people cannot trace by eye.

  ## Why precedents are grouped rather than enumerated

  The first version walked `Precedents` cell by cell and recursed into every one. On a formula as
  ordinary as `=SUM(A1:A2000)` that is 2000 precedent cells: measured at **9.3 seconds merely to
  list them**, before reading four properties off each and asking each for its own precedents. It
  timed out, and raising the timeout could not help, because the cost was not a slow step but a
  fan-out.

  `Precedents.Areas` gives the contiguous blocks instead - the same formula is **one** area,
  `Data!A1:A2000`, in 755ms. The grouped answer is also the better one. Nobody investigating a
  total wants two thousand nodes; they want to know which block feeds it and whether anything in
  that block is broken. So a multi-cell area is summarised in a single bulk read.

  ## What is followed and what is described

  A single-cell precedent is followed, because that is the chain an investigation is actually
  walking: this cell came from that one, which came from that one. A range is described and not
  entered - its cells are inputs to an aggregate, not steps on a path to a cause, and the summary
  already answers the question worth asking about it. Node count is capped as well, so a
  pathological sheet ends with a note instead of a hang.
#>
function Invoke-ExcelTrace {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet

    $script:traceMaxDepth = 3
    if ($Request.depth) { $script:traceMaxDepth = [Math]::Min([int]$Request.depth, 6) }
    $script:traceNodeLimit = 60

    <#
      Script-scoped, not local.

      PowerShell lets a nested function *read* an enclosing variable but an assignment creates a
      new local one, so `$nodes += ...` inside Walk built a copy that was discarded on return -
      the trace came back empty with no error at all. Verified against a real workbook.
    #>
    $script:traceSeen = @{}
    $script:traceNodes = @()
    $script:traceTruncated = $false
    $script:traceWorkbook = $wb

    function Walk {
        param($Sheet, [string]$Address, [int]$Depth)

        $key = "$($Sheet.Name)!$Address"
        if ($script:traceSeen.ContainsKey($key) -or $Depth -gt $script:traceMaxDepth) { return }
        if ($script:traceNodes.Count -ge $script:traceNodeLimit) { $script:traceTruncated = $true; return }
        $script:traceSeen[$key] = $true

        $cell = $Sheet.Range($Address)
        $node = Read-Cell -Cell $cell
        $node.sheet = $Sheet.Name
        $node.depth = $Depth

        $feeders = @()
        $follow = @()
        $summaries = @()

        if ($node.Contains('formula') -and $Depth -lt $script:traceMaxDepth) {
            try {
                # Areas, never cells. See the note above: one call per block, not one per cell.
                foreach ($area in $cell.Precedents.Areas) {
                    $areaSheet = $area.Parent
                    $areaAddress = $area.Address($false, $false)
                    $areaCount = $area.Count
                    $feeders += "$($areaSheet.Name)!$areaAddress"
                    if ($areaCount -eq 1) {
                        $follow += @{ SheetName = $areaSheet.Name; Address = $areaAddress }
                    } else {
                        $summaries += (Get-AreaSummary -Area $area -Count $areaCount -Sheet $areaSheet.Name -Address $areaAddress -Depth ($Depth + 1))
                    }
                }
            } catch {
                # No precedents on this sheet: Excel raises rather than returning an empty range.
            }

            <#
              Cross-sheet references, which `Precedents` does not report.

              The range half of the alternation is new. The original pattern matched a single cell
              only, so `=SUM(Data!A1:A500)` was recorded as feeding on nothing at all - a trace
              that stopped dead at the most common cross-sheet formula there is.
            #>
            $pattern = "(?:'([^']+)'|([A-Za-z0-9_]+))!(\`$?[A-Z]{1,3}\`$?[0-9]{1,7}(?::\`$?[A-Z]{1,3}\`$?[0-9]{1,7})?)"
            foreach ($match in [regex]::Matches($node.formula, $pattern)) {
                $sheetName = if ($match.Groups[1].Success) { $match.Groups[1].Value } else { $match.Groups[2].Value }
                $reference = $match.Groups[3].Value -replace '\$', ''
                $feeders += "$sheetName!$reference"
                try {
                    $refSheet = Get-Worksheet -Workbook $script:traceWorkbook -Name $sheetName
                    $refRange = $refSheet.Range($reference)
                    $refCount = $refRange.Count
                    if ($refCount -eq 1) {
                        $follow += @{ SheetName = $sheetName; Address = $reference }
                    } else {
                        $summaries += (Get-AreaSummary -Area $refRange -Count $refCount -Sheet $sheetName -Address $reference -Depth ($Depth + 1))
                    }
                } catch {
                    # A closed workbook or a deleted sheet. Still named among the feeders, because
                    # "it points at something that is not there" is very often the answer.
                }
            }
        }

        $node.feeds = @($feeders | Select-Object -Unique)
        $script:traceNodes += $node
        foreach ($summary in $summaries) {
            $summaryKey = "$($summary.sheet)!$($summary.address)"
            if ($script:traceSeen.ContainsKey($summaryKey)) { continue }
            $script:traceSeen[$summaryKey] = $true
            $script:traceNodes += $summary
        }

        foreach ($next in $follow) {
            try {
                $nextSheet = Get-Worksheet -Workbook $script:traceWorkbook -Name $next.SheetName
                Walk -Sheet $nextSheet -Address $next.Address -Depth ($Depth + 1)
            } catch {
                # Recorded by its absence from the node list rather than failing the whole trace.
            }
        }
    }

    Walk -Sheet $sheet -Address $Request.cell -Depth 0
    return @{
        workbook  = $wb.Name
        start     = "$($sheet.Name)!$($Request.cell)"
        nodes     = $script:traceNodes
        truncated = $script:traceTruncated
    }
}

<#
  Describes a block of cells in one bulk read.

  What an investigation needs to know about a range feeding a total is not its two thousand values
  but whether something in it is wrong: an error, a blank where a number belongs, text where
  arithmetic expects a figure. So that is what is counted. `Value2` over the whole block is a
  single cross-process call where reading each cell is one per cell - the same 315x difference
  measured for Invoke-ExcelReadRange.
#>
function Get-AreaSummary {
    param($Area, [int]$Count, [string]$Sheet, [string]$Address, [int]$Depth)

    $numbers = 0
    $errors = 0
    $blanks = 0
    $texts = 0
    $min = $null
    $max = $null
    $errorCells = @()
    $errorLimit = 10

    <#
      Positions are worked out arithmetically, not asked of Excel.

      Naming the cell is the whole value of this summary - "an error somewhere in A1:A2000" sends
      someone scrolling, "A57 is #DIV/0!" ends the investigation. But asking each cell for its own
      `.Address` would put back exactly the per-cell round trip this function exists to avoid, so
      the block's own origin plus the offset gives the same answer for nothing.

      PowerShell enumerates a two-dimensional COM array row-major, which is what the offset
      arithmetic below assumes.
    #>
    $firstRow = $Area.Row
    $firstColumn = $Area.Column
    $columnCount = $Area.Columns.Count

    try {
        $index = 0
        foreach ($raw in $Area.Value2) {
            $rowOffset = [Math]::Floor($index / $columnCount)
            $columnOffset = $index % $columnCount
            $index++

            if ($null -eq $raw) { $blanks++; continue }
            $value = Convert-ExcelValue -Value $raw
            if ($value -is [string]) {
                if ($value.StartsWith('#')) {
                    $errors++
                    if ($errorCells.Count -lt $errorLimit) {
                        $where = Get-CellAddress -Row ($firstRow + $rowOffset) -Column ($firstColumn + $columnOffset)
                        $errorCells += "$where is $value"
                    }
                } else {
                    $texts++
                }
                continue
            }
            $numbers++
            $asDouble = [double]$value
            if ($null -eq $min -or $asDouble -lt $min) { $min = $asDouble }
            if ($null -eq $max -or $asDouble -gt $max) { $max = $asDouble }
        }
    } catch {
        # An unreadable block is still worth naming; its counts simply stay at zero.
    }

    $summary = [ordered]@{
        address = $Address
        sheet   = $Sheet
        depth   = $Depth
        kind    = 'range'
        cells   = $Count
        numbers = $numbers
        errors  = $errors
        blanks  = $blanks
        texts   = $texts
        feeds   = @()
    }
    if ($null -ne $min) { $summary.min = $min; $summary.max = $max }
    if ($errorCells.Count -gt 0) { $summary.errorCells = $errorCells }
    return $summary
}

# Reaching the VBA project, or explaining why not.
#
# Measured: with the Trust Center setting off, `$Workbook.VBProject` does **not** throw in Excel
# 16 - it returns $null. So the original try/catch never fired and every caller reported "this
# workbook contains no VBA modules", which is a confident wrong answer to a question about
# security settings. The null check is the one that actually does the work.
function Get-VbProject {
    param($Workbook)

    try {
        $project = $Workbook.VBProject
        if ($null -eq $project) { throw 'VBProject is not accessible.' }
        return $project
    } catch {
        throw ('Excel is not allowing access to the VBA project. Turn on ' +
            'File > Options > Trust Center > Trust Center Settings > Macro Settings > ' +
            '"Trust access to the VBA project object model", then try again.')
    }
}

function Invoke-ExcelListMacros {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $project = Get-VbProject -Workbook $wb

    $modules = @()
    foreach ($component in $project.VBComponents) {
        $lines = $component.CodeModule.CountOfLines
        $modules += [ordered]@{
            name  = $component.Name
            type  = switch ($component.Type) { 1 { 'module' } 2 { 'class' } 3 { 'form' } 100 { 'document' } default { 'other' } }
            lines = $lines
        }
    }
    return @{ workbook = $wb.Name; modules = $modules }
}

function Invoke-ExcelReadMacro {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $project = Get-VbProject -Workbook $wb

    foreach ($component in $project.VBComponents) {
        if ($component.Name -eq $Request.module) {
            $count = $component.CodeModule.CountOfLines
            $code = if ($count -gt 0) { $component.CodeModule.Lines(1, $count) } else { '' }
            return @{ workbook = $wb.Name; module = $component.Name; code = $code }
        }
    }
    throw "No VBA module named '$($Request.module)' in $($wb.Name)."
}

function Invoke-ExcelWriteMacro {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $project = Get-VbProject -Workbook $wb

    foreach ($component in $project.VBComponents) {
        if ($component.Name -eq $Request.module) {
            $module = $component.CodeModule
            $before = $module.CountOfLines
            if ($before -gt 0) { $module.DeleteLines(1, $before) }
            if (-not [string]::IsNullOrEmpty($Request.code)) { $module.AddFromString($Request.code) }
            # Deliberately not saved. The user has this workbook open; writing their file out
            # from underneath them is a bigger act than editing a module, and they may want to
            # run it before keeping it.
            return @{ workbook = $wb.Name; module = $component.Name; linesBefore = $before; linesAfter = $module.CountOfLines }
        }
    }
    throw "No VBA module named '$($Request.module)' in $($wb.Name). Create it in Excel first."
}

# Attach-only, like Excel, and this was measured rather than assumed.
#
# Creating the COM object when Outlook is closed does not fail - it *starts* Outlook, which can
# take a minute, may put a profile chooser on screen, and leaves the user with an application
# they did not open. The first live test of this hung for the full timeout for exactly that
# reason. Requiring it to be running already is both faster and honest.
# Runs a macro and reports what it did, including how it failed.
#
# ## Why the before/after snapshot is part of running, not a separate call
#
# The point of running a macro during an investigation is to find out what it changes. Asking
# separately would race the user - they might touch the sheet in between - and would let a caller
# report "after" values it never had a "before" for.
#
# ## What this cannot do
#
# COM cannot drive the VBA debugger: there are no breakpoints, no stepping, and no reading of
# locals while stopped. What it gets is the return value, or the error VBA raised, which is the
# part people actually need. Anything finer means opening the VBE by hand.
function Invoke-ExcelRunMacro {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook

    $before = @()
    $sheet = $null
    if ($Request.watchSheet -and $Request.watchRange) {
        $sheet = Get-Worksheet -Workbook $wb -Name $Request.watchSheet
        foreach ($cell in $sheet.Range($Request.watchRange)) { $before += Read-Cell -Cell $cell }
    }

    # Qualified with the workbook so a macro of the same name in another open book cannot be the
    # one that runs - which would be a very hard mistake to notice afterwards.
    $qualified = "'$($wb.Name)'!$($Request.macro)"

    $failed = $false
    $errorText = $null
    $returned = $null
    try {
        $arguments = @()
        if ($Request.arguments) { $arguments = @($Request.arguments) }
        switch ($arguments.Count) {
            0 { $returned = $app.Run($qualified) }
            1 { $returned = $app.Run($qualified, $arguments[0]) }
            2 { $returned = $app.Run($qualified, $arguments[0], $arguments[1]) }
            3 { $returned = $app.Run($qualified, $arguments[0], $arguments[1], $arguments[2]) }
            default { throw 'At most three arguments can be passed to a macro from here.' }
        }
    } catch {
        # Reported as a result, not thrown: a macro that fails is the *answer* when the reason for
        # running it was to find out why it fails.
        $failed = $true
        $errorText = $_.Exception.Message
    }

    $after = @()
    if ($sheet) {
        foreach ($cell in $sheet.Range($Request.watchRange)) { $after += Read-Cell -Cell $cell }
    }

    return @{
        workbook = $wb.Name
        macro    = $Request.macro
        failed   = $failed
        error    = $errorText
        returned = if ($null -eq $returned) { $null } else { [string]$returned }
        before   = $before
        after    = $after
    }
}

# Evaluates an expression without writing it anywhere.
#
# `Application.Evaluate` computes a formula in the workbook's own context - the same names, the
# same sheets - and returns the answer without a cell being touched. It is the "what would this
# give" question, which during an investigation is asked far more often than "change this".
<#
  Recalculation - what Shift+F9 (this sheet), F9 (everything open) and Ctrl+Alt+F9 (full) do by hand.

  Reported: the agent could not "select the range and press Shift+F9". It needs no keystrokes: the
  Calculate methods are the same act. A range can be recalculated on its own, which is what a
  workbook in manual calculation mode most often needs. The selection is only moved when asked, so
  the user can see which cells were meant; otherwise nothing visible changes but the values.
#>
function Invoke-ExcelCalculate {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet
    $range = $null
    if (-not [string]::IsNullOrWhiteSpace([string]$Request.range)) { $range = $sheet.Range([string]$Request.range) }

    $scope = [string]$Request.scope
    if ([string]::IsNullOrWhiteSpace($scope)) { $scope = if ($null -ne $range) { 'range' } else { 'sheet' } }

    switch ($scope) {
        'range' {
            if ($null -eq $range) { throw 'Name the range to recalculate, e.g. B2:D40.' }
            $range.Calculate() | Out-Null
        }
        'sheet' { $sheet.Calculate() | Out-Null }
        'workbook' { foreach ($ws in $wb.Worksheets) { $ws.Calculate() | Out-Null } }
        'all' {
            if ($Request.rebuild -eq $true) { $app.CalculateFullRebuild() | Out-Null }
            elseif ($Request.full -eq $true) { $app.CalculateFull() | Out-Null }
            else { $app.Calculate() | Out-Null }
        }
        default { throw "Unknown scope '$scope'. Use range, sheet, workbook or all." }
    }

    if ($Request.select -eq $true) {
        $sheet.Activate() | Out-Null
        if ($null -ne $range) { $range.Select() | Out-Null }
    }

    # What the cells now show, for a small range - the reason anybody recalculates.
    $cells = @()
    if ($null -ne $range -and $range.Count -le 100) {
        foreach ($cell in $range.Cells) {
            $cells += @{ address = [string]$cell.Address($false, $false); text = [string]$cell.Text }
        }
    }

    $mode = switch ([int]$app.Calculation) { -4105 { 'automatic' } -4135 { 'manual' } 2 { 'automatic except tables' } default { 'unknown' } }
    return @{
        workbook = $wb.Name
        sheet    = $sheet.Name
        scope    = $scope
        range    = if ($null -ne $range) { [string]$range.Address($false, $false) } else { $null }
        mode     = $mode
        pending  = ([int]$app.CalculationState -ne 0)
        cells    = $cells
    }
}

function Invoke-ExcelEvaluate {
    param($Request)

    $app = Get-OfficeApp -ProgId 'Excel.Application' -AttachOnly $true
    $wb = Get-Workbook -App $app -Name $Request.workbook
    $sheet = Get-Worksheet -Workbook $wb -Name $Request.sheet

    # Activated so relative references and sheet-scoped names resolve the way they would in a cell
    # on that sheet. Restored afterwards, because moving the user's selection is a visible change.
    $previous = $app.ActiveSheet
    $result = $null
    $failed = $false
    $errorText = $null
    try {
        $sheet.Activate()
        $result = $app.Evaluate($Request.expression)
    } catch {
        $failed = $true
        $errorText = $_.Exception.Message
    } finally {
        try { $previous.Activate() } catch { }
    }

    return @{
        workbook   = $wb.Name
        sheet      = $sheet.Name
        expression = $Request.expression
        failed     = $failed
        error      = $errorText
        value      = if ($null -eq $result) { $null } else { [string](Convert-ExcelValue -Value $result) }
    }
}

function Get-OutlookNamespace {
    $app = Get-OfficeApp -ProgId 'Outlook.Application' -AttachOnly $true
    return $app.GetNamespace('MAPI')
}

# Walks the whole tree, not just the top level.
#
# The first version listed store -> folder and stopped, which made a nested folder impossible to
# *discover* even though Get-OutlookFolder could already reach one by path. Someone whose mail is
# filed under Inbox\Projects\Acme could see neither the folder nor a reason it was missing.
#
# Depth-capped and script-scoped: a large mailbox nests deeply, and PowerShell's nested-function
# scoping means an inner assignment to `$folders` would build a local copy and discard it - the
# same trap that made the Excel trace return empty.
# Lists mail folders, cheaply enough to finish on a corporate mailbox.
#
# ## What went wrong the first time, reported from real use
#
# The first recursive version read `$Folder.Items.Count` for every folder it walked. On a cached
# local mailbox that is instant; on Exchange in online mode it is a server round trip *per
# folder*, and with a few hundred folders the whole call ran past the timeout. What the user saw
# was a tool that failed twice and an assistant confidently blaming a dialog box that did not
# exist.
#
# So the count is gone unless asked for. `UnReadItemCount` stays: it is a stored property on the
# folder rather than a query over its contents, and it is the number people actually scan for.
#
# The walk is also bounded twice over - by depth and by a hard ceiling on how many folders come
# back - because "how deep does this mailbox go" is not a question worth discovering by hanging.
function Invoke-OutlookFolders {
    param($Request)

    $ns = Get-OutlookNamespace
    # Deep enough for a real mailbox. Two levels cut off `Inbox\Alerts\Prod`, which is an
    # entirely ordinary shape, and the cut was silent.
    $maxDepth = 6
    if ($Request -and $Request.depth) { $maxDepth = [Math]::Min([int]$Request.depth, 8) }
    $withCounts = $false
    if ($Request -and $Request.counts) { $withCounts = $true }
    $limit = 400
    # Reported from real use: on a slow (online-mode) mailbox the walk ran past the request's time limit and returned
    # nothing at all. It now stops at the budget the host gives it (its own limit, less a margin) and returns what it
    # has, marked incomplete - and walks breadth-first, so what it has is every mailbox's top levels, the part people
    # pick from, rather than all of one deep branch.
    $deadline = $null
    if ($Request -and $Request.budgetMs) { $deadline = [DateTime]::UtcNow.AddMilliseconds([double]$Request.budgetMs) }
    $publicFolders = $false
    if ($Request -and $Request.publicFolders) { $publicFolders = $true }

    $list = New-Object System.Collections.Generic.List[object]
    $queue = New-Object System.Collections.Generic.Queue[object]
    $skipped = New-Object System.Collections.Generic.List[string]
    $incomplete = $false

    <#
      The mailbox itself is a node, not just a prefix on its children: it says which mailbox, and with two accounts
      open it is how two folders called Alerts are told apart.
      Public Folders are left out unless asked for: on Exchange they can hold thousands of folders, every one a server
      round trip, and they are rarely what anyone files mail in.
    #>
    foreach ($store in $ns.Folders) {
        $storeName = "$($store.Name)"
        $isPublic = $false
        try { $isPublic = ($store.Store.ExchangeStoreType -eq 2) } catch { $isPublic = $false }
        if (-not $isPublic -and $storeName -like 'Public Folders*') { $isPublic = $true }
        if ($isPublic -and -not $publicFolders) { $skipped.Add($storeName); continue }
        $queue.Enqueue(@{ folder = $store; path = $storeName; depth = 0 })
    }

    while ($queue.Count -gt 0) {
        if ($list.Count -ge $limit) { break }
        if ($null -ne $deadline -and [DateTime]::UtcNow -gt $deadline) { $incomplete = $true; break }
        $next = $queue.Dequeue()
        $folder = $next.folder
        $entry = [ordered]@{
            name  = $folder.Name
            path  = $next.path
            depth = $next.depth
        }
        # Stored on the folder, so it costs nothing extra.
        try { $entry.unread = $folder.UnReadItemCount } catch { $entry.unread = $null }
        # A query over the folder's contents: a server round trip each on Exchange, so only when asked.
        if ($withCounts) {
            try { $entry.items = $folder.Items.Count } catch { $entry.items = $null }
        }
        $list.Add($entry)
        if ($next.depth -ge $maxDepth) { continue }
        try {
            foreach ($child in $folder.Folders) {
                $queue.Enqueue(@{ folder = $child; path = "$($next.path)\$($child.Name)"; depth = ($next.depth + 1) })
            }
        } catch {
            # One folder that cannot be opened (a mailbox shared with no rights) must not cost the rest.
        }
    }
    return @{
        folders    = $list.ToArray()
        depth      = $maxDepth
        # Said rather than silently cut: a truncated list looks exactly like a complete one.
        truncated  = ($list.Count -ge $limit)
        incomplete = $incomplete
        skipped    = $skipped.ToArray()
    }
}

<#
  Resolving a folder path the way a person would write it.

  ## What was wrong

  `outlook_folders` emits store-rooted paths with backslashes - `mailbox@example.com\Inbox\Alerts`
  - and the original resolver required exactly that. Everything written for mail indexing used
  `Inbox/Alerts` instead, which matched nothing: the separator was wrong *and* the leading store
  was missing, so it looked for a mailbox literally called "Inbox/Alerts".

  Someone typing a folder into a settings box will write `Inbox\Alerts`, or paste the forward-slash
  form out of documentation, and neither is unreasonable. Both now work.

  ## The order, which matters

  Tried most specific first, so an exact store-rooted path can never be shadowed by a lucky match
  deeper in another mailbox:

    1. store-rooted, exactly as `outlook_folders` prints it
    2. rooted at the default mail store, so `Inbox\Alerts` means what it obviously means
    3. anywhere - a subtree in any store whose trailing segments match

  Step 3 is bounded and only accepts an unambiguous hit. Two mailboxes each with `Inbox\Alerts`
  is a real situation, and silently picking one of them would index the wrong mailbox for months.
#>
<#
  Splits a folder path into its parts.

  ## Why there are two ways to split, and why backslash-only is tried first

  An Outlook folder name may itself contain a forward slash - `Prod/Test` is a perfectly ordinary
  name somebody has typed into the folder list. Splitting on both separators turned that single
  folder into two path segments, looked for a `Test` inside a `Prod` that does not exist, found
  nothing, and the harvest's own error handling skipped it in silence. Reported as some subfolders
  simply never being indexed, with nothing anywhere saying so.

  So `outlook_folders` emits backslash-separated paths and those are split on backslash alone,
  which cannot misread a name. The forgiving split stays as a *fallback* for a path a person typed
  with slashes, tried only once the strict reading has failed to resolve - by which point there is
  no correct folder left to damage.
#>
function Split-FolderPath {
    param([string]$Path, [switch]$Lenient)

    $pattern = '\\+'
    if ($Lenient) { $pattern = '[\\/]+' }
    # Blanks dropped, so a trailing separator is not an unnamed folder.
    return @($Path -split $pattern | Where-Object { $_.Trim().Length -gt 0 } | ForEach-Object { $_.Trim() })
}

function Get-ChildFolder {
    param($Parent, [string]$Name)

    foreach ($child in $Parent.Folders) {
        if ($child.Name -eq $Name) { return $child }
    }
    foreach ($child in $Parent.Folders) {
        if ($child.Name -ieq $Name) { return $child }
    }
    return $null
}

function Get-FolderByParts {
    param($Root, [string[]]$Parts)

    $current = $Root
    foreach ($part in $Parts) {
        $next = Get-ChildFolder -Parent $current -Name $part
        if ($null -eq $next) { return $null }
        $current = $next
    }
    return $current
}

<#
  Finds a folder, and reports the canonical path it actually resolved to.

  The canonical form is what gets stored, so a folder added as `inbox/alerts` is saved as
  `mailbox@example.com\Inbox\Alerts` and matches what Outlook and `outlook_folders` both say.
  Storing what the user typed instead would work today and break the first time anything compared
  two paths.
#>
function Resolve-OutlookFolderPath {
    param($Namespace, [string]$Path)

    if ([string]::IsNullOrWhiteSpace($Path)) {
        $inbox = $Namespace.GetDefaultFolder(6)
        return @{ folder = $inbox; canonical = "$($inbox.Parent.Name)\$($inbox.Name)"; how = 'default inbox' }
    }

    <#
      Strict first, then lenient.

      The strict reading treats a `/` as part of a folder's name, which is what it is in a path
      that came from `outlook_folders`. Only if nothing resolves that way is the path re-read with
      `/` as a separator, for someone who typed it by hand. Attempting them the other way round is
      what silently lost every folder with a slash in its name.
    #>
    foreach ($lenient in @($false, $true)) {
        $parts = Split-FolderPath -Path $Path -Lenient:$lenient
        if ($parts.Count -eq 0) { continue }
        $resolved = Find-OutlookFolderByParts -Namespace $Namespace -Parts $parts
        if ($null -ne $resolved) { return $resolved }
        # A path with no slash in it reads identically both ways; do not walk the mailbox twice.
        if ($Path -notmatch '/') { break }
    }

    throw "No folder matches '$Path'. Use outlook_folders to see the exact paths, and copy one."
}

<#
  Finds a folder from already-split parts, trying each rooting in turn.

  Separated from the splitting so the two readings of a path can share it. The order is the same
  as before: exactly as `outlook_folders` prints it, then rooted at the default mailbox, then
  anywhere at all provided it is unambiguous.
#>
function Find-OutlookFolderByParts {
    param($Namespace, $Parts)

    $parts = $Parts

    # 1. Store-rooted, exactly as outlook_folders prints it.
    foreach ($store in $Namespace.Folders) {
        if ($store.Name -ieq $parts[0]) {
            $rest = @()
            if ($parts.Count -gt 1) { $rest = $parts[1..($parts.Length - 1)] }
            $found = Get-FolderByParts -Root $store -Parts $rest
            if ($null -ne $found) {
                return @{ folder = $found; canonical = (Get-CanonicalFolderPath -Folder $found); how = 'store-rooted' }
            }
        }
    }

    # 2. Rooted at the default store, so `Inbox\Alerts` means what it obviously means.
    try {
        $defaultStore = $Namespace.GetDefaultFolder(6).Parent
        $found = Get-FolderByParts -Root $defaultStore -Parts $parts
        if ($null -ne $found) {
            return @{ folder = $found; canonical = (Get-CanonicalFolderPath -Folder $found); how = 'default mailbox' }
        }
    } catch { }

    # 3. Anywhere, but only if it is unambiguous.
    $matches = @()
    foreach ($store in $Namespace.Folders) {
        $found = Get-FolderByParts -Root $store -Parts $parts
        if ($null -ne $found) { $matches += $found }
    }
    if ($matches.Count -eq 1) {
        return @{ folder = $matches[0]; canonical = (Get-CanonicalFolderPath -Folder $matches[0]); how = 'matched in one mailbox' }
    }
    return $null
    if ($matches.Count -gt 1) {
        $where = ($matches | ForEach-Object { Get-CanonicalFolderPath -Folder $_ }) -join ', '
        $name = $parts -join '\\'
        throw "'$name' exists in more than one mailbox ($where). Give the full path starting with the mailbox name."
    }

    # Not found is $null rather than an error: the caller may still have another reading of the
    # path to try, and only it knows whether one is left.
    return $null
}

<# The path Outlook itself would print, built by walking back up. #>
function Get-CanonicalFolderPath {
    param($Folder)

    $names = @()
    $current = $Folder
    $depth = 0
    while ($null -ne $current -and $depth -lt 32) {
        $names = ,([string]$current.Name) + $names
        $parent = $null
        try { $parent = $current.Parent } catch { }
        # The store's parent is the Namespace, which has no Name worth using.
        if ($null -eq $parent -or -not ($parent.PSObject.Properties.Name -contains 'Folders')) { break }
        try { $null = $parent.Name } catch { break }
        $current = $parent
        $depth++
    }
    return ($names -join '\')
}

<#
  Checks one folder path without indexing anything, for the settings box.

  Suggestions are the point rather than a nicety: told only that a folder does not exist, someone
  guesses again. Told that `Inbox\Alert` does not exist but `Inbox\Alerts` does, they are finished.
  Compared on the last segment, which is the part people mistype.
#>
function Invoke-OutlookValidateFolder {
    param($Request)

    $ns = Get-OutlookNamespace
    try {
        $resolved = Resolve-OutlookFolderPath -Namespace $ns -Path $Request.path
        $count = $null
        # Opt-in, and only for a single folder the user is looking at: Items.Count is a server
        # round trip on Exchange, which is what once made folder listing time out.
        try { $count = [int]$resolved.folder.Items.Count } catch { }
        return @{
            ok        = $true
            canonical = $resolved.canonical
            how       = $resolved.how
            items     = $count
        }
    } catch {
        $wanted = ''
        $parts = Split-FolderPath -Path ([string]$Request.path)
        if ($parts.Count -gt 0) { $wanted = $parts[$parts.Count - 1] }

        $suggestions = @()
        if ($wanted -ne '') {
            foreach ($store in $ns.Folders) {
                foreach ($candidate in (Get-FolderCandidates -Root $store -Depth 0)) {
                    $name = [string]$candidate.Name
                    if ($name -ieq $wanted -or $name -like "*$wanted*" -or $wanted -like "*$name*") {
                        $suggestions += Get-CanonicalFolderPath -Folder $candidate
                        if ($suggestions.Count -ge 6) { break }
                    }
                }
                if ($suggestions.Count -ge 6) { break }
            }
        }

        return @{ ok = $false; error = $_.Exception.Message; suggestions = @($suggestions | Select-Object -Unique) }
    }
}

<# Folders worth comparing against, bounded so a large mailbox cannot stall the check. #>
function Get-FolderCandidates {
    param($Root, [int]$Depth)

    $found = @()
    if ($Depth -gt 3) { return $found }
    try {
        foreach ($child in $Root.Folders) {
            $found += $child
            $found += Get-FolderCandidates -Root $child -Depth ($Depth + 1)
            if ($found.Count -gt 300) { break }
        }
    } catch { }
    return $found
}

<#
  A folder by path, however it was written.

  Delegates to `Resolve-OutlookFolderPath`, which accepts either separator and does not insist on
  the mailbox name being present. The original required the exact store-rooted backslash form,
  which meant every `Inbox/Alerts` written for mail indexing resolved to nothing at all - the
  separator was wrong and the leading store was missing, so it looked for a mailbox literally
  called "Inbox/Alerts".
#>
function Get-OutlookFolder {
    param($Namespace, [string]$Path)

    if ([string]::IsNullOrWhiteSpace($Path)) { return $Namespace.GetDefaultFolder(6) }
    return (Resolve-OutlookFolderPath -Namespace $Namespace -Path $Path).folder
}

<#
  Collects messages for the index, and reopens one on request.

  ## Why this is not Invoke-OutlookSearch with a bigger limit

  Searching answers a question now; harvesting builds a corpus incrementally, and the difference
  is entirely in what it must not do. It runs unattended on a timer, so it cannot walk a whole
  mailbox each time, cannot read a property that costs a server round trip per item, and cannot
  return bodies large enough to make the transport the bottleneck.

  So the date filter is pushed into Outlook with the same DASL restriction Invoke-OutlookSearch
  already uses - deliberately the same, because DASL takes an ISO-ish timestamp and is therefore
  locale-independent, where the Jet syntax parses dates with the machine's own short-date pattern
  and silently returns the wrong window on a day-first machine.

  Only a preview of the body travels. The full body is never needed here: the model gets metadata
  and an opening, and opens the real message when the user wants to read it.
#>
function Invoke-OutlookHarvest {
    param($Request)

    $ns = Get-OutlookNamespace

    $limit = 500
    if ($Request.limit) { $limit = [Math]::Min([int]$Request.limit, 2000) }
    $previewChars = 400
    if ($Request.previewChars) { $previewChars = [Math]::Min([int]$Request.previewChars, 2000) }

    <#
      A list, not an array: `$array += $x` copies the whole array each time, which for 2000 messages is millions of
      copies - seconds of the time limit spent on bookkeeping.
    #>
    $harvested = New-Object System.Collections.Generic.List[object]
    $truncated = $false
    <#
      A time budget, so a large or online-only mailbox returns what it read instead of failing.

      Reported: "Outlook did not answer within 60 secs, there is no security prompt ... it did scan fine for me".
      On a mailbox that is not cached (Exchange online mode) every property read is a call to the server, and a
      batch of hundreds of messages simply takes longer than the request may - so the whole batch failed, every
      time, for exactly the people with the most mail. Now the harvest stops at its budget and says which folders
      it did not finish; the sync carries on from there next pass. Each folder gets a share of the remaining time,
      so a slow Inbox cannot starve the folders after it.
    #>
    $deadline = $null
    if ($Request.budgetMs) { $deadline = [DateTime]::UtcNow.AddMilliseconds([double]$Request.budgetMs) }
    $incomplete = New-Object System.Collections.Generic.List[string]
    <#
      Folders that could not be opened, reported rather than swallowed.

      They were skipped in silence so that one renamed folder could not stop every other one
      indexing - right in itself, but it meant a folder that never resolved simply never appeared,
      with nothing anywhere saying so. That is how a whole subtree went missing and was found by
      someone noticing rather than by being told.
    #>
    $skipped = @()

    <#
      A share each, rather than first-come-first-served.

      The limit used to be a single pool consumed in order, so the first folder took the whole
      batch and every folder after it indexed nothing - for as many passes as that folder had
      history. A busy Inbox therefore starved the alert folders somebody had specifically ticked,
      and from the outside that is indistinguishable from those folders not being indexed at all.

      The remainder is left in the pool, so one small folder does not waste its share.
    #>
    $folderCount = @($Request.folders).Count
    if ($folderCount -lt 1) { $folderCount = 1 }
    $share = [Math]::Max(50, [int][Math]::Ceiling($limit / $folderCount))

    $foldersLeft = $folderCount
    foreach ($request in $Request.folders) {
        if ($harvested.Count -ge $limit) { $truncated = $true; break }
        $folderDeadline = $null
        if ($null -ne $deadline) {
            $now = [DateTime]::UtcNow
            if ($now -ge $deadline) { $truncated = $true; $incomplete.Add([string]$request.path); $foldersLeft--; continue }
            $folderDeadline = $now.AddTicks([int64](($deadline - $now).Ticks / [Math]::Max(1, $foldersLeft)))
        }
        $foldersLeft--
        $folderBudget = [Math]::Min($share, $limit - $harvested.Count)
        $fromThisFolder = 0

        $folder = $null
        try {
            $folder = Get-OutlookFolder -Namespace $ns -Path $request.path
        } catch {
            # Renamed, removed, or a path that does not resolve. Skipped rather than failing the
            # whole run - but recorded, so it is visible.
            $skipped += [string]$request.path
            continue
        }
        if ($null -eq $folder) { $skipped += [string]$request.path; continue }

        $items = $folder.Items

        <#
          Two bounds, because there are two directions.

          `sinceMs` walks forward from the newest already indexed - keeping up. `beforeMs` walks
          backward from the oldest - catching up on history. Without the second, a folder with
          more mail than one batch indexed its newest batch and then never moved again.
        #>
        $clauses = @()
        if ($request.sinceMs) {
            $since = [DateTimeOffset]::FromUnixTimeMilliseconds([int64]$request.sinceMs).LocalDateTime
            $clauses += "urn:schemas:httpmail:datereceived >= '$($since.ToString('yyyy-MM-dd HH:mm'))'"
        }
        if ($request.beforeMs) {
            $before = [DateTimeOffset]::FromUnixTimeMilliseconds([int64]$request.beforeMs).LocalDateTime
            $clauses += "urn:schemas:httpmail:datereceived < '$($before.ToString('yyyy-MM-dd HH:mm'))'"
        }
        if ($clauses.Count -gt 0) {
            try {
                $items = $items.Restrict('@SQL=' + ($clauses -join ' AND '))
            } catch {
                # An unparseable restriction is worse than none: fall back to the whole
                # collection and let the count limit do the bounding.
            }
        }

        <#
          Sorted AFTER the restriction, and this is the bug that hid the newest mail.

          `Restrict` returns a *new* Items collection and does not carry the sort across, so
          sorting first and restricting second left the results in arbitrary order. The count
          limit then cut that arbitrary order, which meant a large folder contributed whichever
          messages Outlook happened to hand over first - and the ones reliably missing were the
          recent ones people actually ask about. Reported as "a lot of the latest emails are not
          in the index", which is exactly what it was.
        #>
        try {
            $items.Sort('[ReceivedTime]', $true)
        } catch {
            # Some collections refuse a sort. The restriction still bounds the set.
        }

        foreach ($item in $items) {
            if ($harvested.Count -ge $limit) { $truncated = $true; break }
            if ($fromThisFolder -ge $folderBudget) { $truncated = $true; break }
            if ($null -ne $folderDeadline -and [DateTime]::UtcNow -ge $folderDeadline) {
                $truncated = $true
                $incomplete.Add([string]$request.path)
                break
            }
            # Mail folders hold other things too - meeting requests, delivery reports. 43 is
            # olMail; anything else has no ReceivedTime worth indexing.
            $class = 0
            try { $class = [int]$item.Class } catch { continue }
            if ($class -ne 43) { continue }

            $received = $null
            try { $received = $item.ReceivedTime } catch { continue }
            if ($null -eq $received) { continue }

            $entryId = ''
            try { $entryId = [string]$item.EntryID } catch { continue }
            if ([string]::IsNullOrWhiteSpace($entryId)) { continue }

            $subject = ''
            try { if ($item.Subject) { $subject = [string]$item.Subject } } catch { }

            $sender = ''
            try {
                if ($item.SenderName) { $sender = [string]$item.SenderName }
                if ($item.SenderEmailAddress) { $sender = ($sender + ' <' + [string]$item.SenderEmailAddress + '>').Trim() }
            } catch { }

            $preview = ''
            try {
                if ($item.Body) {
                    $body = [string]$item.Body
                    if ($body.Length -gt $previewChars) { $preview = $body.Substring(0, $previewChars) }
                    else { $preview = $body }
                }
            } catch { }

            $harvested.Add([ordered]@{
                id         = $entryId
                subject    = $subject
                sender     = $sender
                receivedAt = [int64]([DateTimeOffset]::new($received).ToUnixTimeMilliseconds())
                folder     = [string]$request.path
                preview    = $preview
            })
            $fromThisFolder = $fromThisFolder + 1
        }
    }

    return @{ messages = @($harvested.ToArray()); truncated = $truncated; skipped = @($skipped | Select-Object -Unique); incomplete = @($incomplete | Select-Object -Unique) }
}

<#
  Shows one message on screen.

  `Display` opens Outlook's own read window - the real message, with its formatting, exactly as
  the user would see it if they had found it themselves. Nothing is modified and nothing is sent.
#>
<#
  Composes a message and puts it on screen. It never sends one.

  ## The rule this is built around

  Requested in exactly these terms: create the mail, attach what it needs, fill in the
  recipients if they were given, show it to the user, and let *them* press Send. So there is
  no Send call in here at all - not behind a flag, not behind a parameter. A flag would be one
  typo away from sending somebody's half-written mail to a distribution list, and the whole
  value of the feature is that a person reads it first.

  ## Why it is not saved either

  Display() shows the message without filing it. Closing the window then offers to save it,
  which is Outlook's own behaviour and the user's escape hatch - the same reasoning that leaves
  an edited workbook dirty rather than saving it for them. Saving to Drafts here would leave
  an item behind every time somebody decided against sending.

  ## Recipients are resolved, not just typed in

  Assigning a string to .To leaves it unresolved, so an unknown or ambiguous name sits there
  looking correct and fails at send time in front of whoever is sending it. Recipients.Add plus
  ResolveAll checks each one now, and the ones that did not resolve are reported back by name
  so the assistant can say which. An unresolvable address is still left in place rather than
  dropped: it may be an external address Outlook has no entry for, and silently removing a
  recipient is the worst of the available failures.
#>
function Invoke-OutlookCreateDraft {
    param($Request)

    # Attached, never launched, exactly as everything else here is. Creating an item on an
    # application that is not running would start Outlook invisibly and put the draft somewhere
    # nobody is looking.
    $app = Get-OfficeApp -ProgId 'Outlook.Application' -AttachOnly $true
    $mail = $app.CreateItem(0)   # olMailItem

    $unresolved = @()
    # olTo = 1, olCC = 2, olBCC = 3.
    $buckets = @(
        @{ Values = $Request.to;  Type = 1 },
        @{ Values = $Request.cc;  Type = 2 },
        @{ Values = $Request.bcc; Type = 3 }
    )
    foreach ($bucket in $buckets) {
        if ($null -eq $bucket.Values) { continue }
        foreach ($address in $bucket.Values) {
            $text = [string]$address
            if ([string]::IsNullOrWhiteSpace($text)) { continue }
            $recipient = $mail.Recipients.Add($text.Trim())
            $recipient.Type = $bucket.Type
            if (-not $recipient.Resolve()) { $unresolved += $text.Trim() }
        }
    }

    if ($null -ne $Request.subject) { $mail.Subject = [string]$Request.subject }

    <#
      Attachments are added before the body is written, and that ordering is load-bearing.

      An inline image is an attachment carrying a content id that the HTML refers to as
      "cid:whatever". Setting HTMLBody first and attaching afterwards leaves Outlook holding a
      body whose img tags point at nothing - it renders as a broken-image placeholder, which
      looks like the picture failed to attach rather than like the order being wrong.
    #>
    $attached = @()
    $missing = @()
    $inlineCids = @{}

    if ($null -ne $Request.attachments) {
        foreach ($file in $Request.attachments) {
            $path = [string]$file
            if ([string]::IsNullOrWhiteSpace($path)) { continue }
            if (-not (Test-Path -LiteralPath $path)) { $missing += $path; continue }
            $null = $mail.Attachments.Add((Resolve-Path -LiteralPath $path).Path)
            $attached += (Split-Path -Leaf $path)
        }
    }

    if ($null -ne $Request.inlineImages) {
        foreach ($image in $Request.inlineImages) {
            $path = [string]$image.path
            if ([string]::IsNullOrWhiteSpace($path)) { continue }
            if (-not (Test-Path -LiteralPath $path)) { $missing += $path; continue }

            $item = $mail.Attachments.Add((Resolve-Path -LiteralPath $path).Path)
            $cid = [string]$image.cid
            if ([string]::IsNullOrWhiteSpace($cid)) { $cid = 'img' + [string]($inlineCids.Count + 1) }

            <#
              PR_ATTACH_CONTENT_ID_W. This is what makes an attachment an *embedded* picture
              rather than a paperclip: without it the file is attached and the img tag has
              nothing to resolve against.

              Wrapped because the property is refused on some stores and some older builds, and
              an image that arrives as an ordinary attachment is a far better outcome than a
              draft that could not be created at all. What it degrades to is reported rather
              than hidden, so the assistant can say the picture is attached but not inline.
            #>
            try {
                $item.PropertyAccessor.SetProperty(
                    'http://schemas.microsoft.com/mapi/proptag/0x3712001F', $cid)
                $inlineCids[$cid] = (Split-Path -Leaf $path)
            } catch {
                $attached += (Split-Path -Leaf $path)
            }
        }
    }

    $body = if ($null -ne $Request.body) { [string]$Request.body } else { '' }
    if ($Request.html -eq $true) {
        $mail.HTMLBody = $body
    } else {
        $mail.Body = $body
    }

    <#
      Shown, not sent and not saved.

      Display($false) is the non-modal form: the worker must not block waiting for a window
      somebody may leave open for an hour, and a modal call here would hold the single request
      pipe and time out every other Office tool behind it.
    #>
    $mail.Display($false)

    return @{
        displayed   = $true
        subject     = [string]$mail.Subject
        attached    = @($attached)
        inline      = @($inlineCids.Keys)
        missing     = @($missing)
        unresolved  = @($unresolved)
    }
}

function Invoke-OutlookDisplay {
    param($Request)

    $ns = Get-OutlookNamespace

    $item = $null
    try {
        $item = $ns.GetItemFromID($Request.id)
    } catch {
        throw 'No message with that id is still in the mailbox. It may have been moved or deleted since it was indexed.'
    }
    if ($null -eq $item) { throw 'That message could not be opened.' }

    $subject = ''
    try { if ($item.Subject) { $subject = [string]$item.Subject } } catch { }
    $item.Display()
    return @{ subject = $subject; opened = $true }
}

function Invoke-OutlookSearch {
    param($Request)

    $ns = Get-OutlookNamespace
    $folder = Get-OutlookFolder -Namespace $ns -Path $Request.folder

    $items = $folder.Items

    $limit = 25
    if ($Request.limit) { $limit = [Math]::Min([int]$Request.limit, 100) }

    # Restrict/DASL rather than reading every item: a mailbox holds tens of thousands, and
    # filtering in PowerShell would take minutes and a great deal of memory.
    $filters = @()
    if ($Request.from) { $filters += "urn:schemas:httpmail:fromemail LIKE '%$($Request.from -replace "'", "''")%'" }
    if ($Request.subject) { $filters += "urn:schemas:httpmail:subject LIKE '%$($Request.subject -replace "'", "''")%'" }
    <#
      Two ways to say "recently", because people say it both ways.

      `withinMinutes` is the one that gets used - "anything in the last two hours" - and computing
      the cutoff here rather than in the caller means it is relative to *this machine's* clock,
      which is the clock Outlook stamped the mail with.
    #>
    $cutoff = $null
    if ($Request.withinMinutes) { $cutoff = (Get-Date).AddMinutes(-1 * [double]$Request.withinMinutes) }
    elseif ($Request.since) { $cutoff = [datetime]::Parse($Request.since) }
    if ($cutoff) { $filters += "urn:schemas:httpmail:datereceived >= '$($cutoff.ToString('yyyy-MM-dd HH:mm'))'" }
    # The other end of the range, inclusive of the whole day named: received before the next midnight.
    if ($Request.until) {
        $end = ([datetime]::Parse($Request.until)).Date.AddDays(1)
        $filters += "urn:schemas:httpmail:datereceived < '$($end.ToString('yyyy-MM-dd HH:mm'))'"
    }
    <#
      Text the mail must contain, asked of Outlook rather than checked here.

      This read every message's Body in turn until enough matched. A body is a round trip each, so
      on a large folder over Exchange the search outran the timeout and was reported as Outlook
      being busy. As a filter, Outlook (or Exchange) does the looking. The check below stays as a
      second opinion on the few that come back, so a store that answers LIKE loosely is still exact.
    #>
    if ($Request.contains) {
        $needle = $Request.contains -replace "'", "''"
        $filters += "(urn:schemas:httpmail:subject LIKE '%$needle%' OR urn:schemas:httpmail:textdescription LIKE '%$needle%')"
    }

    if ($filters.Count -gt 0) {
        $items = $items.Restrict('@SQL=' + ($filters -join ' AND '))
    }
    # Sorted after narrowing, so only what matched is ordered - not the whole folder.
    $items.Sort('[ReceivedTime]', -not [bool]$Request.oldestFirst)

    $results = @()
    $index = 0
    # Bounded, so a filter a store cannot apply ends with "looked at this many" rather than a timeout.
    $scanLimit = 2000
    $stoppedEarly = $false
    foreach ($item in $items) {
        if ($results.Count -ge $limit) { break }
        if ($index -ge $scanLimit) { $stoppedEarly = $true; break }
        $index++
        # Non-mail items (meeting requests, tasks) have no SenderName and would throw.
        try {
            $body = [string]$item.Body
            if ($Request.contains -and $body -notmatch [regex]::Escape($Request.contains) -and
                $item.Subject -notmatch [regex]::Escape($Request.contains)) { continue }
            $results += [ordered]@{
                entryId  = $item.EntryID
                subject  = $item.Subject
                from     = $item.SenderName
                received = $item.ReceivedTime.ToString('s')
                unread   = [bool]$item.UnRead
                preview  = if ($body.Length -gt 300) { $body.Substring(0, 300) } else { $body }
            }
        } catch {
            continue
        }
    }
    return @{ folder = $folder.Name; matches = $results; scanned = $index; stoppedEarly = $stoppedEarly }
}

function Invoke-OutlookRead {
    param($Request)

    $ns = Get-OutlookNamespace
    $item = $ns.GetItemFromID($Request.entryId)
    $attachments = @()
    foreach ($attachment in $item.Attachments) { $attachments += $attachment.FileName }

    <#
      Attachments saved for reading, when asked: ordinary files (by value, type 1) and attached
      emails (type 5, saved as .msg). Linked and OLE attachments have no file to save. Inline
      pictures that are only part of the body's layout (a signature logo) are skipped - they carry
      a content id and are shown by the body already. Capped, so one large attachment cannot fill
      the disk or take minutes: the caller reports what was skipped and why.
    #>
    $saved = @()
    if (-not [string]::IsNullOrWhiteSpace([string]$Request.saveDir)) {
        New-Item -ItemType Directory -Force -Path $Request.saveDir | Out-Null
        $total = 0
        $index = 0
        foreach ($attachment in $item.Attachments) {
            $index += 1
            $name = [string]$attachment.FileName
            $size = 0
            try { $size = [int64]$attachment.Size } catch { }
            $kind = [int]$attachment.Type
            $entry = @{ name = $name; size = $size; path = $null; skipped = $null }
            $inline = $false
            try { $inline = -not [string]::IsNullOrEmpty([string]$attachment.PropertyAccessor.GetProperty('http://schemas.microsoft.com/mapi/proptag/0x3712001F')) } catch { }
            if ($kind -ne 1 -and $kind -ne 5) { $entry.skipped = 'a link or embedded object, not a file' }
            elseif ($inline -and $name -match '\.(png|jpe?g|gif|bmp)$') { $entry.skipped = 'a picture inside the message body' }
            elseif ($size -gt 25MB) { $entry.skipped = 'larger than 25 MB' }
            elseif ($total + $size -gt 60MB) { $entry.skipped = 'over the 60 MB limit for one message' }
            else {
                $safe = ($name -replace '[\\/:*?"<>|]', '_')
                if ($kind -eq 5 -and $safe -notmatch '\.msg$') { $safe = "$safe.msg" }
                $target = Join-Path $Request.saveDir ("{0}-{1}" -f $index, $safe)
                try {
                    $attachment.SaveAsFile($target)
                    $entry.path = $target
                    $total += $size
                } catch {
                    $entry.skipped = "could not be saved: $($_.Exception.Message)"
                }
            }
            $saved += $entry
        }
    }

    # The HTML body as well as the plain one.
    #
    # `Body` is the plain-text rendering and it discards every bit of formatting - which in
    # corporate mail is often the message itself: the red line is the failure, the highlighted
    # cell is the one that changed. The caller extracts the text and marks the parts that carried
    # meaning; sending the HTML straight through would cost thousands of tokens of Outlook markup
    # to convey a few words of emphasis.
    $html = $null
    try { $html = [string]$item.HTMLBody } catch { }

    return @{
        subject     = $item.Subject
        html        = $html
        from        = $item.SenderName
        fromAddress = $item.SenderEmailAddress
        to          = $item.To
        cc          = $item.CC
        received    = $item.ReceivedTime.ToString('s')
        body        = $item.Body
        attachments = $attachments
        saved       = $saved
    }
}

function Invoke-Request {
    param($Request)

    switch ($Request.op) {
        'ping'                  { return @{ ok = $true } }
        'excel.open'            { return Invoke-ExcelOpen -Request $Request }
        'excel.sessions'        { return Invoke-ExcelSessions }
        'excel.diagnose'        { return Invoke-ExcelDiagnose }
        'excel.readRange'       { return Invoke-ExcelReadRange -Request $Request }
        'excel.writeRange'      { return Invoke-ExcelWriteRange -Request $Request }
        'excel.create'          { return Invoke-ExcelCreate -Request $Request }
        'excel.save'            { return Invoke-ExcelSave -Request $Request }
        'excel.sheets'          { return Invoke-ExcelSheets -Request $Request }
        'excel.trace'           { return Invoke-ExcelTrace -Request $Request }
        'excel.listMacros'      { return Invoke-ExcelListMacros -Request $Request }
        'excel.readMacro'       { return Invoke-ExcelReadMacro -Request $Request }
        'excel.writeMacro'      { return Invoke-ExcelWriteMacro -Request $Request }
        'excel.runMacro'        { return Invoke-ExcelRunMacro -Request $Request }
        'excel.evaluate'        { return Invoke-ExcelEvaluate -Request $Request }
        'excel.calculate'       { return Invoke-ExcelCalculate -Request $Request }
        'excel.rangeShape'      { return Invoke-ExcelRangeShape -Request $Request }
        'excel.chart'           { return Invoke-ExcelChart -Request $Request }
        'excel.pivot'           { return Invoke-ExcelPivot -Request $Request }
        'outlook.folders'       { return Invoke-OutlookFolders -Request $Request }
        'outlook.validateFolder' { return Invoke-OutlookValidateFolder -Request $Request }
        'outlook.harvest'       { return Invoke-OutlookHarvest -Request $Request }
        'outlook.createDraft'   { return Invoke-OutlookCreateDraft -Request $Request }
        'outlook.display'       { return Invoke-OutlookDisplay -Request $Request }
        'outlook.search'        { return Invoke-OutlookSearch -Request $Request }
        'outlook.read'          { return Invoke-OutlookRead -Request $Request }
        default                 { throw "Unknown operation '$($Request.op)'." }
    }
}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if ([string]::IsNullOrWhiteSpace($line)) { continue }

    $id = $null
    try {
        $request = $line | ConvertFrom-Json
        $id = $request.id
        <#
          Retried as a whole, rather than each COM call individually.

          A rejected call leaves nothing half-done - Excel declined to start it - so repeating the
          operation is safe, and wrapping here covers every op including ones added later. The
          alternative, sprinkling retries through each function, is the shape that gets forgotten
          exactly once and then fails intermittently for a year.
        #>
        $result = Invoke-ComWithRetry -Action { Invoke-Request -Request $request }
        $response = [ordered]@{ id = $id; ok = $true; result = $result }
    } catch {
        # Errors come back as data, never as a crashed process: one bad range should not take
        # down a session that took a second to attach and holds the user's open workbook.
        $code = Get-ComErrorCode -ErrorRecord $_
        $advice = Get-ComErrorAdvice -Code $code -Operation ([string]$request.op)
        $detail = if ($advice -ne '') { $advice } else { $_.Exception.Message }
        $response = [ordered]@{ id = $id; ok = $false; error = $detail }
    }
    [Console]::Out.WriteLine(($response | ConvertTo-Json -Depth 12 -Compress))
    [Console]::Out.Flush()
}
