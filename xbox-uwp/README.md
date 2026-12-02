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

1. In Partner Center, open your reserved product and click **Start your submission**.
2. **Pricing and availability**:
   - **Pricing**: Free.
   - **Distribution and visibility**: choose **Private audience** (unlisted, not searchable in the public Store) and select a **Known User Group** containing the Microsoft Account email you sign into on your Xbox.
   - _(Tip: under **Manage your known user groups**, create a group containing your Xbox Microsoft Account email if you haven't already.)_
3. **Properties**:
   - Select **Games** (or **Entertainment** if submitting outside Xbox Creators Program) and check **Xbox** under **System requirements / Device families** (the uploaded `x64` UWP package targets `Windows.Universal`, which covers Xbox One and Xbox Series X|S).
   - Fill out the quick **Age ratings** (IARC) questionnaire (free, takes ~2 minutes).
4. **Packages**:
   - Upload the `.msixupload` file from Step 3.
5. **Store listings**:
   - Fill in a short description and upload at least one screenshot (you can reuse screenshots from `e2e/__screenshots__/` or the generated logos in `xbox-uwp/SillyLittleXboxGames.Xbox/Assets/`).
6. **Submission options → Notes for certification**:
   - Briefly mention: _"Private personal arcade launcher hosting original HTML5 games at https://estelsmith.github.io/silly-little-xbox-games/. Requires an internet connection; fully navigable with an Xbox controller (D-pad/Left Stick + A/B/Menu)."_
7. Click **Submit to the Store**.

### 5. Install on Your Retail Xbox

Once certification completes (usually a few hours to a couple of days):

1. In Partner Center, open **Product management → Product Identity** and copy the **URL** (or **Store ID**, e.g., `9N...`).
2. While signed into your Xbox Microsoft Account (the one in your Private Audience group):
   - Open the Store URL in a desktop browser (`https://apps.microsoft.com/detail/<StoreId>`) and click **Install to devices** → select your Xbox, **or**
   - Open Microsoft Edge on your Xbox and visit that same Store URL—it will launch the Xbox Store page directly so you can click **Install**.
3. Once installed, pin it to your Xbox Home screen or a Group—it will appear as a native Xbox tile! From then on, pushing new games to `main` deploys to GitHub Pages and appears in your Xbox app automatically with no resubmission needed.
