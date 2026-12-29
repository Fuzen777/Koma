; Agents keep `cli\Koma-CLI.exe` and the `cli\koma.exe` that starts it running as their MCP server, and
; Windows can't overwrite a running program: a silent update would skip it and leave the command line on
; the old version. Windows can rename it though, so the old files are moved aside first. Koma deletes
; `cli\*.old` when it opens, once no agent is using them any more.

; The old files' new places, or empty when there was nothing to move.
Var KomaCliAside
; Up to 0.3.10, this one was the command line itself.
Var KomaLauncherAside

!macro NSIS_HOOK_PREINSTALL
  ; The installer stops here if the app can't be closed. Asked first, so that nothing is moved then.
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  Push "Koma-CLI.exe"
  Call MoveCliFileAside
  Pop $KomaCliAside
  Push "koma.exe"
  Call MoveCliFileAside
  Pop $KomaLauncherAside
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Call PutBackMissingCliFiles
!macroend

; Takes a file name in `cli` and gives back where the file is now, or nothing when it wasn't moved.
Function MoveCliFileAside
  Exch $2
  Push $0
  Push $1
  IfFileExists "$INSTDIR\cli\$2" 0 not_moved
  ; An earlier copy may still be in use, so take the first name that is free.
  StrCpy $0 0
  next_name:
    IntOp $0 $0 + 1
    IntCmp $0 100 0 0 not_moved
    StrCpy $1 "$INSTDIR\cli\$2.$0.old"
    ClearErrors
    Delete "$1"
    IfFileExists "$1" next_name
  ClearErrors
  Rename "$INSTDIR\cli\$2" "$1"
  IfErrors not_moved
  StrCpy $2 "$1"
  Goto done
  not_moved:
    StrCpy $2 ""
  done:
  ClearErrors
  Pop $1
  Pop $0
  Exch $2
FunctionEnd

; Without a new file in place, the old one goes back; with one, it is deleted if unused.
!macro PutBackMissingCliFile NAME ASIDE
  StrCmp "${ASIDE}" "" done_${NAME}
  IfFileExists "$INSTDIR\cli\${NAME}" 0 put_back_${NAME}
    Delete "${ASIDE}"
    Goto done_${NAME}
  put_back_${NAME}:
    Rename "${ASIDE}" "$INSTDIR\cli\${NAME}"
  done_${NAME}:
!macroend

Function PutBackMissingCliFiles
  !insertmacro PutBackMissingCliFile "Koma-CLI.exe" "$KomaCliAside"
  !insertmacro PutBackMissingCliFile "koma.exe" "$KomaLauncherAside"
  ClearErrors
FunctionEnd

Function .onInstFailed
  Call PutBackMissingCliFiles
FunctionEnd
