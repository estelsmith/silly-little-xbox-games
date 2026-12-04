# Xbox UWP WebView2 Host App

This folder contains a lightweight **C# UWP (WinUI 2 + WebView2)** shell that wraps the live GitHub Pages deployment (`https://estelsmith.github.io/silly-little-xbox-games/`) so it can be installed as a standalone **Private Audience** tile on a retail Xbox console—without rebooting into Developer Mode and without needing to resubmit the Store package whenever you add or update games on GitHub Pages.

## What the Wrapper Handles Automatically

- **Edge-to-edge TV rendering**: Calls `ApplicationView.SetDesiredBoundsMode(UseCoreWindow)` so there are no Xbox overscan borders.
- **No Xbox mouse cursor**: Sets `RequiresPointerMode = WhenRequested` and swallows XAML gamepad navigation keys while playing so XY-focus never hijacks sticks or buttons.
- **B button stays in-game**: Handles `SystemNavigationManager.BackRequested` so pressing **B** never suspends or exits the app.
- **Native Xbox Gamepad + Rumble Bridge**: Polls up to 4 controllers via `Windows.Gaming.Input.Gamepad` (`NativeGamepadBridge.cs`), streams W3C-mapped gamepad state to `src/shared/input.ts` over `CoreWebView2.PostWebMessageAsJson`, and plays dual-motor vibration when games call `input.rumble(...)`.
- **Seamless Web Audio**: Passes `--autoplay-policy=no-user-gesture-required` to WebView2 before initialization so audio unlocks immediately on controller input.
- **Controller-friendly offline/error screen**: If GitHub Pages cannot be reached (offline Xbox, DNS timeout, renderer crash), displays a 10-foot error screen where pressing **A** retries loading.

---

## Step-by-Step: Build & Publish Privately to Your Retail Xbox

You do **not** need a Windows PC—GitHub Actions builds the Store `.msixupload` package for you on `windows-2022`.

### 1. Reserve Your App in Microsoft Partner Center

1. Sign in to [Microsoft Partner Center](https://partner.microsoft.com/) with your developer account.
2. Go to **Apps and games → New product → MSIX or PWA app**.
3. Reserve a product name (for example, `Estel's Silly Little Xbox Games`).
4. Open **Product management → Product Identity** and note these three values:
   - **Package/Identity/Name** (e.g., `12345YourName.EstelsSillyLittleXboxGames`)
   - **Package/Identity/Publisher** (e.g., `CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX`)
   - **Package/Properties/PublisherDisplayName** (your developer display name)

### 2. Put Your Identity Directly into `Package.appxmanifest`

Open `xbox-uwp/SillyLittleXboxGames.Xbox/Package.appxmanifest` and replace the placeholder values in these 4 spots so they match Partner Center exactly:

```xml
<Identity
  Name="YOUR_PACKAGE_IDENTITY_NAME"
  Publisher="CN=YOUR_PUBLISHER_GUID"
  Version="1.0.0.0" />
```

```xml
<Properties>
  <DisplayName>YOUR_RESERVED_APP_NAME</DisplayName>
  <PublisherDisplayName>YOUR_PUBLISHER_DISPLAY_NAME</PublisherDisplayName>
  ...
</Properties>
```

```xml
<uap:VisualElements
  DisplayName="YOUR_RESERVED_APP_NAME"
  ...>
```

Commit and push to `main`.

### 3. Build the `.msixupload` Package via GitHub Actions

1. Go to your repository's **Actions** tab → **Build Xbox UWP Store Package**.
2. Click **Run workflow** (leave `version` blank to use the version in `Package.appxmanifest`, or type e.g. `1.0.1.0` if you ever resubmit).
3. When the run finishes, download the **`xbox-uwp-store-package-1.0.0.0`** artifact and unzip it to find the `.msixupload` file.

### 4. Submit as a Private Audience App in Partner Center

1. In Partner Center, open your reserved product and enable the **Xbox Live Creators Program** so you can publish in the **Games** category for the **Xbox** device family:
   - Open **Services → Xbox Live** (or **Xbox services**) and click **Enable Xbox Live Creators Program**.
   - If the overview screen reports _"The access policies document is not present in the config set"_, open **Xbox services → Gameplay settings → Access policies** and click **Save** once (even with default/empty settings) to initialize the required baseline config document.
2. Click **Start your submission** (or **Update** for future package updates).
3. **Pricing and availability**:
   - **Pricing**: Free.
   - **Distribution and visibility**: choose **Private audience** (unlisted, not searchable in the public Store) and select a **Known User Group** (created under **Engage → Customer groups**) containing the personal Microsoft Account email you sign into on your Xbox.
4. **Properties**:
   - Select **Games** and ensure **Xbox** is checked under device families.
   - Complete the quick, free **Age ratings** (IARC) questionnaire (~2 minutes).
5. **Packages**:
   - Upload the `.msixupload` file from Step 3 and verify **Xbox** is checked.
6. **Store listings**:
   - Fill in a short description and upload at least one screenshot (you can reuse screenshots from `e2e/__screenshots__/` and the `300×300` logo at `xbox-uwp/SillyLittleXboxGames.Xbox/Assets/Square150x150Logo.scale-200.png`).
7. **Submission options → Notes for certification**:
   - Briefly mention: _"Private personal arcade launcher hosting original HTML5 games at https://estelsmith.github.io/silly-little-xbox-games/. Requires an internet connection; fully navigable with an Xbox controller (D-pad/Left Stick + A/B/Menu)."_
8. Click **Submit to the Store**.

### 5. Install on Your Retail Xbox

Once Partner Center shows **In Microsoft Store**, allow up to **24 hours** for Private Audience permissions and Store CDN caches to propagate to Xbox.

1. Find your **Store ID** in Partner Center under **Product management → Product Identity** (for this app: `9NKJWSS6WWK7`).
2. Sign into `https://www.xbox.com` using the personal Microsoft Account in your Private Audience group, then open the **Xbox Store** product URL directly:
   ```text
   https://www.xbox.com/en-US/games/store/-/<StoreId>
   ```
   _(For this app: `https://www.xbox.com/en-US/games/store/-/9NKJWSS6WWK7`.)_
   - **Important:** Do **not** rely on `apps.microsoft.com` or `microsoft.com/store/productId/...` for Private Audience Xbox titles—the web app store often returns **404** because it doesn't pass Private Audience MSA auth. Use `xbox.com` instead.
3. Click **Get / Install** (or **Install to** → choose your Xbox). Once claimed on your account, it also appears on your Xbox under **My games & apps → Full library → Owned games**.
4. Pin the tile to your Xbox Home screen (**My games & apps → highlight tile → Menu ☰ → Add to Home**). From then on, pushing new games or fixes to `main` deploys to GitHub Pages and appears in your Xbox app automatically with no Store resubmission needed.
