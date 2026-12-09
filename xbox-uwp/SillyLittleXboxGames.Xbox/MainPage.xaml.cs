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

        private readonly NativeGamepadBridge _gamepadBridge = new NativeGamepadBridge();
        private readonly DispatcherTimer _hostReadyFallbackTimer = new DispatcherTimer();
        private readonly string _appVersion;
        private bool _coreInitialized;
        private bool _isInitializing;
        private bool _isGameActive;
        private bool _pageEventsSubscribed;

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
            if (!_pageEventsSubscribed)
            {
                CompositionTarget.Rendering += OnCompositionRendering;
                Application.Current.Suspending += OnApplicationSuspending;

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
            if (_isInitializing)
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

                    try
                    {
                        await GameWebView.EnsureCoreWebView2Async();
                        ConfigureWebView(GameWebView.CoreWebView2);
                        _coreInitialized = true;
                    }
                    catch (Exception ex)
                    {
                        ShowErrorOverlay("WebView2 could not start: " + ex.Message);
                        return;
                    }
                }

                LoadGameLauncher();
            }
            finally
            {
                _isInitializing = false;
            }
        }

        private void OnPageUnloaded(object sender, RoutedEventArgs e)
        {
            _hostReadyFallbackTimer.Stop();

            if (_pageEventsSubscribed)
            {
                CompositionTarget.Rendering -= OnCompositionRendering;
                Application.Current.Suspending -= OnApplicationSuspending;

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

            _gamepadBridge.StopRumble();
        }

        private void OnCoreWindowActivated(CoreWindow sender, WindowActivatedEventArgs args)
        {
            if (args.WindowActivationState == CoreWindowActivationState.Deactivated)
            {
                _gamepadBridge.StopRumble();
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

        private void OnApplicationSuspending(object sender, SuspendingEventArgs e)
        {
            _gamepadBridge.StopRumble();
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

        private void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
        {
            if (string.IsNullOrEmpty(args.Uri))
            {
                return;
            }

            Uri targetUri;
            if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out targetUri))
            {
                args.Cancel = true;
                return;
            }

            if (string.Equals(targetUri.Scheme, "about", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            if (!string.Equals(targetUri.Scheme, "https", StringComparison.OrdinalIgnoreCase) ||
                !string.Equals(targetUri.Host, AllowedHost, StringComparison.OrdinalIgnoreCase))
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
            if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                DetachWebViewEvents(sender ?? GameWebView.CoreWebView2);
                _coreInitialized = false;
            }

            ShowErrorOverlay("The game view stopped unexpectedly (" + args.ProcessFailedKind + ").");
        }

        private void OnWebMessageReceived(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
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

            string messageType = payload.GetNamedString("type", string.Empty);
            if (string.Equals(messageType, "host-ready", StringComparison.Ordinal))
            {
                MarkGameReady();
                return;
            }

            if (string.Equals(messageType, "rumble", StringComparison.Ordinal))
            {
                double durationMs = payload.GetNamedNumber("durationMs", 0.0);
                double weakMagnitude = payload.GetNamedNumber("weakMagnitude", 0.35);
                double strongMagnitude = payload.GetNamedNumber("strongMagnitude", 0.25);
                int? gamepadIndex = payload.ContainsKey("gamepadIndex") &&
                    payload.GetNamedValue("gamepadIndex").ValueType == JsonValueType.Number
                    ? (int?)Math.Round(payload.GetNamedNumber("gamepadIndex", -1.0))
                    : null;
                _gamepadBridge.TriggerRumble(durationMs, weakMagnitude, strongMagnitude, gamepadIndex);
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
