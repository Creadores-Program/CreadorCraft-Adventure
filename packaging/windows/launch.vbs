' Lanzador de CreadorCraft Adventure para Windows (Windows 7 SP1+).
' Busca un Java >= 8; si no existe intenta descargar un JRE 8 ligero
' (Temurin de Adoptium, ~40 MB) con ensure-jre.ps1. El runtime JavaFX
' (ccafx8) lo descarga DesktopLauncher aparte. Si todo falla abre la
' web oficial sin mostrar errores.
Option Explicit

Const WEB_URL = "https://creadores-program.github.io/CreadorCraft-Adventure"
Const JAR_NAME = "CreadorCraft-Adventure-desktop.jar"

Dim fso, sh, appDir, jarPath, javaExe
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

appDir = fso.GetParentFolderName(WScript.ScriptFullName)
jarPath = appDir & "\" & JAR_NAME

If Not fso.FileExists(jarPath) Then
    OpenWeb
    WScript.Quit 0
End If

javaExe = FindJava()
If javaExe = "" Then
    On Error Resume Next
    sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & appDir & "\ensure-jre.ps1""", 0, True
    On Error GoTo 0
    javaExe = FindJava()
End If

If javaExe = "" Then
    OpenWeb
    WScript.Quit 0
End If

On Error Resume Next
sh.Run """" & javaExe & """ -jar """ & jarPath & """", 1, False
If Err.Number <> 0 Then
    Err.Clear
    OpenWeb
End If
WScript.Quit 0

Sub OpenWeb()
    On Error Resume Next
    sh.Run WEB_URL, 1, False
    If Err.Number <> 0 Then
        Err.Clear
        sh.Run "rundll32.exe url.dll,FileProtocolHandler " & WEB_URL, 1, False
    End If
    On Error GoTo 0
End Sub

Function FindJava()
    Dim cand, p, base, dirs, i, candidate
    FindJava = ""
    cand = sh.ExpandEnvironmentStrings("%CREADORCRAFT_JAVA%")
    If IsUsableJava(cand) Then
        FindJava = cand
        Exit Function
    End If
    base = sh.ExpandEnvironmentStrings("%JAVA_HOME%")
    If base <> "%JAVA_HOME%" And base <> "" Then
        For Each p In PreferNames()
            candidate = base & "\bin\" & p
            If IsUsableJava(candidate) Then
                FindJava = candidate
                Exit Function
            End If
        Next
    End If
    For Each base In CacheDirs()
        For Each p In PreferNames()
            candidate = base & "\bin\" & p
            If IsUsableJava(candidate) Then
                FindJava = candidate
                Exit Function
            End If
        Next
    Next
    dirs = Split(sh.ExpandEnvironmentStrings("%PATH%"), ";")
    For i = 0 To UBound(dirs)
        p = Trim(dirs(i))
        If p <> "" Then
            For Each candidate In PreferNames()
                If IsUsableJava(p & "\" & candidate) Then
                    FindJava = p & "\" & candidate
                    Exit Function
                End If
            Next
        End If
    Next
End Function

Function PreferNames()
    PreferNames = Array("javaw.exe", "java.exe")
End Function

Function CacheDirs()
    CacheDirs = Array( _
        sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\CreadorCraftAdventure\jre", _
        sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\.creadorcraft\javafx-8\jdk", _
        sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\.creadorcraft\javafx-8\jdk\jre")
End Function

Function IsUsableJava(path)
    IsUsableJava = False
    If path = "" Then Exit Function
    If path = "javaw.exe" Or path = "java.exe" Then Exit Function
    If Left(path, 1) = "%" Then Exit Function
    If Not fso.FileExists(path) Then Exit Function
    IsUsableJava = JavaVersionOk(path)
End Function

' Acepta cualquier Java >= 8; si no se puede leer la version, lo acepta.
Function JavaVersionOk(javaPath)
    Dim consolePath, execObj, line, v, ok, checked
    JavaVersionOk = True
    consolePath = javaPath
    If LCase(fso.GetFileName(javaPath)) = "javaw.exe" Then
        consolePath = fso.BuildPath(fso.GetParentFolderName(javaPath), "java.exe")
    End If
    If Not fso.FileExists(consolePath) Then Exit Function
    On Error Resume Next
    Set execObj = sh.Exec("""" & consolePath & """ -version")
    If Err.Number <> 0 Then
        Err.Clear
        On Error GoTo 0
        Exit Function
    End If
    Do While Not execObj.StdErr.AtEndOfStream
        line = execObj.StdErr.ReadLine
        If InStr(line, "version """) > 0 Then
            v = Mid(line, InStr(line, "version """) + 9)
            v = Left(v, InStr(v, """") - 1)
            checked = True
            If Left(v, 2) = "1." Then
                ok = (Left(v, 4) = "1.8.")
            Else
                ok = True
            End If
            Exit Do
        End If
    Loop
    On Error GoTo 0
    If checked Then JavaVersionOk = ok
End Function
