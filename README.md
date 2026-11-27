# 넘버리 — 숫자 랜덤 이름 변경 앱

**[넘버리 v4 Android 다운로드](https://github.com/glasscola/numberly/releases/tag/v4)** · [v1.1 화면 캡처 ZIP](https://github.com/glasscola/numberly/releases/download/v1.1.0/numberly-screenshots-v1.1.zip)

APK 하나만 안드로이드 휴대폰에 다운로드해 설치하면 됩니다. 소스 코드 ZIP은 앱 수정 및 개발용이며 설치에 필요하지 않습니다. iPhone 설치 파일은 제공하지 않습니다.

## 화면 캡처

v1.1 화면을 **웹 미리보기에서 샘플 데이터로 캡처**한 이미지입니다.

| 파일 선택 | 10자리 설정 | 변경 전 미리보기 |
| --- | --- | --- |
| <img src="docs/screenshots/01-main.png" width="260" alt="넘버리 파일 선택 화면"> | <img src="docs/screenshots/02-digits.png" width="260" alt="10자리 숫자 설정 화면"> | <img src="docs/screenshots/03-preview.png" width="260" alt="이름 변경 전 미리보기"> |

[개별 이미지 폴더](docs/screenshots)에서 사진을 볼 수 있고, 다운로드 페이지의 캡처 사진 ZIP으로 세 장을 함께 받을 수 있습니다.

폴더를 선택하고 사진, 일반 파일, 하위 폴더의 이름을 1~10자리 숫자로 변경하는 한국어 모바일 앱입니다. Android 및 iPhone 네이티브 프로젝트가 포함되어 있습니다.

## v4 변경 사항

- 작업 기록에서 한 건을 삭제하거나 전체 기록을 지울 수 있습니다. 삭제된 기록으로는 이름을 복원할 수 없습니다. 파일과 폴더는 현재 상태로 남습니다.
- 이름 변경 후 기기에 저장된 작업 기록에서 원래 이름으로 복원할 수 있습니다. 이름이 겹치거나 원본으로 확인할 수 없는 항목은 건너뜁니다.
- 랜덤 뽑기에서 사진이나 파일을 골라 새 폴더에 숫자 이름의 복사본을 저장합니다. 복사가 끝나면 최종 이름을 붙입니다.
- 폴더 선택 실패 시 작업 대상을 초기화합니다. 사진 필터에 TIFF와 DNG를 포함하고 작은 화면의 파일 목록 공간을 늘렸습니다.

## 1.1 변경 사항

- 파일 하나마다 폴더 전체를 다시 읽던 방식을 일괄 처리로 변경했습니다. Android 일괄 변경은 작업 전후 두 번 폴더 목록을 조회하며, 작업 중에는 해당 파일의 메타데이터만 확인합니다. 원본 이름·확장자·권한과 이름 충돌을 변경 전에 검증합니다.
- 변경 요청을 한 번에 전달하고 백그라운드 작업 스레드에서 처리합니다. 파일 변경 개수와 진행률을 표시합니다. 저장소가 실제 이름 변경을 처리하는 시간은 제공자 및 파일 수에 따라 달라집니다.
- 화면 높이를 기기 화면 안으로 제한했습니다. 파일 목록과 안내 창만 내부에서 스크롤됩니다. 큰 소개 그림과 여백을 줄여 자릿수와 변경 버튼을 화면에 함께 표시합니다.
- 파일 목록과 미리보기는 60개씩 표시하며, 전체 선택은 모든 페이지에 적용됩니다. 체크박스 선택은 화면을 다시 만들지 않으므로 스크롤 위치를 유지합니다.
- Android 일괄 처리 테스트 5개 통과: 파일 1,000개에서 폴더 조회 2회, 작업 전 충돌 검사, 부분 실패 시 중단 및 개수 보고, 원본 이름 변경 감지, 확장자/읽기 전용 항목 보호.
- 2,000개 항목을 사용한 브라우저의 네이티브 연결 모의 테스트 통과: 일괄 호출 1회, 진행률, 페이지 이동, 부분 실패, 체크 시 DOM/스크롤 유지. 320×568, 360×640, 390×844, 412×915 화면에서 페이지 넘침 없음 및 버튼 표시 확인.
- 실제 휴대폰에서의 변경 시간은 측정하지 않았습니다. iOS는 일괄 처리 소스를 반영했으며 macOS 빌드 및 실기기 검증은 아직 하지 못했습니다.

## Android 설치 파일

v4 릴리스의 Android APK를 휴대폰에서 열어 설치하세요. Android 7.0 이상을 대상으로 하며, 이전 버전과 같은 Debug 서명을 사용합니다. 필요하면 파일을 연 앱의 ‘알 수 없는 앱 설치’를 허용해주세요.

공개 릴리스는 `v4`, `v5`, `v6`처럼 한 번에 한 번호씩 올립니다. 릴리스에서 APK는 `넘버리v4.apk`, `넘버리v5.apk` 형식으로 표시합니다.

## 사용법

1. 자릿수를 1~10 중에서 고릅니다. `1`자리면 `0`~`9`, `2`자리면 `00`~`99`입니다. 앞자리 0을 유지합니다.
2. **폴더를 선택하세요**를 눌러 휴대폰의 기본 파일 탐색기에서 폴더를 고릅니다.
3. 변경할 항목을 체크합니다. 사진, 파일, 폴더 필터와 전체 선택을 사용할 수 있습니다.
4. **랜덤 이름 미리보기**에서 새 이름을 확인하고 필요하면 다시 섞습니다.
5. **이름 변경 적용**을 누릅니다.

파일의 마지막 확장자를 유지합니다. 예: `사진.JPG` → `004782.JPG`. 폴더에는 확장자를 붙이지 않습니다. 선택한 폴더 바로 안의 항목만 처리합니다. 하위 폴더의 이름을 바꾸어도 그 안의 파일 이름은 바꾸지 않습니다. 파일 내용은 변경하지 않습니다.

기존 항목 및 변경 예정 이름과 대소문자 구분 없이 중복을 피합니다. 1자리에서 이름이 부족하면 자릿수를 늘리도록 안내합니다. 변경 중 실패하면 작업을 멈추고 완료된 개수와 오류를 표시합니다. 이미 변경한 항목을 자동으로 되돌리지는 않습니다.

## 호환성과 접근 범위

- Android 7.0(API 24) 이상, compile/target SDK 36. Storage Access Framework의 폴더 선택과 `DocumentsContract.renameDocument`를 사용합니다. 전체 저장소 권한은 요구하지 않습니다.
- iOS 15 이상. 기본 폴더 선택기, security-scoped URL, `NSFileCoordinator`를 사용합니다. iOS 코드는 Xcode 프로젝트에 등록되어 있습니다.
- 비공개 앱 저장소, 읽기 전용 폴더, 접근이 제한된 시스템 폴더 및 일부 클라우드 제공자는 운영체제나 저장소 제공자가 접근/변경을 제한합니다. 호환성 설정으로 이 제한을 해제할 수는 없습니다.
- Android에서는 저장소가 이름 변경을 지원하는지 확인해 지원하지 않는 항목을 선택할 수 없게 합니다. iOS에서는 제공자의 실제 변경 허용 여부에 따라 적용 단계에서 오류가 날 수 있습니다. 심볼릭 링크는 변경하지 않습니다.
- 인터넷 서버, 로그인, 광고, 파일 업로드가 없습니다. 네이티브 UI 자원은 앱에 포함됩니다. 클라우드 폴더는 해당 저장소 서비스의 연결이 필요할 수 있습니다.

## 개발 및 빌드

Node.js 22 이상을 설치하고 프로젝트 폴더에서 실행합니다.

```sh
npm ci
npm run build
npm test
npm run sync
```

웹 미리보기: `npm run dev`. 브라우저는 실제 파일명을 변경하지 않으며 샘플 체험과 폴더 목록 미리보기만 제공합니다.

Android: JDK 21, Android SDK 36 및 Android Studio 2025.2.1 이상을 준비하고 `npm run android`로 프로젝트를 엽니다. Android Studio에서 Debug APK를 만들거나 `android` 폴더에서 `gradlew.bat assembleDebug`(Windows), `./gradlew assembleDebug`(macOS/Linux)를 실행합니다. SDK 위치는 Android Studio가 설정하는 `local.properties`에 지정합니다.

iPhone: macOS와 Xcode 26 이상이 필요합니다. macOS에서 `npm ci && npm run sync` 후 `npm run ios`를 실행합니다. Xcode의 Signing & Capabilities에서 본인의 Team을 선택하고 iPhone 또는 시뮬레이터에 빌드합니다. App Store/TestFlight 배포에는 Apple 서명이 필요합니다. Windows에서는 iPhone 네이티브 빌드나 실행을 검증하지 못했습니다.

브라우저 UI 자동 점검: Playwright Chromium 설치 후 `CHROME_PATH`를 Chrome 실행 파일 경로로 설정하고 로컬 미리보기를 5173 포트로 실행한 다음 `node scripts/ui-check.mjs`를 실행합니다. `node scripts/icons.mjs`는 SVG 아이콘에서 모바일 앱 아이콘을 생성합니다.

## 검증

- 숫자 생성, 앞자리 0, 10자리 문자열, 확장자, 폴더, 충돌 회피, 이름 부족, 선택 항목 범위를 검사하는 자동 테스트 8개 통과.
- 320/390/768px 화면에서 가로 넘침 없음, 미리보기/샘플 적용/필터/설정 저장/안내 창 동작 및 JS 오류 없음 확인.
- 실기기에서 폴더 선택/파일 제공자별 이름 변경, iOS 네이티브 빌드, 배포용 서명은 별도 확인이 필요합니다.

## 구현 기준 문서

- [Capacitor 환경 요구사항](https://capacitorjs.com/docs/getting-started/environment-setup)
- [Android 폴더 접근](https://developer.android.com/training/data-storage/shared/documents-files)
- [Android DocumentsContract](https://developer.android.com/reference/android/provider/DocumentsContract)
- [Apple 폴더 선택기](https://developer.apple.com/documentation/uikit/uidocumentpickerviewcontroller/init(foropeningcontenttypes:ascopy:))
- [Capacitor iOS 로컬 플러그인 등록](https://capacitorjs.com/docs/ios/custom-code)
