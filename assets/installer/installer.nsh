; Baglib setup wizard: adds the welcome page, an options page and Arabic for the template's install-mode page.
; 1033 is English and 1025 is Arabic. The LANG_ names are not defined yet when this file is included.
; electron-builder ships no Arabic for its install-mode page, so these replace its English fallback.

!include nsDialogs.nsh

LangString baglibOptionsTitle 1033 "Setup options"
LangString baglibOptionsTitle 1025 "خيارات التثبيت"
LangString baglibOptionsSubtitle 1033 "Choose how Baglib fits into Windows."
LangString baglibOptionsSubtitle 1025 "اختر كيف يعمل بَغْلِب مع ويندوز."
LangString baglibOptionDesktop 1033 "Create a desktop shortcut"
LangString baglibOptionDesktop 1025 "إنشاء اختصار على سطح المكتب"
LangString baglibOptionStartMenu 1033 "Create a Start menu shortcut"
LangString baglibOptionStartMenu 1025 "إنشاء اختصار في قائمة ابدأ"
LangString baglibOptionAssociations 1033 "Add Baglib to Open with for books (PDF, EPUB, MOBI and more)"
LangString baglibOptionAssociations 1025 "إضافة بَغْلِب إلى قائمة الفتح بواسطة للكتب (PDF وEPUB وMOBI وغيرها)"
LangString baglibOptionOcr 1033 "Install text recognition (OCR) with Arabic and English data, about 180 MB"
LangString baglibOptionOcr 1025 "تثبيت التعرف الضوئي على النصوص مع بيانات العربية والإنجليزية، نحو 180 ميغابايت"
LangString baglibOptionTranscribe 1033 "Install Transcription (speech to text) with Arabic and English model, about 260 MB"
LangString baglibOptionTranscribe 1025 "تثبيت التفريغ الصوتي (تحويل الكلام إلى نص) بالعربية والإنجليزية، نحو 260 ميغابايت"
LangString baglibOptionEditor 1033 "Install the research and book editor, about 10 MB"
LangString baglibOptionEditor 1025 "تثبيت محرر البحوث والكتب، نحو 10 ميغابايت"
LangString baglibPartQuran 1033 "Quran text, translations, tafsirs and word study, about 290 MB"
LangString baglibPartQuran 1025 "القرآن الكريم: النصوص والترجمات والتفاسير ودراسة الكلمات، نحو 290 ميغابايت"
LangString baglibPartSunnah 1033 "Sunnah collections with chains and commentaries, about 1.6 GB"
LangString baglibPartSunnah 1025 "السنة النبوية: الكتب والأسانيد والشروح، نحو 1.6 غيغابايت"
LangString baglibPartPoetry 1033 "Arabic poetry, more than 250,000 poems, about 530 MB"
LangString baglibPartPoetry 1025 "الشعر العربي: أكثر من 250 ألف قصيدة، نحو 530 ميغابايت"
LangString baglibPartPdfTools 1033 "PDF tools, about 1.2 GB"
LangString baglibPartPdfTools 1025 "أدوات PDF، نحو 1.2 غيغابايت"
LangString baglibPartsTitle 1033 "Parts to install"
LangString baglibPartsTitle 1025 "الأجزاء المراد تثبيتها"
LangString baglibPartsSubtitle 1033 "Everything is selected. What you leave out can be added later from inside Baglib."
LangString baglibPartsSubtitle 1025 "كل الأجزاء محددة. وما تتركه يمكن إضافته لاحقًا من داخل بَغْلِب."

!macro baglibAssistedArabic
  LangString chooseInstallationOptions 1025 "اختر خيارات التثبيت"
  LangString chooseUninstallationOptions 1025 "اختر خيارات إلغاء التثبيت"
  LangString whichInstallationShouldBeRemoved 1025 "أي نسخة تريد إزالتها؟"
  LangString whoShouldThisApplicationBeInstalledFor 1025 "لمن تريد تثبيت هذا البرنامج؟"
  LangString selectUserMode 1025 "حدد هل تريد إتاحة هذا البرنامج لجميع المستخدمين أم لك وحدك"
  LangString whichInstallationRemove 1025 "هذا البرنامج مثبت لجميع المستخدمين ولهذا المستخدم أيضًا.$\r$\nأي نسخة تريد إزالتها؟"
  LangString freshInstallForAll 1025 "تثبيت جديد لجميع المستخدمين. (ستُطلب بيانات المسؤول)"
  LangString freshInstallForCurrent 1025 "تثبيت جديد للمستخدم الحالي فقط."
  LangString onlyForMe 1025 "لي &وحدي"
  LangString forAll 1025 "كل من يستخدم هذا الجهاز (&جميع المستخدمين)"
  LangString loginWithAdminAccount 1025 "يجب تسجيل الدخول بحساب ضمن مجموعة المسؤولين للمتابعة..."
  LangString perUserInstallExists 1025 "توجد نسخة مثبتة لهذا المستخدم."
  LangString perUserInstall 1025 "توجد نسخة مثبتة لهذا المستخدم."
  LangString perMachineInstallExists 1025 "توجد نسخة مثبتة لهذا الجهاز."
  LangString perMachineInstall 1025 "توجد نسخة مثبتة لهذا الجهاز."
  LangString reinstallUpgrade 1025 "ستُعاد عملية التثبيت أو الترقية."
  LangString uninstall 1025 "ستُلغى عملية التثبيت."
!macroend

; APP_UNASSOCIATE leaves the extension pointing at the class it deleted, which could orphan a real .pdf.
!macro baglibUnregisterFileType EXT FILECLASS
  !insertmacro APP_UNASSOCIATE "${EXT}" "${FILECLASS}"
  DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
!macroend

; Must match fileAssociations in electron-builder.yml. tests/services/installer-script.test.ts checks this.
!macro baglibRemoveFileAssociations
  ; associations-begin
  !insertmacro baglibUnregisterFileType "epub" "Electronic Publication"
  !insertmacro baglibUnregisterFileType "pdf" "Portable Document Format"
  !insertmacro baglibUnregisterFileType "mobi" "Mobipocket E-Book"
  !insertmacro baglibUnregisterFileType "azw3" "Kindle Format 8"
  !insertmacro baglibUnregisterFileType "azw" "Amazon Kindle E-Book"
  !insertmacro baglibUnregisterFileType "fb2" "FictionBook 2.0"
  !insertmacro baglibUnregisterFileType "cbz" "Comic Book Zip"
  !insertmacro baglibUnregisterFileType "cbr" "Comic Book RAR"
  !insertmacro baglibUnregisterFileType "cbt" "Comic Book Tar"
  !insertmacro baglibUnregisterFileType "cb7" "Comic Book 7z"
  !insertmacro baglibUnregisterFileType "txt" "Plain Text Document"
  !insertmacro baglibUnregisterFileType "md" "Markdown Document"
  !insertmacro baglibUnregisterFileType "docx" "Microsoft Word Document"
  ; associations-end
!macroend

!macro customHeader
  ; Runs after electron-builder's fallback strings, so these win.
  !insertmacro baglibAssistedArabic

  !ifndef BUILD_UNINSTALLER
    Var baglibOptionsShown
    Var baglibDesktopBox
    Var baglibStartMenuBox
    Var baglibAssociationsBox
    Var baglibDesktop
    Var baglibStartMenu
    Var baglibAssociations
    Var baglibSkipTypes
    Var baglibOcrBox
    Var baglibOcr
    Var baglibSkipOcr
    Var baglibTranscribeBox
    Var baglibTranscribe
    Var baglibSkipTranscribe
    Var baglibEditorBox
    Var baglibEditor
    Var baglibSkipEditor
    Var baglibPartsShown
    Var baglibQuranBox
    Var baglibQuran
    Var baglibSkipQuran
    Var baglibSunnahBox
    Var baglibSunnah
    Var baglibSkipSunnah
    Var baglibPoetryBox
    Var baglibPoetry
    Var baglibSkipPoetry
    Var baglibPdfBox
    Var baglibPdf
    Var baglibSkipPdf

    Function baglibOptionsShow
      ; An update keeps the choices made at first install.
      ${if} ${isUpdated}
        Abort
      ${endIf}
      ${if} $baglibOptionsShown != "1"
        StrCpy $baglibDesktop ${BST_CHECKED}
        StrCpy $baglibStartMenu ${BST_CHECKED}
        StrCpy $baglibAssociations ${BST_CHECKED}
      ${endIf}
      !insertmacro MUI_HEADER_TEXT "$(baglibOptionsTitle)" "$(baglibOptionsSubtitle)"
      nsDialogs::Create 1018
      Pop $0
      ${NSD_CreateCheckbox} 0 8u 100% 14u "$(baglibOptionDesktop)"
      Pop $baglibDesktopBox
      ${NSD_SetState} $baglibDesktopBox $baglibDesktop
      ${NSD_CreateCheckbox} 0 30u 100% 14u "$(baglibOptionStartMenu)"
      Pop $baglibStartMenuBox
      ${NSD_SetState} $baglibStartMenuBox $baglibStartMenu
      ${NSD_CreateCheckbox} 0 52u 100% 14u "$(baglibOptionAssociations)"
      Pop $baglibAssociationsBox
      ${NSD_SetState} $baglibAssociationsBox $baglibAssociations
      ; nsDialogs mirrors the text but not the box, so Arabic moves it to the right by hand.
      ${if} "$(^RTL)" == "1"
        ${NSD_AddStyle} $baglibDesktopBox 0x220
        ${NSD_AddStyle} $baglibStartMenuBox 0x220
        ${NSD_AddStyle} $baglibAssociationsBox 0x220
      ${endIf}
      nsDialogs::Show
    FunctionEnd

    Function baglibOptionsLeave
      ${NSD_GetState} $baglibDesktopBox $baglibDesktop
      ${NSD_GetState} $baglibStartMenuBox $baglibStartMenu
      ${NSD_GetState} $baglibAssociationsBox $baglibAssociations
      StrCpy $baglibOptionsShown "1"
    FunctionEnd

    Function baglibPartsShow
      ; An update keeps the choices made at first install.
      ${if} ${isUpdated}
        Abort
      ${endIf}
      ${if} $baglibPartsShown != "1"
        StrCpy $baglibQuran ${BST_CHECKED}
        StrCpy $baglibSunnah ${BST_CHECKED}
        StrCpy $baglibPoetry ${BST_CHECKED}
        StrCpy $baglibPdf ${BST_CHECKED}
        StrCpy $baglibOcr ${BST_CHECKED}
        StrCpy $baglibTranscribe ${BST_CHECKED}
        StrCpy $baglibEditor ${BST_CHECKED}
        ${if} $baglibSkipQuran == "1"
          StrCpy $baglibQuran ${BST_UNCHECKED}
        ${endIf}
        ${if} $baglibSkipSunnah == "1"
          StrCpy $baglibSunnah ${BST_UNCHECKED}
        ${endIf}
        ${if} $baglibSkipPoetry == "1"
          StrCpy $baglibPoetry ${BST_UNCHECKED}
        ${endIf}
        ${if} $baglibSkipPdf == "1"
          StrCpy $baglibPdf ${BST_UNCHECKED}
        ${endIf}
        ${if} $baglibSkipOcr == "1"
          StrCpy $baglibOcr ${BST_UNCHECKED}
        ${endIf}
        ${if} $baglibSkipTranscribe == "1"
          StrCpy $baglibTranscribe ${BST_UNCHECKED}
        ${endIf}
        ${if} $baglibSkipEditor == "1"
          StrCpy $baglibEditor ${BST_UNCHECKED}
        ${endIf}
      ${endIf}
      !insertmacro MUI_HEADER_TEXT "$(baglibPartsTitle)" "$(baglibPartsSubtitle)"
      nsDialogs::Create 1018
      Pop $0
      ${NSD_CreateCheckbox} 0 4u 100% 14u "$(baglibPartQuran)"
      Pop $baglibQuranBox
      ${NSD_SetState} $baglibQuranBox $baglibQuran
      ${NSD_CreateCheckbox} 0 23u 100% 14u "$(baglibPartSunnah)"
      Pop $baglibSunnahBox
      ${NSD_SetState} $baglibSunnahBox $baglibSunnah
      ${NSD_CreateCheckbox} 0 42u 100% 14u "$(baglibPartPoetry)"
      Pop $baglibPoetryBox
      ${NSD_SetState} $baglibPoetryBox $baglibPoetry
      ${NSD_CreateCheckbox} 0 61u 100% 14u "$(baglibPartPdfTools)"
      Pop $baglibPdfBox
      ${NSD_SetState} $baglibPdfBox $baglibPdf
      ${NSD_CreateCheckbox} 0 80u 100% 14u "$(baglibOptionOcr)"
      Pop $baglibOcrBox
      ${NSD_SetState} $baglibOcrBox $baglibOcr
      ${NSD_CreateCheckbox} 0 99u 100% 14u "$(baglibOptionTranscribe)"
      Pop $baglibTranscribeBox
      ${NSD_SetState} $baglibTranscribeBox $baglibTranscribe
      ${NSD_CreateCheckbox} 0 118u 100% 14u "$(baglibOptionEditor)"
      Pop $baglibEditorBox
      ${NSD_SetState} $baglibEditorBox $baglibEditor
      ${if} "$(^RTL)" == "1"
        ${NSD_AddStyle} $baglibQuranBox 0x220
        ${NSD_AddStyle} $baglibSunnahBox 0x220
        ${NSD_AddStyle} $baglibPoetryBox 0x220
        ${NSD_AddStyle} $baglibPdfBox 0x220
        ${NSD_AddStyle} $baglibOcrBox 0x220
        ${NSD_AddStyle} $baglibTranscribeBox 0x220
        ${NSD_AddStyle} $baglibEditorBox 0x220
      ${endIf}
      nsDialogs::Show
    FunctionEnd

    Function baglibPartsLeave
      ${NSD_GetState} $baglibQuranBox $baglibQuran
      ${NSD_GetState} $baglibSunnahBox $baglibSunnah
      ${NSD_GetState} $baglibPoetryBox $baglibPoetry
      ${NSD_GetState} $baglibPdfBox $baglibPdf
      ${NSD_GetState} $baglibOcrBox $baglibOcr
      ${NSD_GetState} $baglibTranscribeBox $baglibTranscribe
      ${NSD_GetState} $baglibEditorBox $baglibEditor
      StrCpy $baglibPartsShown "1"
    FunctionEnd
  !endif
!macroend

!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customPageAfterChangeDir
  Page custom baglibOptionsShow baglibOptionsLeave
  Page custom baglibPartsShow baglibPartsLeave
!macroend

!macro customInit
  ; An update removes the old version first, so the saved choice has to be read before that.
  ReadRegStr $baglibSkipTypes HKCU "Software\${APP_GUID}\Setup" "SkipFileAssociations"
  ReadRegStr $baglibSkipOcr HKCU "Software\${APP_GUID}\Setup" "SkipOcr"
  ReadRegStr $baglibSkipTranscribe HKCU "Software\${APP_GUID}\Setup" "SkipTranscription"
  ReadRegStr $baglibSkipEditor HKCU "Software\${APP_GUID}\Setup" "SkipResearchEditor"
  ReadRegStr $baglibSkipQuran HKCU "Software\${APP_GUID}\Setup" "SkipQuran"
  ReadRegStr $baglibSkipSunnah HKCU "Software\${APP_GUID}\Setup" "SkipSunnah"
  ReadRegStr $baglibSkipPoetry HKCU "Software\${APP_GUID}\Setup" "SkipPoetry"
  ReadRegStr $baglibSkipPdf HKCU "Software\${APP_GUID}\Setup" "SkipPdfTools"
!macroend

!macro customInstall
  ; A silent install leaves $baglibOptionsShown empty and keeps the defaults.
  ${if} $baglibOptionsShown == "1"
    ${if} $baglibDesktop != ${BST_CHECKED}
      Delete "$newDesktopLink"
    ${endIf}
    ${if} $baglibStartMenu != ${BST_CHECKED}
      Delete "$newStartMenuLink"
      StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${endIf}
    ${if} $baglibAssociations == ${BST_CHECKED}
      StrCpy $baglibSkipTypes ""
    ${else}
      StrCpy $baglibSkipTypes "1"
    ${endIf}
  ${endIf}
  ${if} $baglibPartsShown == "1"
    ${if} $baglibQuran == ${BST_CHECKED}
      StrCpy $baglibSkipQuran ""
    ${else}
      StrCpy $baglibSkipQuran "1"
    ${endIf}
    ${if} $baglibSunnah == ${BST_CHECKED}
      StrCpy $baglibSkipSunnah ""
    ${else}
      StrCpy $baglibSkipSunnah "1"
    ${endIf}
    ${if} $baglibPoetry == ${BST_CHECKED}
      StrCpy $baglibSkipPoetry ""
    ${else}
      StrCpy $baglibSkipPoetry "1"
    ${endIf}
    ${if} $baglibPdf == ${BST_CHECKED}
      StrCpy $baglibSkipPdf ""
    ${else}
      StrCpy $baglibSkipPdf "1"
    ${endIf}
    ${if} $baglibOcr == ${BST_CHECKED}
      StrCpy $baglibSkipOcr ""
    ${else}
      StrCpy $baglibSkipOcr "1"
    ${endIf}
    ${if} $baglibTranscribe == ${BST_CHECKED}
      StrCpy $baglibSkipTranscribe ""
    ${else}
      StrCpy $baglibSkipTranscribe "1"
    ${endIf}
    ${if} $baglibEditor == ${BST_CHECKED}
      StrCpy $baglibSkipEditor ""
    ${else}
      StrCpy $baglibSkipEditor "1"
    ${endIf}
  ${endIf}
  ; The template registers file types on every run, so an update re-applies this choice.
  ${if} $baglibSkipTypes == "1"
    !insertmacro baglibRemoveFileAssociations
    WriteRegStr HKCU "Software\${APP_GUID}\Setup" "SkipFileAssociations" "1"
  ${else}
    DeleteRegValue HKCU "Software\${APP_GUID}\Setup" "SkipFileAssociations"
  ${endIf}
  ; Skipped OCR is removed after copying. Running the installer again with the box ticked restores it,
  ; and an update keeps the earlier choice. The app reports OCR as unavailable and falls back.
  ${if} $baglibSkipOcr == "1"
    RMDir /r "$INSTDIR\resources\pdf-engine\tesseract"
    RMDir /r "$INSTDIR\resources\pdf-engine\ocr-best"
    RMDir /r "$INSTDIR\resources\pdf-engine\tessdata"
    RMDir /r "$INSTDIR\resources\pdf-engine\waraqa"
    WriteRegStr HKCU "Software\${APP_GUID}\Setup" "SkipOcr" "1"
  ${else}
    DeleteRegValue HKCU "Software\${APP_GUID}\Setup" "SkipOcr"
  ${endIf}
  ; Skipped Transcription is removed after copying. Running the installer again with the box ticked restores it.
  ${if} $baglibSkipTranscribe == "1"
    RMDir /r "$INSTDIR\resources\whisper"
    WriteRegStr HKCU "Software\${APP_GUID}\Setup" "SkipTranscription" "1"
  ${else}
    DeleteRegValue HKCU "Software\${APP_GUID}\Setup" "SkipTranscription"
  ${endIf}
  ; Skipped Research Editor is removed after copying. Running the installer again with the box ticked restores it.
  ${if} $baglibSkipEditor == "1"
    RMDir /r "$INSTDIR\resources\research-editor"
    WriteRegStr HKCU "Software\${APP_GUID}\Setup" "SkipResearchEditor" "1"
  ${else}
    DeleteRegValue HKCU "Software\${APP_GUID}\Setup" "SkipResearchEditor"
  ${endIf}
  ; A part that was left out is removed after copying. Running the installer again, or the app itself, adds it.
  ${if} $baglibSkipQuran == "1"
    RMDir /r "$INSTDIR\resources\quran"
    WriteRegStr HKCU "Software\${APP_GUID}\Setup" "SkipQuran" "1"
  ${else}
    DeleteRegValue HKCU "Software\${APP_GUID}\Setup" "SkipQuran"
  ${endIf}
  ; A part that was left out is removed after copying. Running the installer again, or the app itself, adds it.
  ${if} $baglibSkipSunnah == "1"
    RMDir /r "$INSTDIR\resources\sunnah"
    WriteRegStr HKCU "Software\${APP_GUID}\Setup" "SkipSunnah" "1"
  ${else}
    DeleteRegValue HKCU "Software\${APP_GUID}\Setup" "SkipSunnah"
  ${endIf}
  ; A part that was left out is removed after copying. Running the installer again, or the app itself, adds it.
  ${if} $baglibSkipPoetry == "1"
    RMDir /r "$INSTDIR\resources\poetry-pack"
    WriteRegStr HKCU "Software\${APP_GUID}\Setup" "SkipPoetry" "1"
  ${else}
    DeleteRegValue HKCU "Software\${APP_GUID}\Setup" "SkipPoetry"
  ${endIf}
  ; A part that was left out is removed after copying. Running the installer again, or the app itself, adds it.
  ${if} $baglibSkipPdf == "1"
    RMDir /r "$INSTDIR\resources\pdf-engine\java"
    RMDir /r "$INSTDIR\resources\pdf-engine\stirling"
    RMDir /r "$INSTDIR\resources\pdf-engine\verapdf"
    RMDir /r "$INSTDIR\resources\pdf-engine\poppler"
    RMDir /r "$INSTDIR\resources\pdf-engine\ghostscript"
    RMDir /r "$INSTDIR\resources\pdf-engine\weasyprint"
    RMDir /r "$INSTDIR\resources\pdf-engine\python"
    WriteRegStr HKCU "Software\${APP_GUID}\Setup" "SkipPdfTools" "1"
  ${else}
    DeleteRegValue HKCU "Software\${APP_GUID}\Setup" "SkipPdfTools"
  ${endIf}
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    !insertmacro baglibRemoveFileAssociations
    DeleteRegKey HKCU "Software\${APP_GUID}\Setup"
  ${endIf}
!macroend
