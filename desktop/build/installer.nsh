; Automatic updates pass --updated, including updates started by older versions.
; Install those updates silently. A manually opened installer keeps its normal screens.
!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${if} ${isUpdated}
      SetSilent silent
    ${endif}
  !endif
!macroend
