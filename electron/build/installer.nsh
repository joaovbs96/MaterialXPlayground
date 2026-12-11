; Adds Windows Explorer right-click verbs for .mtlx files, and registers the
; app with Settings > Default apps (optional finish page shortcut to it).
; electron-builder does not expose the generated ProgID as a template
; variable, so this must match fileAssociations[0].name in package.json.
!define MTLX_PROGID "MaterialX Document"
; Registry key name for the cascading submenu, distinct from the ProgID's
; own "open" verb (electron-builder's double-click default action).
!define MTLX_CASCADE_KEY "MaterialXPlaygroundCascade"

; Default-app registration. Windows 8 and later do not let an installer make
; itself the default handler: the per-user choice lives in a hash-protected
; UserChoice key that only Windows Settings (or the "How do you want to open
; this file?" prompt) may write. What an installer can legitimately do is
; declare its capabilities under RegisteredApplications, which makes the app
; appear by name in Settings > Apps > Default apps with every type it handles,
; and then send the user there. electron-builder's own registerFileAssociations
; already writes the ProgIDs, OpenWithProgids entries and the classic
; Software\Classes\.ext default (which only wins where the user has never
; picked a handler); everything below only adds the capability declaration and
; the optional finish page checkbox that opens Settings on the app's page.
;
; RegisteredApplications value name, also passed to the ms-settings deep
; link, so it deliberately has no spaces (that would need URL encoding).
; Settings shows ApplicationName from the Capabilities key, not this name.
!define MXP_REGISTERED_APP "MaterialXPlayground"
!define MXP_APP_KEY "Software\MaterialXPlayground"
!define MXP_CAPABILITIES_KEY "${MXP_APP_KEY}\Capabilities"

; Every extension in package.json's fileAssociations, paired with the ProgID
; electron-builder generates for it (the association's "name", or the bare
; extension when it has none). Keep in sync with package.json, the same way
; MTLX_PROGID above is. NSIS has no arrays, so callers pass the macro to run
; once per (extension, ProgID) pair.
!macro MXP_FOR_EACH_ASSOCIATION MACRO
  !insertmacro ${MACRO} "mtlx" "${MTLX_PROGID}"
  !insertmacro ${MACRO} "usd" "USD Scene"
  !insertmacro ${MACRO} "usda" "USD Scene"
  !insertmacro ${MACRO} "usdc" "USD Scene"
  !insertmacro ${MACRO} "usdz" "USD Scene"
  !insertmacro ${MACRO} "gltf" "glTF Scene"
  !insertmacro ${MACRO} "glb" "glTF Scene"
  !insertmacro ${MACRO} "obj" "OBJ Model"
  !insertmacro ${MACRO} "mtl" "OBJ Material Library"
  !insertmacro ${MACRO} "pbrt" "pbrt Scene"
!macroend

!macro MXP_WRITE_CAPABILITY EXT PROGID
  WriteRegStr SHELL_CONTEXT "${MXP_CAPABILITIES_KEY}\FileAssociations" ".${EXT}" "${PROGID}"
!macroend

; electron-builder's unregisterFileAssociations removes the ProgID and the
; OpenWithProgids entry but leaves Software\Classes\.ext's default value
; naming the deleted ProgID, which makes Explorer show those files as an
; unknown type after uninstall. Clears it, but only while it still names our
; ProgID, so a value another app has since taken over is left alone.
!macro MXP_CLEAR_EXT_DEFAULT EXT PROGID
  Push $R0
  ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\.${EXT}" ""
  ${if} $R0 == "${PROGID}"
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}" ""
  ${endIf}
  Pop $R0
!macroend

!macro customInstall
  ; Cleans up the old flat verb from a previously installed build: the
  ; cascade below replaces it, so an upgrade must not leave it orphaned.
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\OpenWithMaterialXPlayground"

  ; Cascading "MaterialX Playground" submenu, same shape as 7-Zip's own
  ; context menu entry: a parent verb carrying MUIVerb + an empty
  ; SubCommands value, and a nested shell key holding the child verbs.
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}" "MUIVerb" "MaterialX Playground"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}" "SubCommands" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}" "Icon" `"$appExe",0`

  WriteRegStr SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}\shell\01Viewer" "MUIVerb" "Open in Material Viewer"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}\shell\01Viewer\command" "" `"$appExe" --mtlx-route=viewer "%1"`

  WriteRegStr SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}\shell\02GraphEditor" "MUIVerb" "Open in Graph Editor"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}\shell\02GraphEditor\command" "" `"$appExe" --mtlx-route=graph "%1"`

  WriteRegStr SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}\shell\03Compare" "MUIVerb" "Open in Compare"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}\shell\03Compare\command" "" `"$appExe" --mtlx-route=compare "%1"`

  ; Capability declaration for Settings > Default apps (see the comment at the
  ; top). Written on every install, silent ones included: it changes no
  ; default by itself, it only lists the app as a candidate. SHELL_CONTEXT is
  ; HKCU for a per-user install and HKLM for a per-machine one, matching where
  ; electron-builder put the ProgIDs these values point at.
  WriteRegStr SHELL_CONTEXT "${MXP_CAPABILITIES_KEY}" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr SHELL_CONTEXT "${MXP_CAPABILITIES_KEY}" "ApplicationDescription" "MaterialX node graph editor and material, USD, glTF, OBJ and pbrt viewer."
  WriteRegStr SHELL_CONTEXT "${MXP_CAPABILITIES_KEY}" "ApplicationIcon" `"$appExe",0`
  !insertmacro MXP_FOR_EACH_ASSOCIATION MXP_WRITE_CAPABILITY
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "${MXP_REGISTERED_APP}" "${MXP_CAPABILITIES_KEY}"
  ; Tells Explorer associations changed, so the new handler shows up without
  ; a sign-out.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

; Replaces electron-builder's default finish page (assistedInstaller.nsh) to
; add one more checkbox, so the "Run" checkbox and its StartApp function below
; are copied from that template unchanged. The new checkbox is unchecked by
; default and its label says what really happens: it cannot set the default
; itself (see the top of this file), it opens Settings > Default apps on the
; app's own page, where one click per type, or "Set default" on Windows 11,
; makes it the default. The finish page is never shown in a silent (/S)
; install, so silent installs and auto-updates never open anything.
!macro customFinishPage
  !ifndef HIDE_RUN_AFTER_FINISH
    Function StartApp
      ${if} ${isUpdated}
        StrCpy $1 "--updated"
      ${else}
        StrCpy $1 ""
      ${endif}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd

    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !endif

  ; registeredAppUser / registeredAppMachine deep-link to the app's page (the
  ; parameter must match the hive the capabilities went to). Windows 10 and
  ; early Windows 11 builds ignore the parameter and open the general Default
  ; apps page, which still lists the app. ExecShellAsUser, as StartApp uses,
  ; so a per-machine install running elevated opens Settings as the signed-in
  ; user rather than as the elevated one. ExecShellAsUser can't take the
  ; ms-settings: URI as its file (it answers "not_found" and nothing opens),
  ; so it runs rundll32 with url.dll's FileProtocolHandler, which hands the URI
  ; to its registered protocol handler. (explorer.exe with the URI as its
  ; argument opens a Documents window instead unless the URI is quoted.)
  Function MxpOpenDefaultAppsSettings
    ${if} $installMode == "all"
      StrCpy $1 "ms-settings:defaultapps?registeredAppMachine=${MXP_REGISTERED_APP}"
    ${else}
      StrCpy $1 "ms-settings:defaultapps?registeredAppUser=${MXP_REGISTERED_APP}"
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$SYSDIR\rundll32.exe" "open" "url.dll,FileProtocolHandler $1"
  FunctionEnd

  ; MUI's "show readme" checkbox, repurposed: with a _FUNCTION set, MUI calls
  ; it instead of opening a file, so the empty file name is never used. The
  ; label stays short because finish page checkboxes are one line wide.
  !define MUI_FINISHPAGE_SHOWREADME ""
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Set as default app (opens Windows Settings)"
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION MxpOpenDefaultAppsSettings
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customUnInstall
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\OpenWithMaterialXPlayground"
  ; DeleteRegKey removes the whole cascade in one call: the parent verb
  ; key plus its nested shell key and every child verb/command under it.
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${MTLX_PROGID}\shell\${MTLX_CASCADE_KEY}"

  ; Removes the capability declaration written by customInstall. On an
  ; upgrade this runs too (the old version is uninstalled first) and the new
  ; customInstall writes it back straight after.
  DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${MXP_REGISTERED_APP}"
  DeleteRegKey SHELL_CONTEXT "${MXP_CAPABILITIES_KEY}"
  DeleteRegKey /ifempty SHELL_CONTEXT "${MXP_APP_KEY}"
  !insertmacro MXP_FOR_EACH_ASSOCIATION MXP_CLEAR_EXT_DEFAULT
!macroend
