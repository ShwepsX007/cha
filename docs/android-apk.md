# Android APK (Trusted Web Activity)

Приложение — это **Trusted Web Activity (TWA)**: тонкая Android-обёртка, которая
открывает `https://chatan.fun` внутри Chrome. Поэтому внутри APK работают все
возможности сайта: вход по cookie, Web Push (уведомления), доступ к микрофону
для голосовых, загрузка файлов и офлайн-кеш service worker.

Ссылка на скачивание на экране входа ведёт на
`https://github.com/ShwepsX007/cha/releases/latest/download/chata.apk` —
её обновляет workflow `.github/workflows/android-apk.yml`.

## Как собрать в GitHub Actions (рекомендуется)

1. Закоммитьте каталог `android/` и `.github/workflows/android-apk.yml` в `main`.
2. Workflow запускается сам при изменениях в `android/`, `public/manifest.json`
   или иконках, а также вручную: **Actions → Android APK (TWA) → Run workflow**.
3. Через ~5–8 минут готов APK:
   - артефакт `chata-apk` в разделе Actions,
   - релиз `android-v<N>` с файлом `chata.apk`.

### Подпись (важно для обновлений)

Без секретов workflow создаёт **временный** ключ: APK установится, но каждый
следующий билд будет с другой подписью, и Android откажется обновлять
приложение (придётся удалять и ставить заново).

Чтобы подпись была стабильной, добавьте в **Settings → Secrets and variables →
Actions**:

| Секрет | Что это |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 android.keystore` от вашего ключа |
| `ANDROID_KEYSTORE_PASSWORD` | пароль хранилища |
| `ANDROID_KEY_PASSWORD` | пароль ключа (обычно совпадает) |

Создать ключ один раз локально:

```bash
keytool -genkeypair -v -keystore android.keystore -alias android \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Secret Chat, O=Chata, C=RU"
base64 -w0 android.keystore   # это значение для ANDROID_KEYSTORE_BASE64
```

`android.keystore` **не коммитьте** — только в секреты.

### Убрать адресную строку (Digital Asset Links)

Пока не опубликован `assetlinks.json`, приложение открывается как Chrome
Custom Tab — сверху виден адрес сайта. Чтобы TWA шёл в полноэкранном режиме:

1. Возьмите SHA-256 отпечаток ключа подписи (workflow печатает его в логе шага
   «Collect artifacts», либо локально: `keytool -list -printcert -jarfile chata.apk`).
2. Создайте `public/.well-known/assetlinks.json`:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "fun.chatan.twa",
    "sha256_cert_fingerprints": ["AA:BB:...:FF"]
  }
}]
```

3. Задеплойте сайт — файл будет доступен по
   `https://chatan.fun/.well-known/assetlinks.json`.

## Как собрать локально (если CI недоступен)

Нужны JDK 17 и Android SDK (cmdline-tools + platform-tools + build-tools).

```bash
npm install -g @bubblewrap/cli
cd android
bubblewrap build          # спросит путь к keystore, пароли и alias
# результат: app-release-signed.apk
```

Проверить на телефоне:

```bash
adb install -r app-release-signed.apk
```

Отладка WebView/TWA: `chrome://inspect` на подключённом устройстве.

## Частые проблемы

| Симптом | Причина / решение |
|---|---|
| `bubblewrap: command not found` | `npm install -g @bubblewrap/cli`, проверьте `PATH` |
| Сборка падает на `sdkmanager` | В CI это делает `android-actions/setup-android`; локально задайте `ANDROID_HOME` |
| Приложение открывается с адресной строкой | Нет/неверный `assetlinks.json` (см. выше) или APK подписан другим ключом |
| «Приложение не установлено» | Другая подпись, чем у установленной версии — удалите старую |
| Нет push-уведомлений | Разрешение на уведомления не выдано, либо сайт открыт не в Chrome |
| Не записывается голос | Нет разрешения на микрофон; на Android WebView/TWA оно запрашивается при первом нажатии |

## Публикация в Google Play (опционально)

TWA — обычный Android-пакет, его можно опубликовать в Play Console. Понадобятся
подписанный AAB (Bubblewrap умеет `bubblewrap build` только APK; для Play
соберите AAB из сгенерированного Gradle-проекта: `./gradlew bundleRelease`),
иконка 512×512, скриншоты и политика конфиденциальности.
