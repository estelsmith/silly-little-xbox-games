using System;
using System.Collections.Generic;
using System.Globalization;
using Microsoft.Web.WebView2.Core;
using Windows.ApplicationModel;
using Windows.Data.Json;
using Windows.System;
using Windows.UI.Core;
using Windows.UI.Xaml;
using Windows.UI.Xaml.Controls;
using Windows.UI.Xaml.Media;

namespace SillyLittleXboxGames.Xbox
{
    public sealed partial class MainPage : Page
    {
        private static readonly Uri GameLauncherUri = new Uri("https://estelsmith.github.io/silly-little-xbox-games/");
        private const string AllowedHost = "estelsmith.github.io";
        private const string AllowedPathPrefix = "/silly-little-xbox-games";

        private const int MaxGpuExitsInWindow = 3;
        private static readonly TimeSpan GpuExitWindow = TimeSpan.FromSeconds(15);

        private readonly NativeGamepadBridge _gamepadBridge = new NativeGamepadBridge();
        private readonly DispatcherTimer _hostReadyFallbackTimer = new DispatcherTimer();
        private readonly Queue<DateTimeOffset> _recentGpuExitTimestamps = new Queue<DateTimeOffset>();
        private readonly string _appVersion;
        private bool _coreInitialized;
        private bool _isInitializing;
        private bool _isGameActive;
        private bool _pageEventsSubscribed;
        private bool _isPageLoaded;
        private bool _isWindowActive = true;

        public MainPage()
        {
            // Must be set before WebView2 initializes so Web Audio unlocks cleanly on controller input.
            Environment.SetEnvironmentVariable(
                "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                "--autoplay-policy=no-user-gesture-required");

            this.InitializeComponent();
            _appVersion = GetAppVersionString();
            string buildStamp = FormatBuildInfoDisplay(_appVersion, BuildInfo.GitHash, BuildInfo.BuildTimeUtc);
            LoadingBuildInfoText.Text = buildStamp;
            ErrorBuildInfoText.Text = buildStamp;
            _hostReadyFallbackTimer.Interval = TimeSpan.FromSeconds(2.5);
            _hostReadyFallbackTimer.Tick += OnHostReadyFallbackTick;
            this.Loaded += OnPageLoaded;
            this.Unloaded += OnPageUnloaded;
        }

        private async void OnPageLoaded(object sender, RoutedEventArgs e)
        {
            _isPageLoaded = true;
            _isWindowActive = true;

            if (!_pageEventsSubscribed)
            {
                CompositionTarget.Rendering += OnCompositionRendering;
                Application.Current.Suspending += OnApplicationSuspending;
                Application.Current.Resuming += OnApplicationResuming;

                CoreWindow coreWindow = Window.Current?.CoreWindow;
                if (coreWindow != null)
                {
                    coreWindow.KeyDown += OnCoreWindowKeyDown;
                    coreWindow.Activated += OnCoreWindowActivated;
                }

                _pageEventsSubscribed = true;
            }

            await InitializeAndLoadAsync();
        }

        private async System.Threading.Tasks.Task InitializeAndLoadAsync()
        {
            if (_isInitializing || !_isPageLoaded)
            {
                return;
            }

            _isInitializing = true;
            _hostReadyFallbackTimer.Stop();
            ErrorOverlay.Visibility = Visibility.Collapsed;

            try
            {
                if (!_coreInitialized)
                {
                    LoadingStatusText.Text = "Starting game host...";
                    LoadingOverlay.Visibility = Visibility.Visible;

                    await GameWebView.EnsureCoreWebView2Async();
                    if (!_isPageLoaded)
                    {
                        return;
                    }

                    ConfigureWebView(GameWebView.CoreWebView2);
                    _coreInitialized = true;
                }

                LoadGameLauncher();
            }
            catch (Exception ex)
            {
                if (_isPageLoaded)
                {
                    ShowErrorOverlay("WebView2 could not start: " + ex.Message);
                }
            }
            finally
            {
                _isInitializing = false;
            }
        }

        private void OnPageUnloaded(object sender, RoutedEventArgs e)
        {
            _isPageLoaded = false;
            _isGameActive = false;
            _hostReadyFallbackTimer.Stop();

            if (_pageEventsSubscribed)
            {
                CompositionTarget.Rendering -= OnCompositionRendering;
                Application.Current.Suspending -= OnApplicationSuspending;
                Application.Current.Resuming -= OnApplicationResuming;

                CoreWindow coreWindow = Window.Current?.CoreWindow;
                if (coreWindow != null)
                {
                    coreWindow.KeyDown -= OnCoreWindowKeyDown;
                    coreWindow.Activated -= OnCoreWindowActivated;
                }

                _pageEventsSubscribed = false;
            }

            if (_coreInitialized && GameWebView.CoreWebView2 != null)
            {
                DetachWebViewEvents(GameWebView.CoreWebView2);
                _coreInitialized = false;
            }

            _gamepadBridge.Dispose();

            try
            {
                GameWebView.Close();
            }
            catch
            {
                // Ignore teardown races if WebView2 was not initialized or already closed.
            }
        }

        private void PostNeutralGamepadState()
        {
            string neutralJson = _gamepadBridge.BuildNeutralStateJson();
            if (!_coreInitialized || !_isGameActive || GameWebView.CoreWebView2 == null)
            {
                return;
            }

            try
            {
                GameWebView.CoreWebView2.PostWebMessageAsJson(neutralJson);
            }
            catch
            {
                // Ignore transient postMessage failures during deactivation/suspension.
            }
        }

        private void OnCoreWindowActivated(CoreWindow sender, WindowActivatedEventArgs args)
        {
            _isWindowActive = args.WindowActivationState != CoreWindowActivationState.Deactivated;
            if (!_isWindowActive)
            {
                _gamepadBridge.StopRumble();
                PostNeutralGamepadState();
            }
            else
            {
                _gamepadBridge.ResetLastSent();
            }
        }

        private void OnHostReadyFallbackTick(object sender, object e)
        {
            _hostReadyFallbackTimer.Stop();
            if (ErrorOverlay.Visibility != Visibility.Visible)
            {
                MarkGameReady();
            }
        }

        private void MarkGameReady()
        {
            _hostReadyFallbackTimer.Stop();
            ErrorOverlay.Visibility = Visibility.Collapsed;
            LoadingOverlay.Visibility = Visibility.Collapsed;
            _isGameActive = true;
            _gamepadBridge.ResetLastSent();
            PostHostInfo();
        }

        private void PostHostInfo()
        {
            if (!_coreInitialized || GameWebView.CoreWebView2 == null)
            {
                return;
            }

            try
            {
                JsonObject info = new JsonObject();
                info["type"] = JsonValue.CreateStringValue("host-info");
                if (!string.IsNullOrEmpty(_appVersion))
                {
                    info["version"] = JsonValue.CreateStringValue(_appVersion);
                }
                if (!string.IsNullOrEmpty(BuildInfo.GitHash))
                {
                    info["gitHash"] = JsonValue.CreateStringValue(BuildInfo.GitHash);
                }
                if (!string.IsNullOrEmpty(BuildInfo.BuildTimeUtc))
                {
                    info["buildTimeUtc"] = JsonValue.CreateStringValue(BuildInfo.BuildTimeUtc);
                }
                GameWebView.CoreWebView2.PostWebMessageAsJson(info.Stringify());
            }
            catch
            {
                // Ignore transient postMessage failures during navigation/teardown.
            }
        }

        private static string GetAppVersionString()
        {
            try
            {
                PackageVersion v = Package.Current.Id.Version;
                return string.Format(
                    CultureInfo.InvariantCulture,
                    "{0}.{1}.{2}",
                    v.Major,
                    v.Minor,
                    v.Build);
            }
            catch
            {
                return string.Empty;
            }
        }

        private static string FormatBuildInfoDisplay(string version, string gitHash, string buildTimeUtc)
        {
            List<string> parts = new List<string>(3);
            if (!string.IsNullOrEmpty(version))
            {
                parts.Add("v" + version);
            }
            if (!string.IsNullOrEmpty(gitHash))
            {
                parts.Add(gitHash);
            }

            DateTime parsedUtc;
            if (!string.IsNullOrEmpty(buildTimeUtc) &&
                DateTime.TryParse(
                    buildTimeUtc,
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal,
                    out parsedUtc))
            {
                parts.Add(
                    parsedUtc
                        .ToLocalTime()
                        .ToString("yyyy-MM-dd h:mmtt", CultureInfo.InvariantCulture)
                        .ToLowerInvariant());
            }

            if (parts.Count == 0)
            {
                return string.Empty;
            }

            return "uwp " + string.Join(" · ", parts);
        }

        private async void OnApplicationSuspending(object sender, SuspendingEventArgs e)
        {
            SuspendingDeferral deferral = e.SuspendingOperation.GetDeferral();
            try
            {
                _gamepadBridge.StopRumble();
                PostNeutralGamepadState();

                if (_coreInitialized && GameWebView.CoreWebView2 != null)
                {
                    await GameWebView.CoreWebView2.TrySuspendAsync();
                }
            }
            catch
            {
                // Ignore WebView2 suspension failures if the host is already tearing down.
            }
            finally
            {
                deferral.Complete();
            }
        }

        private void OnApplicationResuming(object sender, object e)
        {
            try
            {
                if (_coreInitialized && GameWebView.CoreWebView2 != null)
                {
                    GameWebView.CoreWebView2.Resume();
                }
            }
            catch
            {
                // Ignore WebView2 resume failures if the host is not suspended or tearing down.
            }

            _gamepadBridge.ResetLastSent();
        }

        private void ConfigureWebView(CoreWebView2 core)
        {
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsWebMessageEnabled = true;
            core.Settings.IsScriptEnabled = true;
            core.Settings.AreDefaultScriptDialogsEnabled = false;
#if !DEBUG
            core.Settings.AreDevToolsEnabled = false;
#endif

            core.NavigationStarting += OnNavigationStarting;
            core.NavigationCompleted += OnNavigationCompleted;
            core.NewWindowRequested += OnNewWindowRequested;
            core.ProcessFailed += OnProcessFailed;
            core.WebMessageReceived += OnWebMessageReceived;
        }

        private void DetachWebViewEvents(CoreWebView2 core)
        {
            if (core == null)
            {
                return;
            }

            try
            {
                core.NavigationStarting -= OnNavigationStarting;
                core.NavigationCompleted -= OnNavigationCompleted;
                core.NewWindowRequested -= OnNewWindowRequested;
                core.ProcessFailed -= OnProcessFailed;
                core.WebMessageReceived -= OnWebMessageReceived;
            }
            catch
            {
                // Ignore teardown/process-exit races when detaching CoreWebView2 event handlers.
            }
        }

        private void LoadGameLauncher()
        {
            _isGameActive = false;
            _recentGpuExitTimestamps.Clear();
            _gamepadBridge.StopRumble();
            _gamepadBridge.ResetLastSent();

            ErrorOverlay.Visibility = Visibility.Collapsed;
            LoadingStatusText.Text = "Loading games...";
            LoadingOverlay.Visibility = Visibility.Visible;

            if (_coreInitialized && GameWebView.CoreWebView2 != null)
            {
                GameWebView.CoreWebView2.Navigate(GameLauncherUri.AbsoluteUri);
            }
            else
            {
                GameWebView.Source = GameLauncherUri;
            }
        }

        private void ShowErrorOverlay(string detail)
        {
            _hostReadyFallbackTimer.Stop();
            _isGameActive = false;
            _recentGpuExitTimestamps.Clear();
            _gamepadBridge.StopRumble();
            _gamepadBridge.ResetOverlayConfirmState();

            LoadingOverlay.Visibility = Visibility.Collapsed;
            ErrorDetailText.Text = detail;
            ErrorOverlay.Visibility = Visibility.Visible;
            RetryButton.Focus(FocusState.Programmatic);
        }

        private async void OnRetryClicked(object sender, RoutedEventArgs e)
        {
            await InitializeAndLoadAsync();
        }

        private static bool IsAllowedAppUri(string uri)
        {
            if (string.IsNullOrEmpty(uri))
            {
                return false;
            }

            Uri targetUri;
            if (!Uri.TryCreate(uri, UriKind.Absolute, out targetUri))
            {
                return false;
            }

            if (!string.Equals(targetUri.Scheme, "https", StringComparison.OrdinalIgnoreCase) ||
                !string.Equals(targetUri.Host, AllowedHost, StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            string path = targetUri.AbsolutePath;
            return string.Equals(path, AllowedPathPrefix, StringComparison.OrdinalIgnoreCase) ||
                   path.StartsWith(AllowedPathPrefix + "/", StringComparison.OrdinalIgnoreCase);
        }

        private static bool TryGetString(JsonObject obj, string key, out string value)
        {
            IJsonValue raw;
            if (obj.TryGetValue(key, out raw) && raw != null && raw.ValueType == JsonValueType.String)
            {
                value = raw.GetString();
                return true;
            }

            value = string.Empty;
            return false;
        }

        private static bool TryGetNumber(JsonObject obj, string key, out double value)
        {
            IJsonValue raw;
            if (obj.TryGetValue(key, out raw) && raw != null && raw.ValueType == JsonValueType.Number)
            {
                value = raw.GetNumber();
                return true;
            }

            value = 0.0;
            return false;
        }

        private void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
        {
            if (string.Equals(args.Uri, "about:blank", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            if (!IsAllowedAppUri(args.Uri))
            {
                args.Cancel = true;
            }
        }

        private void OnNavigationCompleted(CoreWebView2 sender, CoreWebView2NavigationCompletedEventArgs args)
        {
            if (!args.IsSuccess)
            {
                if (args.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled)
                {
                    return;
                }

                ShowErrorOverlay(DescribeWebError(args.WebErrorStatus));
                return;
            }

            // Wait briefly for the web app's "host-ready" message so WebGL paints cleanly
            // before hiding the native loading overlay, with a fallback timeout.
            if (!_isGameActive)
            {
                _hostReadyFallbackTimer.Start();
            }
        }

        private void OnNewWindowRequested(CoreWebView2 sender, CoreWebView2NewWindowRequestedEventArgs args)
        {
            args.Handled = true;
        }

        private void OnProcessFailed(CoreWebView2 sender, CoreWebView2ProcessFailedEventArgs args)
        {
            if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.GpuProcessExited)
            {
                // Per WebView2 docs, GpuProcessExited is non-fatal and WebView2 automatically
                // respawns the GPU process (firing webglcontextlost to the web app). Only show
                // the fatal error overlay if GPU crashes repeat in a tight loop.
                DateTimeOffset now = DateTimeOffset.UtcNow;
                while (_recentGpuExitTimestamps.Count > 0 &&
                       now - _recentGpuExitTimestamps.Peek() > GpuExitWindow)
                {
                    _recentGpuExitTimestamps.Dequeue();
                }

                _recentGpuExitTimestamps.Enqueue(now);
                if (_recentGpuExitTimestamps.Count < MaxGpuExitsInWindow)
                {
                    return;
                }

                _recentGpuExitTimestamps.Clear();
                ShowErrorOverlay("The game view stopped unexpectedly (GpuProcessExited — repeated GPU crashes).");
                return;
            }

            if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                DetachWebViewEvents(sender ?? GameWebView.CoreWebView2);
                _coreInitialized = false;
            }

            ShowErrorOverlay("The game view stopped unexpectedly (" + args.ProcessFailedKind + ").");
        }

        private void OnWebMessageReceived(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            try
            {
                if (!IsAllowedAppUri(args.Source))
                {
                    return;
                }

                string rawJson = args.WebMessageAsJson;
                if (string.IsNullOrEmpty(rawJson))
                {
                    return;
                }

                JsonObject payload;
                if (!JsonObject.TryParse(rawJson, out payload))
                {
                    return;
                }

                string messageType;
                if (!TryGetString(payload, "type", out messageType))
                {
                    return;
                }

                if (string.Equals(messageType, "host-ready", StringComparison.Ordinal))
                {
                    MarkGameReady();
                    return;
                }

                if (string.Equals(messageType, "rumble", StringComparison.Ordinal))
                {
                    if (!_isWindowActive)
                    {
                        return;
                    }

                    double durationMs;
                    if (!TryGetNumber(payload, "durationMs", out durationMs))
                    {
                        return;
                    }

                    double weakMagnitude;
                    if (!TryGetNumber(payload, "weakMagnitude", out weakMagnitude))
                    {
                        weakMagnitude = 0.35;
                    }

                    double strongMagnitude;
                    if (!TryGetNumber(payload, "strongMagnitude", out strongMagnitude))
                    {
                        strongMagnitude = 0.25;
                    }

                    double rawGamepadIndex;
                    int? gamepadIndex = TryGetNumber(payload, "gamepadIndex", out rawGamepadIndex)
                        ? (int?)Math.Round(rawGamepadIndex)
                        : null;
                    _gamepadBridge.TriggerRumble(durationMs, weakMagnitude, strongMagnitude, gamepadIndex);
                }
            }
            catch
            {
                // Ignore malformed or unexpected WebView2 messages.
            }
        }

        private void OnCoreWindowKeyDown(CoreWindow sender, KeyEventArgs args)
        {
            if (ErrorOverlay.Visibility == Visibility.Visible)
            {
                return;
            }

            // Swallow Xbox gamepad navigation keys at the XAML host layer while the game is active
            // so native Windows.Gaming.Input owns all controller input without XY-focus interference.
            VirtualKey key = args.VirtualKey;
            if ((key >= VirtualKey.GamepadA && key <= VirtualKey.GamepadRightThumbstickLeft) ||
                key == VirtualKey.GoBack ||
                key == VirtualKey.NavigationCancel)
            {
                args.Handled = true;
            }
        }

        private void OnCompositionRendering(object sender, object e)
        {
            _gamepadBridge.UpdateRumbleTimeout();

            if (!_isWindowActive)
            {
                return;
            }

            if (ErrorOverlay.Visibility == Visibility.Visible)
            {
                if (_gamepadBridge.PollOverlayConfirmJustPressed())
                {
                    _ = InitializeAndLoadAsync();
                }

                return;
            }

            if (!_isGameActive || !_coreInitialized || GameWebView.CoreWebView2 == null)
            {
                return;
            }

            string json = _gamepadBridge.TryBuildStateJson();
            if (json != null)
            {
                try
                {
                    GameWebView.CoreWebView2.PostWebMessageAsJson(json);
                }
                catch
                {
                    // Ignore transient postMessage failures during navigation/teardown.
                }
            }
        }

        private static string DescribeWebError(CoreWebView2WebErrorStatus status)
        {
            switch (status)
            {
                case CoreWebView2WebErrorStatus.Disconnected:
                    return "No internet connection detected.";
                case CoreWebView2WebErrorStatus.HostNameNotResolved:
                    return "Could not reach estelsmith.github.io (DNS lookup failed).";
                case CoreWebView2WebErrorStatus.Timeout:
                    return "Connection to GitHub Pages timed out.";
                case CoreWebView2WebErrorStatus.CannotConnect:
                case CoreWebView2WebErrorStatus.ConnectionAborted:
                case CoreWebView2WebErrorStatus.ConnectionReset:
                    return "Connection was interrupted while loading the launcher.";
                case CoreWebView2WebErrorStatus.ServerUnreachable:
                    return "GitHub Pages is currently unreachable.";
                case CoreWebView2WebErrorStatus.ErrorHttpInvalidServerResponse:
                    return "Received an invalid HTTP response from the server.";
                default:
                    return "Network error: " + status;
            }
        }
    }
}
