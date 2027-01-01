; Instalador Inno Setup de CreadorCraft Adventure (Windows 7 SP1+).
; Compatible con Windows de 32 y 64 bits (el JAR es independiente de la
; arquitectura; el lanzador elige Java x86 o x64).
; NO incluye JVM: el instalador pesa ~1 MB. El lanzador busca Java 8+ y,
; si no existe, descarga Zulu FX 8 JRE (o abre la web oficial).

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef AppVersionDisplay
  #define AppVersionDisplay "1.0.0-beta"
#endif
#ifndef JarFile
  #define JarFile "CreadorCraft-Adventure-desktop.jar"
#endif
#ifndef OutputDir
  #define OutputDir "."
#endif
#ifndef IconFile
  #define IconFile ""
#endif

[Setup]
AppId={{B6C0B7E2-3F1A-4C7E-9D2E-6A1B2C3D4E5F}
AppName=CreadorCraft Adventure
AppVersion={#AppVersion}
AppVerName=CreadorCraft Adventure {#AppVersionDisplay}
AppPublisher=Creadores Program
AppPublisherURL=https://creadores-program.github.io/CreadorCraft-Adventure
AppSupportURL=https://creadores-program.github.io/CreadorCraft-Adventure
AppUpdatesURL=https://creadores-program.github.io/CreadorCraft-Adventure
DefaultDirName={autopf}\CreadorCraft Adventure
DefaultGroupName=CreadorCraft Adventure
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
MinVersion=6.1sp1
ArchitecturesAllowed=x86compatible
Compression=lzma2/ultra64
SolidCompression=yes
OutputDir={#OutputDir}
OutputBaseFilename=CreadorCraft-Adventure-{#AppVersionDisplay}-Setup
WizardStyle=modern
UninstallDisplayName=CreadorCraft Adventure

#if Len(IconFile) > 0
SetupIconFile={#IconFile}
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Files]
Source: "{#JarFile}"; DestDir: "{app}"; Flags: ignoreversion
Source: "launch.vbs"; DestDir: "{app}"; Flags: ignoreversion
Source: "ensure-jre.ps1"; DestDir: "{app}"; Flags: ignoreversion
#if Len(IconFile) > 0
Source: "{#IconFile}"; DestDir: "{app}"; DestName: "CreadorCraft.ico"; Flags: ignoreversion
#endif

[Icons]
#if Len(IconFile) > 0
Name: "{autoprograms}\CreadorCraft Adventure"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\CreadorCraft.ico"; Comment: "CreadorCraft Adventure"
Name: "{autodesktop}\CreadorCraft Adventure"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\CreadorCraft.ico"; Comment: "CreadorCraft Adventure"
#else
Name: "{autoprograms}\CreadorCraft Adventure"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; WorkingDir: "{app}"; Comment: "CreadorCraft Adventure"
Name: "{autodesktop}\CreadorCraft Adventure"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; WorkingDir: "{app}"; Comment: "CreadorCraft Adventure"
#endif

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; WorkingDir: "{app}"; Description: "Iniciar CreadorCraft Adventure"; Flags: postinstall nowait skipifsilent
