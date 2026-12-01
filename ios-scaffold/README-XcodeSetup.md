# FCF iOS — Xcode Setup Guide
*For your cloud Mac session. Follow in order.*

---

## Files in this folder

| File | Purpose |
|------|---------|
| `FlightCrewFitness/AppDelegate.swift` | App entry point, push notification registration |
| `FlightCrewFitness/SceneDelegate.swift` | Window setup |
| `FlightCrewFitness/ViewController.swift` | WKWebView wrapper + StoreKit 2 + Sign In with Apple |
| `FlightCrewFitness/Info.plist` | All permission strings |
| `FlightCrewFitness/FlightCrewFitness.entitlements` | All 7 capabilities |
| `FCF-WebBridge.js` | Paste into your web app for the JS ↔ native bridge |

---

## Step 1 — Create a new Xcode project

1. Open Xcode → **File → New → Project**
2. Choose **iOS → App**
3. Fill in:
   - **Product Name:** `FlightCrewFitness`
   - **Bundle Identifier:** `fit.flightcrew.app`
   - **Team:** select your Apple Developer account (3772GZ4MD5)
   - **Interface:** Storyboard
   - **Language:** Swift
4. Uncheck "Include Tests" (add later if needed)
5. Save to your desired location

---

## Step 2 — Replace generated files

Delete everything Xcode created inside the `FlightCrewFitness/` group **except**:
- `Main.storyboard`
- `LaunchScreen.storyboard`
- `Assets.xcassets`

Then drag in (or paste content from) these files:
- `AppDelegate.swift`
- `SceneDelegate.swift`
- `ViewController.swift`
- `Info.plist` ← Xcode creates one; **replace its contents** with the provided file
- `FlightCrewFitness.entitlements` ← drag in; Xcode will detect it

---

## Step 3 — Storyboard wiring

Open `Main.storyboard`:
1. Click the single View Controller scene
2. In the Identity Inspector (right panel), set **Class** to `ViewController`
3. Delete the default white view — the WKWebView is added in code, nothing needed here

---

## Step 4 — Entitlements

1. Click your project (blue icon) in the navigator
2. Select the **FlightCrewFitness target**
3. Go to **Signing & Capabilities**
4. Set Team to your account
5. Click **+ Capability** and add each of these (Xcode fills in the matching entitlements automatically — don't type them by hand):
   - HealthKit
   - In-App Purchase
   - Push Notifications
   - Sign In with Apple
   - Time Sensitive Notifications
   - App Groups (build 11): group.fit.flightcrew.app
   - Background Modes (build 11): tick Background fetch, Remote notifications, Location updates
   (Sustained Execution was removed in build 11; delete it if it is still listed)
6. Under **Signing**, confirm Xcode auto-selects the Distribution provisioning profile you created

**Important:** don't hand-edit the `aps-environment` value in the entitlements file. Xcode sets it to `development` while you're running on your cloud Mac and swaps it to `production` automatically when you archive. If you ever see a code-signing error mentioning `aps-environment`, it usually means this got hardcoded — just remove that line and let the Push Notifications capability toggle manage it.

---

## Step 5 — Build settings

In Build Settings:
- **iOS Deployment Target:** 16.0
- **Swift Language Version:** Swift 5
- **Enable Bitcode:** No (deprecated)

---

## Step 6 — Add app icon

In `Assets.xcassets`, replace the `AppIcon` placeholder with your FCF icon.
The icon must be 1024×1024 PNG (no alpha channel) for App Store submission.

---

## Step 7 — Archive & upload

1. Connect to a real device **or** select "Any iOS Device (arm64)" as destination
2. **Product → Archive**
3. When Archive Organizer opens, click **Distribute App**
4. Choose **App Store Connect → Upload**
5. Follow the prompts — Xcode will sign with your distribution cert and upload

---

## Web app integration (FCF-WebBridge.js)

Add the bridge script to your web app so JS can call native IAP and Sign In with Apple:

```html
<script src="/FCF-WebBridge.js"></script>
```

Then in your auth/payment JS:

```js
// Check if running in native app
if (FCFBridge.isNative) {
  // Show native Sign In with Apple button
  document.getElementById('siwa-btn').style.display = 'block';

  // Listen for SIWA result
  window.addEventListener('fcf:siwa:success', e => {
    const { identityToken, email, givenName } = e.detail;
    // Send identityToken to Supabase for verification
    supabase.auth.signInWithIdToken({ provider: 'apple', token: identityToken });
  });
}

// IAP — load products on your pricing page
FCFBridge.getProducts();
window.addEventListener('fcf:products', e => {
  const { products } = e.detail;
  // Render product cards with native prices
});

// Trigger purchase
FCFBridge.purchase('FCFProMonthly');
window.addEventListener('fcf:purchase', e => {
  if (e.detail.success) {
    // Unlock Pro in Supabase
  }
});
```

---

## Push notification token

The APNs token is logged in Xcode console and printed as:
```
APNs token: abc123...
```

In `AppDelegate.swift`, the `didRegisterForRemoteNotificationsWithDeviceToken` method is where you'll POST the token to your Supabase backend. Uncomment and fill in the TODO when your backend endpoint is ready.

---

## Capabilities checklist

| Capability | Entitlements key | Status |
|-----------|-----------------|--------|
| HealthKit | `com.apple.developer.healthkit` | ✅ in entitlements |
| HealthKit Estimate Recalibration | `com.apple.developer.healthkit.recalibrate-estimates` | ✅ |
| In-App Purchase | `com.apple.developer.in-app-payments` | ✅ |
| Push Notifications | `aps-environment: production` | ✅ |
| Sign In with Apple | `com.apple.developer.applesignin` | ✅ |
| App Groups (build 11) | `com.apple.security.application-groups` = group.fit.flightcrew.app | ✅ on all three targets |
| Background Modes (build 11) | remote-notification, location, fetch | ✅ Info.plist |
| Time Sensitive Notifications | `com.apple.developer.usernotifications.time-sensitive` | ✅ |


---

## Build 11 targets (Dec 1 2026, one-time, about 10 minutes)

Build 11 adds two app extensions. Xcode has to create the targets; after
that `sh ios-scaffold/mac/next11.sh 11 1.3` copies the code in every time.

**A. New files in the main target.** File > Add Files to "FlightCrewFitness":
`Build11Features.swift`, `FCFIntents.swift`, `HealthKitManager+Build11.swift`
(from `~/Desktop/flightcrewfitness/FlightCrewFitness/` after the script has
copied them) and `~/Desktop/flightcrewfitness/Shared/FCFShared.swift`.
Tick the FlightCrewFitness target. Untick "Copy items" (they are already there).

**B. Main target capabilities.** Signing & Capabilities:
+ Capability > App Groups > tick or add `group.fit.flightcrew.app`.
+ Capability > Background Modes > tick Background fetch.
Remove Sustained Execution if listed.

**C. Widget extension.** File > New > Target > iOS > Widget Extension.
Product Name `FCFWidgets`. Tick "Include Live Activity". Untick "Include
Configuration App Intent". Finish, Activate scheme: Cancel (keep the app scheme).
In the new FCFWidgets group delete every generated .swift file, then
Add Files: `FCFWidgets/FCFWidgets.swift` (script copies it to
`~/Desktop/flightcrewfitness/FCFWidgets/`) and `Shared/FCFShared.swift`,
ticking only the FCFWidgets target for the first and adding FCFWidgets to the
second. FCFWidgets target > General > Minimum Deployments: iOS 16.2.
Signing & Capabilities > + App Groups > `group.fit.flightcrew.app`.

**D. Share extension.** File > New > Target > iOS > Share Extension.
Product Name `FCFShare`. Finish, Activate scheme: Cancel.
Delete the generated `ShareViewController.swift` and `MainInterface.storyboard`.
Add Files: `FCFShare/ShareViewController.swift` and `Shared/FCFShared.swift`
(FCFShare target). Open the FCFShare `Info.plist`:
- delete `NSExtensionMainStoryboard`
- add `NSExtensionPrincipalClass` (String) = `$(PRODUCT_MODULE_NAME).ShareViewController`
- under `NSExtension > NSExtensionAttributes > NSExtensionActivationRule`,
  change it from a String to a Dictionary with one key
  `NSExtensionActivationSupportsImageWithMaxCount` (Number) = 1
- set `CFBundleDisplayName` = `Log a Meal`
Signing & Capabilities > + App Groups > `group.fit.flightcrew.app`.

**E. Both new targets.** Signing: same Team, Automatically manage signing.
Bundle ids come out as `fit.flightcrew.app.FCFWidgets` and
`fit.flightcrew.app.FCFShare`; Apple's portal registers them on the first
archive with `-allowProvisioningUpdates` (the script passes it).

**F. Archive.** `git pull -q origin main; sh ios-scaffold/mac/next11.sh 11 1.3`.
The summary at the end should show `extensions: FCFWidgets.appex FCFShare.appex`
and `entitlements: applinks:flightcrew.fit group.fit.flightcrew.app`.

**G. App Store Connect, after upload.** Nothing new to declare for widgets or
the share sheet. App Privacy: no new data types (contacts never reach the app;
the picker runs out of process). The Health write permission is covered by the
existing Health & Fitness entry.

**Server side for push (Chad).** Apple Developer > Keys > + > Apple Push
Notifications service (APNs) > download the .p8 once. In Supabase > Edge
Functions > Secrets add `APNS_KEY_ID` (the key's id), `APNS_TEAM_ID`
(`3772GZ4MD5`), `APNS_AUTH_KEY` (paste the whole .p8 text). Then run
`sql/push_outbox.sql` (one confirm click in the Supabase MCP prompt) and
test with Settings > Notifications > Send a test notification in the app.
