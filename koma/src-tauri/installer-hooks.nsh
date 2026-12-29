; Agents keep `cli\koma.exe` running as their MCP server, and Windows can't overwrite a running
; program: a silent update would skip it and leave the command line on the old version. Windows can
; rename it though, so the old file is moved aside first. Koma deletes `cli\*.old` when it opens,
; once no agent is using them any more.

; The old command line's new place, or empty when there was nothing to move.
Var KomaCliAside

!macro NSIS_HOOK_PREINSTALL
  ; The installer stops here if the app can't be closed. Asked first, so that nothing is moved then.
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  Call MoveKomaCliAside
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Call PutBackMissingKomaCli
!macroend

Function MoveKomaCliAside
  StrCpy $KomaCliAside ""
  IfFileExists "$INSTDIR\cli\koma.exe" 0 done
  ; An earlier copy may still be in use, so take the first name that is free.
  StrCpy $0 0
  next_name:
    IntOp $0 $0 + 1
    IntCmp $0 100 0 0 done
    StrCpy $1 "$INSTDIR\cli\koma.exe.$0.old"
    ClearErrors
    Delete "$1"
    IfFileExists "$1" next_name
  ClearErrors
  Rename "$INSTDIR\cli\koma.exe" "$1"
  IfErrors done
  StrCpy $KomaCliAside "$1"
  done:
  ClearErrors
FunctionEnd

; Without a new command line in place, the old one goes back; with one, it is deleted if unused.
Function PutBackMissingKomaCli
  StrCmp $KomaCliAside "" done
  IfFileExists "$INSTDIR\cli\koma.exe" 0 put_back
    Delete "$KomaCliAside"
    Goto done
  put_back:
    Rename "$KomaCliAside" "$INSTDIR\cli\koma.exe"
  done:
  ClearErrors
FunctionEnd

Function .onInstFailed
  Call PutBackMissingKomaCli
FunctionEnd
